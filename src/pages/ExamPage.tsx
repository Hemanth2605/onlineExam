import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import {
  fetchExamQuestions,
  getAttempt,
  getSettings,
  getTodaysSubmission,
  loginStudent,
  loadDraftAnswers,
  saveDraftAnswers,
  startAttempt,
  submitExam,
} from '../lib/api'
import type { AnswerMap, ExamQuestion } from '../types'

const LOW_TIME_SECONDS = 5 * 60

// How many times a student may leave the exam tab before the paper is auto-submitted.
const TAB_SWITCH_LIMIT = 1

type FinishReason = 'manual' | 'timeout' | 'tab-switch'

function formatTime(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export default function ExamPage() {
  const navigate = useNavigate()
  const [questions, setQuestions] = useState<ExamQuestion[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [submission] = useState(getTodaysSubmission())
  const [attempt, setAttempt] = useState(getAttempt())
  const [studentId, setStudentId] = useState('')
  const [studentName, setStudentName] = useState('')
  const [starting, setStarting] = useState(false)
  const [answers, setAnswers] = useState<AnswerMap>(loadDraftAnswers)
  const [remaining, setRemaining] = useState<number | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [sectionIndex, setSectionIndex] = useState(0)
  const [durationMinutes, setDurationMinutes] = useState(60)
  const [tabWarning, setTabWarning] = useState(false)

  const durationSeconds = durationMinutes * 60
  const tabSwitchesRef = useRef(0)
  const finishingRef = useRef(false)
  const answersRef = useRef(answers)
  answersRef.current = answers

  // Sections in the order they appear in the paper
  const sections = useMemo(() => {
    const names: string[] = []
    for (const q of questions) {
      if (!names.includes(q.section)) names.push(q.section)
    }
    return names
  }, [questions])

  const currentSection = sections[sectionIndex] ?? ''
  const sectionQuestions = useMemo(
    () => questions.filter((q) => q.section === currentSection),
    [questions, currentSection],
  )
  const isLastSection = sectionIndex === sections.length - 1

  useEffect(() => {
    Promise.all([fetchExamQuestions(), getSettings()])
      .then(([loadedQuestions, settings]) => {
        setQuestions(loadedQuestions)
        setDurationMinutes(settings.durationMinutes)
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  // Persist draft answers so a refresh mid-exam doesn't lose them
  useEffect(() => {
    if (attempt && !submission) saveDraftAnswers(answers)
  }, [answers, attempt, submission])

  const finish = useCallback(
    async (reason: FinishReason) => {
      if (finishingRef.current) return
      const activeAttempt = getAttempt()
      if (!activeAttempt) return
      finishingRef.current = true
      setSubmitting(true)

      try {
        const result = await submitExam(
          activeAttempt.studentId,
          activeAttempt.studentName,
          answersRef.current,
        )
        navigate('/result', {
          state: {
            ...result,
            studentName: activeAttempt.studentName,
            timedOut: reason === 'timeout',
            tabSwitched: reason === 'tab-switch',
          },
          replace: true,
        })
      } catch (e) {
        finishingRef.current = false
        setSubmitting(false)
        setError((e as Error).message)
      }
    },
    [navigate],
  )

  // Countdown — derived from the persisted start time, so refreshes don't reset it
  useEffect(() => {
    if (!attempt || submission) return
    const deadline = attempt.startedAt + durationSeconds * 1000
    const secondsLeft = () => Math.max(0, Math.round((deadline - Date.now()) / 1000))

    setRemaining(secondsLeft())
    const id = setInterval(() => {
      const left = secondsLeft()
      setRemaining(left)
      if (left <= 0) {
        clearInterval(id)
        finish('timeout')
      }
    }, 1000)
    return () => clearInterval(id)
  }, [attempt, durationSeconds, submission, finish])

  // Proctoring — leaving the exam tab warns once, then auto-submits.
  // `visibilitychange` catches tab switches and minimising; `blur` also catches
  // alt-tabbing to another window while the browser stays on screen.
  useEffect(() => {
    if (!attempt || submission) return

    // A single tab switch fires both events, so count one departure until they come back
    let away = false

    const handleLeave = () => {
      if (away || finishingRef.current) return
      away = true
      tabSwitchesRef.current += 1
      if (tabSwitchesRef.current > TAB_SWITCH_LIMIT) {
        setTabWarning(false)
        finish('tab-switch')
      } else {
        setTabWarning(true)
      }
    }

    const handleReturn = () => {
      if (document.visibilityState === 'visible') away = false
    }

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') handleLeave()
      else handleReturn()
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', handleLeave)
    window.addEventListener('focus', handleReturn)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', handleLeave)
      window.removeEventListener('focus', handleReturn)
    }
  }, [attempt, submission, finish])

  const handleStart = async () => {
    const id = studentId.trim()
    const name = studentName.trim()
    if (!id || !name) {
      setError('Please enter your student ID and name to start the exam.')
      return
    }
    setStarting(true)
    setError(null)
    try {
      const status = await loginStudent(id, name)
      if (status === 'already_submitted') {
        setError('This student ID has already taken the exam today. You can take it again tomorrow.')
        return
      }
      if (status === 'already_logged_in') {
        setError(
          'This student ID is already logged in for today. If that was you and you lost your session, ask the admin to unblock your ID.',
        )
        return
      }
      setAttempt(startAttempt(id, name))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setStarting(false)
    }
  }

  const selectAnswer = (questionId: string, optionIndex: number) => {
    setAnswers((prev) => ({ ...prev, [questionId]: optionIndex }))
  }

  const goToSection = (index: number) => {
    setSectionIndex(index)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  if (loading) {
    return (
      <div className="status">
        <span className="spinner" aria-hidden="true" />
        Loading questions…
      </div>
    )
  }

  // ---------- Already submitted: the paper is locked ----------
  if (submission) {
    return (
      <div className="page page-center">
        <section className="hero">
          <p className="eyebrow">Exam completed</p>
          <h1>
            You're all <span className="text-gradient">done</span>
          </h1>
          <p className="subtitle">
            Today's exam has been submitted from this device — the question paper is locked. You
            can take the exam again tomorrow.
          </p>
        </section>
        <div className="card empty-state">
          <p>
            <strong>{submission.studentName}</strong> ({submission.studentId}) scored{' '}
            <strong>
              {submission.score} / {submission.total}
            </strong>
          </p>
          <Link className="btn btn-primary" to="/result">
            View result
          </Link>
        </div>
      </div>
    )
  }

  // ---------- Start gate: name + rules, timer begins on start ----------
  if (!attempt) {
    return (
      <div className="page page-center">
        <section className="hero">
          <p className="eyebrow">Knowledge check</p>
          <h1>
            Test your <span className="text-gradient">knowledge</span>
          </h1>
          <p className="subtitle">
            The paper has {sections.length} sections — {sections.join(', ')}. The timer starts as
            soon as you begin; when it runs out, your answers are submitted automatically. One
            attempt per day.
          </p>
          <p className="subtitle warn-text">
            Stay on this tab for the whole exam. Switching tabs or windows gets you one warning —
            do it again and your exam is submitted automatically and you are logged out.
          </p>
          <div className="info-chips">
            <span className="chip">{sections.length} sections</span>
            <span className="chip">{questions.length} questions</span>
            <span className="chip">{durationMinutes} minutes</span>
            <span className="chip">1 attempt per day</span>
          </div>
        </section>

        <div className="card form login-card">
          <label className="field">
            <span className="field-label">Student ID</span>
            <input
              type="text"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              placeholder="e.g. STU-1024"
            />
          </label>
          <label className="field">
            <span className="field-label">Your name</span>
            <input
              type="text"
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              placeholder="Enter your full name"
            />
          </label>
          {error && <p className="error">{error}</p>}
          <button
            className="btn btn-primary"
            onClick={handleStart}
            disabled={questions.length === 0 || starting}
          >
            {starting ? 'Checking…' : 'Start Exam →'}
          </button>
          {questions.length === 0 && (
            <p className="hint">No questions available yet. Ask your admin to add some.</p>
          )}
        </div>
      </div>
    )
  }

  // ---------- Active exam ----------
  const answeredCount = Object.keys(answers).length
  const progress = questions.length ? (answeredCount / questions.length) * 100 : 0
  const lowTime = remaining !== null && remaining <= LOW_TIME_SECONDS
  const answeredInSection = (name: string) =>
    questions.filter((q) => q.section === name && answers[q.id] !== undefined).length

  return (
    <div className="page">
      <section className="hero">
        <p className="eyebrow">Good luck, {attempt.studentName}</p>
        <h1>
          Section {sectionIndex + 1}: <span className="text-gradient">{currentSection}</span>
        </h1>
      </section>

      <div className="tabs section-tabs" role="tablist">
        {sections.map((name, i) => (
          <button
            key={name}
            role="tab"
            aria-selected={i === sectionIndex}
            className={`tab${i === sectionIndex ? ' active' : ''}`}
            onClick={() => goToSection(i)}
          >
            {name}
            <span className="tab-count">
              {answeredInSection(name)}/{questions.filter((q) => q.section === name).length}
            </span>
          </button>
        ))}
      </div>

      <div key={currentSection} className="section-panel">
        {sectionQuestions.map((q, qIndex) => (
          <fieldset key={q.id} className="card question">
            <legend className="question-title">
              <span className="question-number">{String(qIndex + 1).padStart(2, '0')}</span>
              {q.question}
            </legend>
            <div className="options">
              {q.options.map((option, oIndex) => (
                <label key={oIndex} className="option">
                  <input
                    type="radio"
                    name={q.id}
                    checked={answers[q.id] === oIndex}
                    onChange={() => selectAnswer(q.id, oIndex)}
                  />
                  <span className="option-indicator" aria-hidden="true" />
                  <span className="option-letter" aria-hidden="true">
                    {String.fromCharCode(65 + oIndex)}
                  </span>
                  {option}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>

      {error && <p className="error">{error}</p>}

      <div className="submit-bar card">
        <div className="progress-info">
          <span>
            <strong>{answeredCount}</strong> / {questions.length} answered · section{' '}
            {sectionIndex + 1} of {sections.length}
          </span>
          <div
            className="progress-track"
            role="progressbar"
            aria-valuenow={answeredCount}
            aria-valuemax={questions.length}
          >
            <div className="progress-fill" style={{ width: `${progress}%` }} />
          </div>
        </div>
        <span className={`timer${lowTime ? ' timer-low' : ''}`} title="Time remaining">
          ⏱ {formatTime(remaining ?? durationSeconds)}
        </span>
        {sectionIndex > 0 && (
          <button className="btn btn-ghost" onClick={() => goToSection(sectionIndex - 1)}>
            ← Previous
          </button>
        )}
        {!isLastSection ? (
          <button className="btn btn-primary" onClick={() => goToSection(sectionIndex + 1)}>
            Next Section →
          </button>
        ) : (
          <button className="btn btn-primary" onClick={() => finish('manual')} disabled={submitting}>
            {submitting ? 'Submitting…' : 'Submit Exam'}
          </button>
        )}
      </div>

      {tabWarning &&
        createPortal(
          <div className="modal-overlay">
            <div className="modal card" role="alertdialog" aria-modal="true">
              <span className="modal-icon" aria-hidden="true">
                !
              </span>
              <h2 className="modal-title">You left the exam tab</h2>
              <div className="modal-message">
                <p>
                  Switching tabs or windows during the exam is not allowed. This is your{' '}
                  <strong>only warning</strong>.
                </p>
                <p>
                  Next time you move out of this tab, your exam will be submitted automatically
                  with the answers you have so far, and you will be logged out.
                </p>
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setTabWarning(false)}
                  autoFocus
                >
                  I understand — continue
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
