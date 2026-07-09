-- Migration: student IDs + one attempt per day
-- Run this ONCE in the Supabase SQL Editor on an existing database.
-- (Fresh databases don't need it — schema.sql already includes everything.)

-- 1. Submissions now record the student's ID
alter table public.submissions
  add column if not exists student_id text not null default '';

-- Backfill any existing rows so the unique index below can be created
update public.submissions
set student_id = 'LEGACY-' || left(id::text, 8)
where student_id = '';

-- 2. One attempt per student per day (day boundary in Asia/Kolkata)
create unique index if not exists one_attempt_per_day
  on public.submissions (student_id, ((created_at at time zone 'Asia/Kolkata')::date));

-- 3. Admin can delete a submission (that's how a same-day retake is allowed)
drop policy if exists "Admin can delete submissions" on public.submissions;
create policy "Admin can delete submissions"
  on public.submissions for delete
  to authenticated
  using (true);

-- 4. Replace the grading function: takes the student ID, rejects a second
--    attempt on the same day with a clear message
drop function if exists public.submit_exam(text, jsonb);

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

-- 5. Lets the app check eligibility BEFORE the student starts the exam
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

-- 6. Login registry: first login of the day self-registers the student;
--    a second login with the same ID on the same day is rejected.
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
drop policy if exists "Admin can read logins" on public.exam_logins;
create policy "Admin can read logins"
  on public.exam_logins for select
  to authenticated
  using (true);

-- Admin unblocks a student by deleting their login row.
drop policy if exists "Admin can delete logins" on public.exam_logins;
create policy "Admin can delete logins"
  on public.exam_logins for delete
  to authenticated
  using (true);

-- 7. Atomic login: registers the student ID for today, or says why not.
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

-- 8. Admin delete: removes a submission AND that student's login for that
--    day, so deleting a submission fully unblocks the student.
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
