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
