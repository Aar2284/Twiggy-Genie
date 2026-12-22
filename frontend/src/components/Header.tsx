import { Link, NavLink } from 'react-router-dom'

export default function Header() {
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
    </header>
  )
}
