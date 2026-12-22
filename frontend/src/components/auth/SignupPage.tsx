import { Link } from 'react-router-dom'

export default function SignupPage() {
  return (
    <section className="page">
      <div className="card auth-card">
        <h1>Create your Twiggy Genie profile</h1>
        <p className="muted">Onboarding UI will be implemented in Phase F1.</p>
        <p>
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </div>
    </section>
  )
}
