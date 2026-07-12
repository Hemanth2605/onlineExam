import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { getSubmission } from '../lib/api'
import type { SubmissionResult } from '../types'

interface ResultState extends SubmissionResult {
  studentName: string
  timedOut?: boolean
  tabSwitched?: boolean
}

function verdict(pct: number): string {
  if (pct >= 80) return 'Outstanding — you crushed it!'
  if (pct >= 60) return 'Great job — solid performance.'
  if (pct >= 40) return 'Good effort — keep sharpening up.'
  return 'Keep practicing — you will get there.'
}

export default function ResultPage() {
  const location = useLocation()
  const stored = getSubmission()
  const state =
    (location.state as ResultState | null) ??
    (stored
      ? { studentName: stored.studentName, score: stored.score, total: stored.total }
      : null)

  const pct = state && state.total > 0 ? Math.round((state.score / state.total) * 100) : 0
  const [displayPct, setDisplayPct] = useState(0)

  useEffect(() => {
    let raf = 0
    const start = performance.now()
    const duration = 1200
    const tick = (now: number) => {
      const t = Math.min((now - start) / duration, 1)
      const eased = 1 - Math.pow(1 - t, 3)
      setDisplayPct(Math.round(eased * pct))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [pct])

  if (!state) {
    return (
      <div className="page page-center">
        <div className="card empty-state">
          <p>No result to show yet.</p>
          <Link className="btn btn-primary" to="/">
            Take the exam
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="page page-center">
      <section className="hero">
        <p className="eyebrow">Results are in</p>
        <h1>
          Well done, <span className="text-gradient">{state.studentName}</span>
        </h1>
        {state.timedOut && (
          <p className="subtitle">Time ran out — your answers were submitted automatically.</p>
        )}
        {state.tabSwitched && (
          <p className="subtitle warn-text">
            You left the exam tab after being warned — your exam was submitted automatically and
            you were logged out.
          </p>
        )}
      </section>

      <div className="card result-card">
        <div
          className="score-ring"
          style={{ '--p': displayPct } as React.CSSProperties}
          role="img"
          aria-label={`Score ${state.score} out of ${state.total}`}
        >
          <div className="score-ring-inner">
            <span className="score-pct">{displayPct}%</span>
            <span className="score-frac">
              {state.score} / {state.total}
            </span>
          </div>
        </div>
        <p className="verdict">{verdict(pct)}</p>
        <p className="hint">The exam is now locked — one attempt per student.</p>
      </div>
    </div>
  )
}
