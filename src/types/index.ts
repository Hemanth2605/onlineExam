/** A question as seen by students (no correct answer exposed). */
export interface ExamQuestion {
  id: string
  section: string
  question: string
  options: string[]
}

/** A question as managed by the admin. */
export interface Question extends ExamQuestion {
  correct_index: number
  created_at: string
}

/** Map of question id -> selected option index. */
export type AnswerMap = Record<string, number>

export interface SubmissionResult {
  score: number
  total: number
}

/** Exam configuration, editable by the admin. */
export interface ExamSettings {
  durationMinutes: number
}

/** An exam in progress (started but not yet submitted). */
export interface ExamAttempt {
  studentId: string
  studentName: string
  startedAt: number // epoch ms
}

/** A student's daily login record (admin view). */
export interface ExamLogin {
  id: string
  studentId: string
  studentName: string
  loggedInAt: string
}

/** A finished exam. Its existence locks the question paper for the day. */
export interface StoredSubmission extends SubmissionResult {
  id: string
  studentId: string
  studentName: string
  submittedAt: string
}
