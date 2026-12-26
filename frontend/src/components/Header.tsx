import { Link, NavLink } from 'react-router-dom'
import { useAuth } from '../state/AuthContext'
import ThemeToggle from './ui/ThemeToggle'

export default function Header() {
  const { user, logout } = useAuth()
  const initial = user?.name?.trim().slice(0, 1).toUpperCase() || 'G'
  return (
    <header className="app-header">
      <Link to="/chat" className="brand" aria-label="Twiggy Genie home">
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="20" height="20" fill="none">
            <path
              d="M16 3.5c.7 5.9 3.6 8.8 9.5 9.5-5.9.7-8.8 3.6-9.5 9.5-.7-5.9-3.6-8.8-9.5-9.5 5.9-.7 8.8-3.6 9.5-9.5Z"
              fill="currentColor"
            />
            <path
              d="M25.5 20.5c.3 2.3 1.4 3.4 3.7 3.7-2.3.3-3.4 1.4-3.7 3.7-.3-2.3-1.4-3.4-3.7-3.7 2.3-.3 3.4-1.4 3.7-3.7Z"
              fill="currentColor"
              opacity=".7"
            />
          </svg>
        </span>
        <span className="brand-copy">
          <span className="brand-name">Twiggy Genie</span>
          <span className="brand-tagline" aria-hidden="true">AI food concierge</span>
        </span>
      </Link>
      <nav className="nav-links" aria-label="Main navigation">
        <NavLink to="/chat">
          <svg viewBox="0 0 20 20" width="15" height="15" fill="none" aria-hidden="true">
            <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h7A2.5 2.5 0 0 1 16 5.5v5A2.5 2.5 0 0 1 13.5 13H9l-4 3.5V13A2.5 2.5 0 0 1 4 10.5v-5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
          Chat
        </NavLink>
        <NavLink to="/orders">
          <svg viewBox="0 0 20 20" width="15" height="15" fill="none" aria-hidden="true">
            <path d="M5 3.5h10a1 1 0 0 1 1 1v12l-3-2-3 2-3-2-3 2v-12a1 1 0 0 1 1-1Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            <path d="M7.5 7.5h5M7.5 10.5h3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          Orders
        </NavLink>
        <NavLink to="/profile">
          <svg viewBox="0 0 20 20" width="15" height="15" fill="none" aria-hidden="true">
            <circle cx="10" cy="7" r="3" stroke="currentColor" strokeWidth="1.5" />
            <path d="M4 16.5c.8-2.8 3.1-4.5 6-4.5s5.2 1.7 6 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          Profile
        </NavLink>
      </nav>
      <div className="header-user">
        <ThemeToggle />
        {user?.name && (
          <span className="user-chip">
            <span className="user-avatar" aria-hidden="true">{initial}</span>
            <span className="user-name">{user.name}</span>
          </span>
        )}
        <button type="button" className="button-secondary header-logout" onClick={logout}>
          Log out
        </button>
      </div>
    </header>
  )
}
