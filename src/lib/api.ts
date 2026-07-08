// Local mock data layer. Mirrors the calls the app will later make to
// Supabase (see supabase.ts and supabase/schema.sql), so switching the
// backend only means changing the bodies of these functions.
//
// Questions are kept in localStorage (seeded from src/data/questions.ts)
// so admin changes survive a page reload.

import { seedQuestions } from '../data/questions'
import type {
  AnswerMap,
  ExamAttempt,
  ExamQuestion,
  ExamSettings,
  Question,
  StoredSubmission,
  SubmissionResult,
} from '../types'

const QUESTIONS_KEY = 'online-exam.questions.v2'
const LEGACY_QUESTIONS_KEY = 'online-exam.questions'
const OLD_SEED_IDS = new Set(['q1', 'q2', 'q3', 'q4', 'q5'])
const ADMIN_KEY = 'online-exam.admin'
const SETTINGS_KEY = 'online-exam.settings'
const ATTEMPT_KEY = 'online-exam.attempt'
const SUBMISSION_KEY = 'online-exam.submission'
const SUBMISSIONS_KEY = 'online-exam.submissions'
const DRAFT_KEY = 'online-exam.draft-answers'

const DEFAULT_SETTINGS: ExamSettings = { durationMinutes: 60 }

function readJson<T>(key: string): T | null {
  const raw = localStorage.getItem(key)
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function loadQuestions(): Question[] {
  const questions = readJson<Question[]>(QUESTIONS_KEY)
  if (questions) return questions

  // First run on v2: reseed with sectioned questions, but carry over any
  // admin-added questions from the pre-section storage format.
  const legacy = readJson<Question[]>(LEGACY_QUESTIONS_KEY) ?? []
  const custom = legacy
    .filter((q) => !OLD_SEED_IDS.has(q.id))
    .map((q) => ({ ...q, section: q.section ?? 'General' }))
  const seeded = [...seedQuestions, ...custom]
  localStorage.setItem(QUESTIONS_KEY, JSON.stringify(seeded))
  localStorage.removeItem(LEGACY_QUESTIONS_KEY)
  return seeded
}

function saveQuestions(questions: Question[]) {
  localStorage.setItem(QUESTIONS_KEY, JSON.stringify(questions))
}

// ---------- Settings ----------

export function getSettings(): ExamSettings {
  const settings = readJson<ExamSettings>(SETTINGS_KEY)
  if (settings && Number.isFinite(settings.durationMinutes) && settings.durationMinutes > 0) {
    return settings
  }
  return DEFAULT_SETTINGS
}

export function saveSettings(settings: ExamSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
}

// ---------- Attempt lifecycle ----------

export function getAttempt(): ExamAttempt | null {
  return readJson<ExamAttempt>(ATTEMPT_KEY)
}

export function startAttempt(studentName: string): ExamAttempt {
  const attempt: ExamAttempt = { studentName, startedAt: Date.now() }
  localStorage.setItem(ATTEMPT_KEY, JSON.stringify(attempt))
  return attempt
}

/** The finished exam, if any — its existence means the paper is locked. */
export function getSubmission(): StoredSubmission | null {
  return readJson<StoredSubmission>(SUBMISSION_KEY)
}

/** Admin action: clears the attempt/submission so the exam can be taken again. */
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

/** Questions without the correct answer (matches the exam_questions view). */
export async function fetchExamQuestions(): Promise<ExamQuestion[]> {
  return loadQuestions().map(({ id, section, question, options }) => ({
    id,
    section,
    question,
    options,
  }))
}

/** Grades the answers (matches the submit_exam RPC) and locks the exam. */
export async function submitExam(
  studentName: string,
  answers: AnswerMap,
): Promise<SubmissionResult> {
  const questions = loadQuestions()
  const score = questions.filter((q) => answers[q.id] === q.correct_index).length
  const result: SubmissionResult = { score, total: questions.length }

  const submission: StoredSubmission = {
    ...result,
    id: `NE-${crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()}`,
    studentName,
    submittedAt: new Date().toISOString(),
  }

  // Lock this device's exam and append to the permanent submissions record
  localStorage.setItem(SUBMISSION_KEY, JSON.stringify(submission))
  const history = readJson<StoredSubmission[]>(SUBMISSIONS_KEY) ?? []
  history.push(submission)
  localStorage.setItem(SUBMISSIONS_KEY, JSON.stringify(history))

  localStorage.removeItem(ATTEMPT_KEY)
  localStorage.removeItem(DRAFT_KEY)

  return result
}

/** All submitted papers, newest first (matches a future `submissions` table query). */
export async function fetchSubmissions(): Promise<StoredSubmission[]> {
  const history = readJson<StoredSubmission[]>(SUBMISSIONS_KEY) ?? []
  return [...history].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
}

// ---------- Admin ----------

export async function fetchQuestions(): Promise<Question[]> {
  return [...loadQuestions()].sort((a, b) => a.created_at.localeCompare(b.created_at))
}

export async function addQuestion(
  section: string,
  question: string,
  options: string[],
  correctIndex: number,
): Promise<void> {
  const questions = loadQuestions()
  questions.push({
    id: crypto.randomUUID(),
    section,
    question,
    options,
    correct_index: correctIndex,
    created_at: new Date().toISOString(),
  })
  saveQuestions(questions)
}

export async function deleteQuestion(id: string): Promise<void> {
  saveQuestions(loadQuestions().filter((q) => q.id !== id))
}

// ---------- Auth (mocked — any email/password signs in) ----------

export function isAdminSignedIn(): boolean {
  return sessionStorage.getItem(ADMIN_KEY) === 'true'
}

export async function signIn(email: string, password: string): Promise<void> {
  void email
  void password
  sessionStorage.setItem(ADMIN_KEY, 'true')
}

export function signOut(): void {
  sessionStorage.removeItem(ADMIN_KEY)
}
