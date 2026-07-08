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
  student_name text not null,
  answers jsonb not null,      -- { "<question_id>": <selected option index>, ... }
  score int not null,
  total int not null,
  created_at timestamptz not null default now()
);

-- ============================================================
-- Row Level Security
-- ============================================================

alter table public.questions enable row level security;
alter table public.submissions enable row level security;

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

-- NOTE: anon users get NO direct access to either table.
-- Students read questions through the view below and submit
-- through the submit_exam() function, so the correct answers
-- never reach the browser.

-- ============================================================
-- Student-facing view: questions WITHOUT the correct answer
-- ============================================================

create or replace view public.exam_questions
  with (security_invoker = off) as
  select id, section, question, options
  from public.questions;

grant select on public.exam_questions to anon, authenticated;

-- ============================================================
-- Scoring function: grades on the server, returns the score
-- ============================================================

create or replace function public.submit_exam(
  p_student_name text,
  p_answers jsonb
)
returns table (score int, total int)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_score int;
  v_total int;
begin
  select
    count(*) filter (where (p_answers ->> q.id::text)::int = q.correct_index),
    count(*)
  into v_score, v_total
  from public.questions q;

  insert into public.submissions (student_name, answers, score, total)
  values (p_student_name, p_answers, v_score, v_total);

  return query select v_score, v_total;
end;
$$;

grant execute on function public.submit_exam(text, jsonb) to anon, authenticated;

-- ============================================================
-- Sample data (optional)
-- ============================================================

insert into public.questions (section, question, options, correct_index) values
  ('Mathematics', 'What is 2 + 2 * 2?',
   array['8', '6', '4', '2'], 1),
  ('Mathematics', 'What is the square root of 144?',
   array['10', '11', '12', '14'], 2),
  ('Science', 'Which planet is known as the Red Planet?',
   array['Venus', 'Mars', 'Jupiter', 'Saturn'], 1),
  ('Science', 'Which gas do plants absorb from the atmosphere?',
   array['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Hydrogen'], 2),
  ('Social', 'Which is the largest continent by area?',
   array['Africa', 'Europe', 'Asia', 'North America'], 2),
  ('Social', 'The Great Wall is located in which country?',
   array['Japan', 'India', 'Mongolia', 'China'], 3);
