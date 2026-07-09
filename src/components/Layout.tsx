import { useEffect, useRef } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { signOut } from '../lib/api'

/** Ends the admin session as soon as the admin navigates away from /admin. */
function useAutoSignOutOnLeavingAdmin() {
  const location = useLocation()
  const prevPath = useRef(location.pathname)

  useEffect(() => {
    const prev = prevPath.current
    prevPath.current = location.pathname
    if (prev.startsWith('/admin') && !location.pathname.startsWith('/admin')) {
      signOut()
    }
  }, [location.pathname])
}

export default function Layout() {
  useAutoSignOutOnLeavingAdmin()

  return (
    <div className="app">
      <div className="aurora" aria-hidden="true">
        <span className="aurora-blob aurora-a" />
        <span className="aurora-blob aurora-b" />
        <span className="aurora-blob aurora-c" />
      </div>

      <header className="topbar">
        <NavLink to="/" className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Nova<span className="brand-accent">Exam</span>
        </NavLink>
        <nav className="nav">
          <NavLink to="/" end>
            Exam
          </NavLink>
          <NavLink to="/admin">Admin</NavLink>
        </nav>
      </header>

      <main className="main">
        <Outlet />
      </main>

      <footer className="footer">React · Vite · TypeScript · Supabase</footer>
    </div>
  )
}
