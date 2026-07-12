import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import ConfirmDialog from '../components/ConfirmDialog'
import {
  addAdmin,
  addQuestion,
  deleteLogin,
  deleteQuestion,
  deleteSubmission,
  fetchQuestions,
  fetchSubmissions,
  fetchTodayLogins,
  getSettings,
  getSubmission,
  resetExamState,
  saveSettings,
  signIn,
  signOut,
} from '../lib/api'
import { supabase } from '../lib/supabase'
import type { ExamLogin, Question, StoredSubmission } from '../types'

export default function AdminPage() {
  const [session, setSession] = useState<Session | null>(null)
  const [checkingSession, setCheckingSession] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setCheckingSession(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  if (checkingSession) {
    return (
      <div className="status">
        <span className="spinner" aria-hidden="true" />
        Checking session…
      </div>
    )
  }

  return session ? <QuestionManager onSignOut={() => signOut()} /> : <LoginForm />
}

function LoginForm() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      await signIn(email, password)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="page page-center">
      <section className="hero">
        <p className="eyebrow">Restricted area</p>
        <h1>
          Admin <span className="text-gradient">console</span>
        </h1>
        <p className="subtitle">
          Sign in with the admin account created in Supabase (Authentication → Users).
        </p>
      </section>

      <form onSubmit={handleLogin} className="card form login-card">
        <label className="field">
          <span className="field-label">Email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="admin@example.com"
            required
          />
        </label>
        <label className="field">
          <span className="field-label">Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            required
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" className="btn btn-primary" disabled={loading}>
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  )
}

function ExamSettingsCard() {
  const [duration, setDuration] = useState(60)
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmingReset, setConfirmingReset] = useState(false)
  const submission = getSubmission()

  useEffect(() => {
    getSettings()
      .then((settings) => setDuration(settings.durationMinutes))
      .catch((e: Error) => setMessage(e.message))
  }, [])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    const minutes = Math.max(1, Math.min(600, Math.round(duration)))
    setSaving(true)
    try {
      await saveSettings({ durationMinutes: minutes })
      setDuration(minutes)
      setMessage(`Saved — exam duration is now ${minutes} minutes.`)
    } catch (err) {
      setMessage((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleReset = () => {
    resetExamState()
    setConfirmingReset(false)
    setMessage('Exam attempt cleared — the exam can be taken again on this device.')
  }

  return (
    <form onSubmit={handleSave} className="card form">
      <h2 className="card-title">Exam settings</h2>
      <div className="settings-row">
        <label className="field">
          <span className="field-label">Duration (minutes)</span>
          <input
            type="number"
            min={1}
            max={600}
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value))}
            required
          />
        </label>
        <button type="submit" className="btn btn-ghost" disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="btn btn-danger" onClick={() => setConfirmingReset(true)}>
          Reset exam attempt
        </button>
      </div>
      <p className="hint">
        Students get one attempt; the timer auto-submits when it runs out.{' '}
        {submission
          ? `Current state: submitted by ${submission.studentName} (${submission.score}/${submission.total}).`
          : 'Current state: no submission yet.'}
      </p>
      {message && <p className="success">{message}</p>}

      <ConfirmDialog
        open={confirmingReset}
        title="Reset exam attempt?"
        message={
          submission ? (
            <p>
              This clears the submission by <strong>{submission.studentName}</strong> (
              {submission.score}/{submission.total}) and unlocks the exam for a new attempt. This
              cannot be undone.
            </p>
          ) : (
            <p>This clears any in-progress attempt and unlocks the exam. This cannot be undone.</p>
          )
        }
        confirmLabel="Reset"
        onConfirm={handleReset}
        onCancel={() => setConfirmingReset(false)}
      />
    </form>
  )
}

const EMPTY_OPTIONS = ['', '', '', '']
const NEW_SECTION = '__new__'

function QuestionManager({ onSignOut }: { onSignOut: () => void }) {
  const [questions, setQuestions] = useState<Question[]>([])
  const [section, setSection] = useState('Mathematics')
  const [addingSection, setAddingSection] = useState(false)
  const [newSection, setNewSection] = useState('')
  const [questionText, setQuestionText] = useState('')
  const [options, setOptions] = useState<string[]>(EMPTY_OPTIONS)
  const [correctIndex, setCorrectIndex] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<Question | null>(null)
  const [tab, setTab] = useState<'questions' | 'submissions' | 'admins'>('questions')

  const loadQuestions = () => {
    fetchQuestions()
      .then(setQuestions)
      .catch((e: Error) => setError(e.message))
  }

  useEffect(loadQuestions, [])

  const sectionNames = [
    ...new Set(['Mathematics', 'Science', 'Social', ...questions.map((q) => q.section)]),
  ]
  const sectionsInUse = [...new Set(questions.map((q) => q.section))]

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    const chosenSection = (addingSection ? newSection : section).trim()
    if (!chosenSection) {
      setError('Please choose a section for the question.')
      return
    }
    const trimmedOptions = options.map((o) => o.trim()).filter(Boolean)
    if (trimmedOptions.length < 2) {
      setError('Provide at least two options.')
      return
    }
    if (correctIndex >= trimmedOptions.length || !options[correctIndex].trim()) {
      setError('The correct answer must be one of the filled-in options.')
      return
    }
    setSaving(true)
    setError(null)

    try {
      // Recompute the correct index against the trimmed list (empty options removed)
      const correctText = options[correctIndex].trim()
      await addQuestion(
        chosenSection,
        questionText.trim(),
        trimmedOptions,
        trimmedOptions.indexOf(correctText),
      )
      // A brand-new section now exists in the question list, so keep it selected in the dropdown
      setSection(chosenSection)
      setAddingSection(false)
      setNewSection('')
      setQuestionText('')
      setOptions(EMPTY_OPTIONS)
      setCorrectIndex(0)
      loadQuestions()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!pendingDelete) return
    try {
      await deleteQuestion(pendingDelete.id)
      loadQuestions()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setPendingDelete(null)
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <section className="hero hero-left">
          <p className="eyebrow">Admin console</p>
          <h1>
            Manage your <span className="text-gradient">exam</span>
          </h1>
        </section>
        <button className="btn btn-ghost" onClick={onSignOut}>
          Sign out
        </button>
      </div>

      <div className="tabs" role="tablist">
        <button
          role="tab"
          aria-selected={tab === 'questions'}
          className={`tab${tab === 'questions' ? ' active' : ''}`}
          onClick={() => setTab('questions')}
        >
          Questions
        </button>
        <button
          role="tab"
          aria-selected={tab === 'submissions'}
          className={`tab${tab === 'submissions' ? ' active' : ''}`}
          onClick={() => setTab('submissions')}
        >
          Submissions
        </button>
        <button
          role="tab"
          aria-selected={tab === 'admins'}
          className={`tab${tab === 'admins' ? ' active' : ''}`}
          onClick={() => setTab('admins')}
        >
          Admins
        </button>
      </div>

      {tab === 'submissions' && <SubmissionsTab />}
      {tab === 'admins' && <AdminsTab />}

      {tab === 'questions' && (
        <>
      <ExamSettingsCard />

      <form onSubmit={handleAdd} className="card form">
        <h2 className="card-title">New question</h2>
        <label className="field">
          <span className="field-label">Section</span>
          <select
            value={addingSection ? NEW_SECTION : section}
            onChange={(e) => {
              if (e.target.value === NEW_SECTION) {
                setAddingSection(true)
              } else {
                setAddingSection(false)
                setSection(e.target.value)
              }
            }}
          >
            {sectionNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
            <option value={NEW_SECTION}>+ Add a new section…</option>
          </select>
        </label>
        {addingSection && (
          <label className="field">
            <span className="field-label">New section name</span>
            <input
              type="text"
              value={newSection}
              onChange={(e) => setNewSection(e.target.value)}
              placeholder="e.g. General Knowledge"
              autoFocus
              required
            />
          </label>
        )}
        <label className="field">
          <span className="field-label">Question</span>
          <input
            type="text"
            value={questionText}
            onChange={(e) => setQuestionText(e.target.value)}
            placeholder="Type the question…"
            required
          />
        </label>

        <div className="option-grid">
          {options.map((option, i) => (
            <label key={i} className="field option-field" title="Select the radio to mark the correct answer">
              <input
                type="radio"
                name="correct"
                checked={correctIndex === i}
                onChange={() => setCorrectIndex(i)}
              />
              <span className="option-indicator" aria-hidden="true" />
              <input
                type="text"
                value={option}
                placeholder={`Option ${String.fromCharCode(65 + i)}`}
                onChange={(e) =>
                  setOptions((prev) => prev.map((o, j) => (j === i ? e.target.value : o)))
                }
              />
            </label>
          ))}
        </div>
        <p className="hint">Tick the circle next to the correct answer.</p>

        {error && <p className="error">{error}</p>}
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : '+ Add Question'}
        </button>
      </form>

      <h2 className="section-title">
        Existing questions <span className="count-badge">{questions.length}</span>
      </h2>
      {sectionsInUse.map((sectionName) => {
        const sectionQuestions = questions.filter((q) => q.section === sectionName)
        return (
          <div key={sectionName} className="question-section">
            <h3 className="section-heading">
              {sectionName} <span className="count-badge">{sectionQuestions.length}</span>
            </h3>
            <ul className="question-list">
              {sectionQuestions.map((q, qIndex) => (
                <li key={q.id} className="card">
                  <div className="question-list-body">
                    <span className="question-number">{String(qIndex + 1).padStart(2, '0')}</span>
                    <div>
                      <strong>{q.question}</strong>
                      <ol className="answer-list">
                        {q.options.map((o, i) => (
                          <li key={i} className={i === q.correct_index ? 'correct' : ''}>
                            {o}
                            {i === q.correct_index && <span className="correct-badge">correct</span>}
                          </li>
                        ))}
                      </ol>
                    </div>
                  </div>
                  <button className="btn btn-danger" onClick={() => setPendingDelete(q)}>
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )
      })}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this question?"
        message={
          <p>
            <strong>“{pendingDelete?.question}”</strong> will be permanently removed from the exam.
            This cannot be undone.
          </p>
        }
        confirmLabel="Delete"
        onConfirm={handleDelete}
        onCancel={() => setPendingDelete(null)}
      />
        </>
      )}
    </div>
  )
}

function AdminsTab() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    setCreating(true)
    setError(null)
    setMessage(null)
    try {
      const status = await addAdmin(email.trim(), password)
      setMessage(status)
      setEmail('')
      setPassword('')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setCreating(false)
    }
  }

  return (
    <>
      <form onSubmit={handleCreate} className="card form">
        <h2 className="card-title">Add admin</h2>
        <div className="settings-row">
          <label className="field">
            <span className="field-label">Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="new-admin@example.com"
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              required
            />
          </label>
          <button type="submit" className="btn btn-primary" disabled={creating}>
            {creating ? 'Creating…' : '+ Add Admin'}
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        {message && <p className="success">{message}</p>}
      </form>

      <div className="card">
        <h2 className="card-title">Managing admins</h2>
        <p className="hint">
          New admins get full access to this console. Share the password with them securely and
          ask them to change it. The complete list of admin accounts — including removing one —
          is managed in the Supabase dashboard under <strong>Authentication → Users</strong>.
        </p>
      </div>
    </>
  )
}

function SubmissionsTab() {
  const [submissions, setSubmissions] = useState<StoredSubmission[]>([])
  const [logins, setLogins] = useState<ExamLogin[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<StoredSubmission | null>(null)
  const [pendingUnblock, setPendingUnblock] = useState<ExamLogin | null>(null)

  const load = () => {
    Promise.all([fetchSubmissions(), fetchTodayLogins()])
      .then(([loadedSubmissions, loadedLogins]) => {
        setSubmissions(loadedSubmissions)
        setLogins(loadedLogins)
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false))
  }

  useEffect(load, [])

  const handleDelete = async () => {
    if (!pendingDelete) return
    try {
      await deleteSubmission(pendingDelete.id)
      load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setPendingDelete(null)
    }
  }

  const handleUnblock = async () => {
    if (!pendingUnblock) return
    try {
      await deleteLogin(pendingUnblock.id)
      load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setPendingUnblock(null)
    }
  }

  const today = new Date().toDateString()
  const submittedToday = new Set(
    submissions
      .filter((s) => new Date(s.submittedAt).toDateString() === today)
      .map((s) => s.studentId),
  )

  if (loading) {
    return (
      <div className="status">
        <span className="spinner" aria-hidden="true" />
        Loading submissions…
      </div>
    )
  }

  return (
    <>
      {submissions.length === 0 ? (
        <div className="card empty-state">
          No submissions yet — scores will appear here as students finish the exam.
        </div>
      ) : (
    <div className="card table-card">
      <h2 className="card-title">
        Submissions <span className="count-badge">{submissions.length}</span>
      </h2>
      {error && <p className="error">{error}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Student ID</th>
              <th>Student name</th>
              <th>Marks</th>
              <th>Submitted on</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {submissions.map((s) => {
              const pct = s.total > 0 ? Math.round((s.score / s.total) * 100) : 0
              return (
                <tr key={s.id}>
                  <td className="mono">{s.studentId}</td>
                  <td>{s.studentName}</td>
                  <td>
                    <strong>
                      {s.score} / {s.total}
                    </strong>{' '}
                    <span className={`pct-badge ${pct >= 60 ? 'pct-good' : pct >= 40 ? 'pct-mid' : 'pct-low'}`}>
                      {pct}%
                    </span>
                  </td>
                  <td className="muted">
                    {new Date(s.submittedAt).toLocaleString(undefined, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </td>
                  <td>
                    <button className="btn btn-danger" onClick={() => setPendingDelete(s)}>
                      Delete
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

    </div>
      )}

      <div className="card table-card">
        <h2 className="card-title">
          Today's logins <span className="count-badge">{logins.length}</span>
        </h2>
        {logins.length === 0 ? (
          <p className="hint">No students have logged in today.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Student ID</th>
                  <th>Student name</th>
                  <th>Logged in at</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {logins.map((login) => {
                  const submitted = submittedToday.has(login.studentId)
                  return (
                    <tr key={login.id}>
                      <td className="mono">{login.studentId}</td>
                      <td>{login.studentName}</td>
                      <td className="muted">
                        {new Date(login.loggedInAt).toLocaleTimeString(undefined, {
                          timeStyle: 'short',
                        })}
                      </td>
                      <td>
                        <span className={`pct-badge ${submitted ? 'pct-good' : 'pct-mid'}`}>
                          {submitted ? 'Submitted' : 'Writing'}
                        </span>
                      </td>
                      <td>
                        {!submitted && (
                          <button className="btn btn-danger" onClick={() => setPendingUnblock(login)}>
                            Unblock
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint">
          A student ID can log in once per day. "Unblock" lets a student log in again — use it
          when someone lost their session (closed browser, crashed device) before submitting.
        </p>
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this submission?"
        message={
          <p>
            The submission by <strong>{pendingDelete?.studentName}</strong> (
            {pendingDelete?.studentId}) will be permanently removed — this also allows them to
            take the exam again today. This cannot be undone.
          </p>
        }
        confirmLabel="Delete"
        onConfirm={handleDelete}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmDialog
        open={pendingUnblock !== null}
        title="Unblock this student?"
        message={
          <p>
            <strong>{pendingUnblock?.studentName}</strong> ({pendingUnblock?.studentId}) will be
            able to log in and take the exam again today.
          </p>
        }
        confirmLabel="Unblock"
        onConfirm={handleUnblock}
        onCancel={() => setPendingUnblock(null)}
      />
    </>
  )
}
