import { Link } from 'react-router-dom'

export default function LoginPage() {
  return (
    <section className="page">
      <div className="card auth-card">
        <h1>Log in to Twiggy Genie</h1>
        <p className="muted">Auth UI will be implemented in Phase F1.</p>
        <p>
          New here? <Link to="/signup">Create an account</Link>
        </p>
      </div>
    </section>
  )
}
