-- Online Exam schema
-- Run this in the Supabase SQL Editor (Dashboard -> SQL Editor -> New query).

-- ============================================================
-- Tables
-- ============================================================

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  section text not null default 'General',
  question text not null,
  options text[] not null check (array_length(options, 1) >= 2),
  correct_index int not null check (correct_index >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  student_id text not null,
  student_name text not null,
  answers jsonb not null,      -- { "<question_id>": <selected option index>, ... }
  score int not null,
  total int not null,
  created_at timestamptz not null default now()
);

-- One attempt per student per day (day boundary in Asia/Kolkata)
create unique index if not exists one_attempt_per_day
  on public.submissions (student_id, ((created_at at time zone 'Asia/Kolkata')::date));

-- Single-row config table (id is always 1)
create table if not exists public.exam_settings (
  id int primary key default 1 check (id = 1),
  duration_minutes int not null default 60 check (duration_minutes between 1 and 600)
);

insert into public.exam_settings (id, duration_minutes)
values (1, 60)
on conflict (id) do nothing;

-- ============================================================
-- Row Level Security
-- ============================================================

alter table public.questions enable row level security;
alter table public.submissions enable row level security;
alter table public.exam_settings enable row level security;

-- Only authenticated users (the admin) can manage questions directly.
create policy "Admin full access to questions"
  on public.questions for all
  to authenticated
  using (true)
  with check (true);

-- Only authenticated users (the admin) can read submissions.
create policy "Admin can read submissions"
  on public.submissions for select
  to authenticated
  using (true);

-- Admin can delete a submission (that's how a same-day retake is allowed).
create policy "Admin can delete submissions"
  on public.submissions for delete
  to authenticated
  using (true);

-- Everyone can read settings (students need the exam duration).
create policy "Anyone can read settings"
  on public.exam_settings for select
  to anon, authenticated
  using (true);

-- Only the admin can change settings.
create policy "Admin can update settings"
  on public.exam_settings for update
  to authenticated
  using (true)
  with check (true);

-- NOTE: anon users get NO direct access to questions or submissions.
-- Students read questions through the view below and submit through
-- the submit_exam() function, so correct answers never reach the browser.

-- ============================================================
-- Student-facing view: questions WITHOUT the correct answer
-- ============================================================

create or replace view public.exam_questions
  with (security_invoker = off) as
  select id, section, question, options, created_at
  from public.questions;

grant select on public.exam_questions to anon, authenticated;

-- ============================================================
-- Scoring function: grades on the server, returns the score
-- ============================================================

create or replace function public.submit_exam(
  p_student_id text,
  p_student_name text,
  p_answers jsonb
)
returns table (id uuid, score int, total int)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_score int;
  v_total int;
begin
  if exists (
    select 1 from public.submissions s
    where s.student_id = p_student_id
      and (s.created_at at time zone 'Asia/Kolkata')::date
        = (now() at time zone 'Asia/Kolkata')::date
  ) then
    raise exception 'This student ID has already taken the exam today. You can take it again tomorrow.';
  end if;

  select
    count(*) filter (where (p_answers ->> q.id::text)::int = q.correct_index),
    count(*)
  into v_score, v_total
  from public.questions q;

  insert into public.submissions (student_id, student_name, answers, score, total)
  values (p_student_id, p_student_name, p_answers, v_score, v_total)
  returning submissions.id into v_id;

  return query select v_id, v_score, v_total;
end;
$$;

grant execute on function public.submit_exam(text, text, jsonb) to anon, authenticated;

-- Lets the app check eligibility BEFORE the student starts the exam
create or replace function public.can_take_exam(p_student_id text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select not exists (
    select 1 from public.submissions s
    where s.student_id = p_student_id
      and (s.created_at at time zone 'Asia/Kolkata')::date
        = (now() at time zone 'Asia/Kolkata')::date
  );
$$;

grant execute on function public.can_take_exam(text) to anon, authenticated;

-- ============================================================
-- Login registry: first login of the day self-registers the
-- student; a second same-day login with the same ID is rejected
-- ============================================================

create table if not exists public.exam_logins (
  id uuid primary key default gen_random_uuid(),
  student_id text not null,
  student_name text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists one_login_per_day
  on public.exam_logins (student_id, ((created_at at time zone 'Asia/Kolkata')::date));

alter table public.exam_logins enable row level security;

-- Students never touch this table directly — only via login_student().
create policy "Admin can read logins"
  on public.exam_logins for select
  to authenticated
  using (true);

-- Admin unblocks a student by deleting their login row.
create policy "Admin can delete logins"
  on public.exam_logins for delete
  to authenticated
  using (true);

-- Atomic login: registers the student ID for today, or says why not.
create or replace function public.login_student(
  p_student_id text,
  p_student_name text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.submissions s
    where s.student_id = p_student_id
      and (s.created_at at time zone 'Asia/Kolkata')::date
        = (now() at time zone 'Asia/Kolkata')::date
  ) then
    return 'already_submitted';
  end if;

  begin
    insert into public.exam_logins (student_id, student_name)
    values (p_student_id, p_student_name);
  exception when unique_violation then
    return 'already_logged_in';
  end;

  return 'ok';
end;
$$;

grant execute on function public.login_student(text, text) to anon, authenticated;

-- Admin delete: removes a submission AND that student's login for that
-- day, so deleting a submission fully unblocks the student.
create or replace function public.admin_delete_submission(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student_id text;
  v_date date;
begin
  select s.student_id, (s.created_at at time zone 'Asia/Kolkata')::date
  into v_student_id, v_date
  from public.submissions s
  where s.id = p_id;

  if v_student_id is null then
    return;
  end if;

  delete from public.submissions where id = p_id;
  delete from public.exam_logins l
  where l.student_id = v_student_id
    and (l.created_at at time zone 'Asia/Kolkata')::date = v_date;
end;
$$;

revoke execute on function public.admin_delete_submission(uuid) from public, anon;
grant execute on function public.admin_delete_submission(uuid) to authenticated;

-- ============================================================
-- Sample data (optional)
-- ============================================================

insert into public.questions (section, question, options, correct_index) values
  ('Mathematics', 'What is 2 + 2 * 2?',
   array['8', '6', '4', '2'], 1),
  ('Mathematics', 'What is the square root of 144?',
   array['10', '11', '12', '14'], 2),
  ('Mathematics', 'What is 15% of 200?',
   array['20', '25', '30', '35'], 2),
  ('Science', 'Which planet is known as the Red Planet?',
   array['Venus', 'Mars', 'Jupiter', 'Saturn'], 1),
  ('Science', 'Which gas do plants absorb from the atmosphere?',
   array['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Hydrogen'], 2),
  ('Science', 'What is the chemical formula of water?',
   array['CO2', 'H2O', 'O2', 'NaCl'], 1),
  ('Social', 'Which is the largest continent by area?',
   array['Africa', 'Europe', 'Asia', 'North America'], 2),
  ('Social', 'The Great Wall is located in which country?',
   array['Japan', 'India', 'Mongolia', 'China'], 3),
  ('Social', 'Who was the first Prime Minister of India?',
   array['Mahatma Gandhi', 'Jawaharlal Nehru', 'Sardar Patel', 'Dr. Rajendra Prasad'], 1);
