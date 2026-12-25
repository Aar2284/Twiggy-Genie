import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '../../api/http'
import { useAuth } from '../../state/AuthContext'
import ErrorBanner from '../ui/ErrorBanner'
import Spinner from '../ui/Spinner'
import AuthHero from './AuthHero'

interface LocationState {
  from?: string
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function LoginPage() {
  const { user, token, login, loading: authLoading } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as LocationState | null)?.from ?? '/chat'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({})
  const [banner, setBanner] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (authLoading) {
    return (
      <main className="main-content">
        <Spinner />
      </main>
    )
  }
  if (token && user) {
    return <Navigate to={from} replace />
  }

  const fillDemo = (kind: 'veg' | 'nonveg') => {
    setEmail(kind === 'veg' ? 'demo.veg@twiggy.test' : 'demo.nonveg@twiggy.test')
    setPassword('DemoPass123!')
    setFieldErrors({})
    setBanner(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const errors: { email?: string; password?: string } = {}
    const trimmedEmail = email.trim()
    if (!trimmedEmail) errors.email = 'Email is required.'
    else if (!EMAIL_RE.test(trimmedEmail)) errors.email = 'Enter a valid email address.'
    if (!password) errors.password = 'Password is required.'
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    setSubmitting(true)
    setBanner(null)
    try {
      await login(trimmedEmail, password)
      navigate(from, { replace: true })
    } catch (error) {
      if (error instanceof ApiError) {
        setBanner(error.status === 401 ? 'Invalid email or password.' : error.message)
      } else {
        setBanner('Could not log in. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="main-content auth-page">
      <div className="auth-shell">
        <AuthHero
          eyebrow="Your table is ready"
          title="Dinner plans, handled with care."
          subtitle="Tell Genie what sounds good. It searches Twiggy, respects your diet and allergies, and confirms every order before placing it."
          points={[
            'Personalised to your diet, allergens, city and budget',
            'Every tool step visible in the conversation',
            'Preview and confirm before any order is placed',
          ]}
        />
        <div className="card auth-card auth-card-login">
        <span className="eyebrow">Welcome back</span>
        <h1>Log in to Twiggy Genie</h1>
        <p className="muted">Order from Twiggy with a little help from Genie.</p>

        {banner && <ErrorBanner message={banner} />}

        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="login-email">Email</label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
                if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }))
              }}
              aria-invalid={Boolean(fieldErrors.email)}
            />
            {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
          </div>
          <div className="field">
            <label htmlFor="login-password">Password</label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value)
                if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: undefined }))
              }}
              aria-invalid={Boolean(fieldErrors.password)}
            />
            {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
          </div>
          <button type="submit" disabled={submitting}>
            {submitting ? 'Logging in…' : 'Log in'}
          </button>
        </form>

        <div className="demo-buttons">
          <p className="muted">Demo quick-fill</p>
          <div className="chip-row">
            <button type="button" className="button-secondary" onClick={() => fillDemo('veg')}>
              Veg demo
            </button>
            <button type="button" className="button-secondary" onClick={() => fillDemo('nonveg')}>
              Non-veg demo
            </button>
          </div>
        </div>

        <p className="auth-switch">
          New here? <Link to="/signup" state={location.state}>Create an account</Link>
        </p>
        </div>
      </div>
    </main>
  )
}
