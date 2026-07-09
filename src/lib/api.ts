// Supabase-backed data layer.
//
// Server data (questions, submissions, settings, auth) lives in Supabase —
// see supabase/schema.sql. Device-specific exam state (the one-attempt lock,
// the in-progress attempt, draft answers) stays in localStorage because it is
// inherently per-browser.

import { createSignUpClient, supabase } from './supabase'
import type {
  AnswerMap,
  ExamAttempt,
  ExamLogin,
  ExamQuestion,
  ExamSettings,
  Question,
  StoredSubmission,
  SubmissionResult,
} from '../types'

const ATTEMPT_KEY = 'online-exam.attempt'
const SUBMISSION_KEY = 'online-exam.submission'
const DRAFT_KEY = 'online-exam.draft-answers'

function readJson<T>(key: string): T | null {
  const raw = localStorage.getItem(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

// ---------- Settings ----------

export async function getSettings(): Promise<ExamSettings> {
  const { data, error } = await supabase
    .from('exam_settings')
    .select('duration_minutes')
    .eq('id', 1)
    .single()
  if (error) throw new Error(`Could not load exam settings: ${error.message}`)
  return { durationMinutes: data.duration_minutes }
}

export async function saveSettings(settings: ExamSettings): Promise<void> {
  const { error } = await supabase
    .from('exam_settings')
    .update({ duration_minutes: settings.durationMinutes })
    .eq('id', 1)
  if (error) throw new Error(error.message)
}

// ---------- Attempt lifecycle (device-local) ----------

export function getAttempt(): ExamAttempt | null {
  const attempt = readJson<ExamAttempt>(ATTEMPT_KEY)
  // Ignore attempts stored before student IDs existed
  return attempt && attempt.studentId ? attempt : null
}

export function startAttempt(studentId: string, studentName: string): ExamAttempt {
  const attempt: ExamAttempt = { studentId, studentName, startedAt: Date.now() }
  localStorage.setItem(ATTEMPT_KEY, JSON.stringify(attempt))
  return attempt
}

/** The last finished exam on this device, if any. */
export function getSubmission(): StoredSubmission | null {
  return readJson<StoredSubmission>(SUBMISSION_KEY)
}

/** The finished exam from today, if any — it locks the paper until tomorrow. */
export function getTodaysSubmission(): StoredSubmission | null {
  const submission = getSubmission()
  if (!submission) return null
  const today = new Date().toDateString()
  return new Date(submission.submittedAt).toDateString() === today ? submission : null
}

/** Admin action: unlocks this device so the exam can be taken again. */
export function resetExamState(): void {
  localStorage.removeItem(ATTEMPT_KEY)
  localStorage.removeItem(SUBMISSION_KEY)
  localStorage.removeItem(DRAFT_KEY)
}

// Draft answers survive a refresh during an active attempt.

export function loadDraftAnswers(): AnswerMap {
  return readJson<AnswerMap>(DRAFT_KEY) ?? {}
}

export function saveDraftAnswers(answers: AnswerMap): void {
  localStorage.setItem(DRAFT_KEY, JSON.stringify(answers))
}

// ---------- Student ----------

/** Questions without the correct answer (via the exam_questions view). */
export async function fetchExamQuestions(): Promise<ExamQuestion[]> {
  const { data, error } = await supabase
    .from('exam_questions')
    .select('id, section, question, options')
    .order('created_at', { ascending: true })
  if (error) throw new Error(`Could not load questions: ${error.message}`)
  return data ?? []
}

export type LoginStatus = 'ok' | 'already_submitted' | 'already_logged_in'

/**
 * Registers the student for today's exam. The first login of the day saves
 * the ID + name; a second same-day login with the same ID is rejected.
 */
export async function loginStudent(
  studentId: string,
  studentName: string,
): Promise<LoginStatus> {
  const { data, error } = await supabase.rpc('login_student', {
    p_student_id: studentId,
    p_student_name: studentName,
  })
  if (error) throw new Error(`Could not log in: ${error.message}`)
  return data as LoginStatus
}

/** Grades on the server via the submit_exam RPC and locks this device. */
export async function submitExam(
  studentId: string,
  studentName: string,
  answers: AnswerMap,
): Promise<SubmissionResult> {
  const { data, error } = await supabase.rpc('submit_exam', {
    p_student_id: studentId,
    p_student_name: studentName,
    p_answers: answers,
  })
  if (error) throw new Error(error.message)

  const row = Array.isArray(data) ? data[0] : data
  const result: SubmissionResult = { score: row.score, total: row.total }

  const submission: StoredSubmission = {
    ...result,
    id: row.id,
    studentId,
    studentName,
    submittedAt: new Date().toISOString(),
  }
  localStorage.setItem(SUBMISSION_KEY, JSON.stringify(submission))
  localStorage.removeItem(ATTEMPT_KEY)
  localStorage.removeItem(DRAFT_KEY)

  return result
}

// ---------- Admin ----------

export async function fetchQuestions(): Promise<Question[]> {
  const { data, error } = await supabase
    .from('questions')
    .select('*')
    .order('created_at', { ascending: true })
  if (error) throw new Error(`Could not load questions: ${error.message}`)
  return data ?? []
}

export async function addQuestion(
  section: string,
  question: string,
  options: string[],
  correctIndex: number,
): Promise<void> {
  const { error } = await supabase.from('questions').insert({
    section,
    question,
    options,
    correct_index: correctIndex,
  })
  if (error) throw new Error(`Could not add the question: ${error.message}`)
}

export async function deleteQuestion(id: string): Promise<void> {
  const { error } = await supabase.from('questions').delete().eq('id', id)
  if (error) throw new Error(`Could not delete the question: ${error.message}`)
}

interface SubmissionRow {
  id: string
  student_id: string
  student_name: string
  score: number
  total: number
  created_at: string
}

export async function fetchSubmissions(): Promise<StoredSubmission[]> {
  const { data, error } = await supabase
    .from('submissions')
    .select('id, student_id, student_name, score, total, created_at')
    .order('created_at', { ascending: false })
  if (error) throw new Error(`Could not load submissions: ${error.message}`)
  return ((data ?? []) as SubmissionRow[]).map((row) => ({
    id: row.id,
    studentId: row.student_id,
    studentName: row.student_name,
    score: row.score,
    total: row.total,
    submittedAt: row.created_at,
  }))
}

/** Admin: deletes a submission and its login record, unblocking the student. */
export async function deleteSubmission(id: string): Promise<void> {
  const { error } = await supabase.rpc('admin_delete_submission', { p_id: id })
  if (error) throw new Error(`Could not delete the submission: ${error.message}`)
}

interface LoginRow {
  id: string
  student_id: string
  student_name: string
  created_at: string
}

/** Admin: today's student logins, newest first. */
export async function fetchTodayLogins(): Promise<ExamLogin[]> {
  const { data, error } = await supabase
    .from('exam_logins')
    .select('id, student_id, student_name, created_at')
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw new Error(`Could not load logins: ${error.message}`)
  const today = new Date().toDateString()
  return ((data ?? []) as LoginRow[])
    .filter((row) => new Date(row.created_at).toDateString() === today)
    .map((row) => ({
      id: row.id,
      studentId: row.student_id,
      studentName: row.student_name,
      loggedInAt: row.created_at,
    }))
}

/** Admin: removes a login record so the student can log in again today. */
export async function deleteLogin(id: string): Promise<void> {
  const { error } = await supabase.from('exam_logins').delete().eq('id', id)
  if (error) throw new Error(`Could not remove the login: ${error.message}`)
}

// ---------- Auth ----------

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Error(error.message)
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut()
}

/**
 * Creates another admin account. Returns a status message: depending on the
 * project's email settings the new admin may need to confirm their email
 * before they can sign in.
 */
export async function addAdmin(email: string, password: string): Promise<string> {
  const client = createSignUpClient()
  const { data, error } = await client.auth.signUp({ email, password })
  if (error) throw new Error(error.message)

  // With email confirmation enabled, Supabase returns a placeholder user with
  // no identities when the email is already registered.
  if (data.user && data.user.identities && data.user.identities.length === 0) {
    throw new Error('An account with this email already exists.')
  }

  return data.session
    ? `Admin account for ${email} created — they can sign in right away.`
    : `Admin account for ${email} created — they must confirm their email before signing in.`
}
