import { Link, NavLink } from 'react-router-dom'
import { useAuth } from '../state/AuthContext'

export default function Header() {
  const { user, logout } = useAuth()
  return (
    <header className="app-header">
      <Link to="/chat" className="brand">
        <span className="brand-mark">TG</span>
        <span>Twiggy Genie</span>
      </Link>
      <nav className="nav-links" aria-label="Main navigation">
        <NavLink to="/chat">Chat</NavLink>
        <NavLink to="/orders">Orders</NavLink>
        <NavLink to="/profile">Profile</NavLink>
      </nav>
      <div className="header-user">
        {user?.name && <span className="muted">{user.name}</span>}
        <button type="button" className="button-secondary" onClick={logout}>
          Log out
        </button>
      </div>
    </header>
  )
}
