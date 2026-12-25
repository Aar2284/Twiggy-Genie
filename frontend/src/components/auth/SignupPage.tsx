import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '../../api/http'
import { useAuth } from '../../state/AuthContext'
import type { Diet, SignupRequest } from '../../types/contract'
import AllergenPicker from '../ui/AllergenPicker'
import CitySelect, { CITIES, type City } from '../ui/CitySelect'
import DietPicker, { DIET_OPTIONS } from '../ui/DietPicker'
import ErrorBanner from '../ui/ErrorBanner'
import Spinner from '../ui/Spinner'
import AuthHero from './AuthHero'

interface SignupForm {
  email: string
  password: string
  name: string
  phone: string
  address: string
  city: City
  diet: Diet
  allergens: string[]
  budget: string
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const KNOWN_FIELDS = new Set([
  'email',
  'password',
  'name',
  'phone',
  'address',
  'city',
  'diet',
  'allergens',
  'budget',
])

interface ServerValidationDetails {
  errors?: Array<{ loc?: Array<string | number>; msg?: string }>
}

function validateForm(form: SignupForm): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!form.email.trim()) errors.email = 'Email is required.'
  else if (!EMAIL_RE.test(form.email.trim())) errors.email = 'Enter a valid email address.'
  if (form.password.length < 8) errors.password = 'Password must be at least 8 characters.'
  if (!form.name.trim()) errors.name = 'Name is required.'
  if (!form.address.trim()) errors.address = 'Delivery address is required.'
  if (!CITIES.includes(form.city)) errors.city = 'Choose a city.'
  if (!DIET_OPTIONS.some((option) => option.value === form.diet)) errors.diet = 'Choose a diet.'
  const budget = Number(form.budget)
  if (form.budget.trim() === '' || Number.isNaN(budget) || budget < 0) {
    errors.budget = 'Enter a budget of 0 or more.'
  }
  return errors
}

function mapServerError(error: ApiError): { fieldErrors: Record<string, string>; banner: string | null } {
  if (error.code === 'EMAIL_TAKEN') {
    return { fieldErrors: { email: error.message }, banner: error.message }
  }
  if (error.code === 'VALIDATION_ERROR') {
    const details = error.details as unknown as ServerValidationDetails
    const fieldErrors: Record<string, string> = {}
    for (const item of details.errors ?? []) {
      const loc = item.loc ?? []
      const field = String(loc[loc.length - 1] ?? '')
      if (KNOWN_FIELDS.has(field)) fieldErrors[field] = item.msg ?? error.message
    }
    if (Object.keys(fieldErrors).length > 0) return { fieldErrors, banner: null }
  }
  return { fieldErrors: {}, banner: error.message }
}

export default function SignupPage() {
  const { signup, user, token, loading: authLoading } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [form, setForm] = useState<SignupForm>({
    email: '',
    password: '',
    name: '',
    phone: '',
    address: '',
    city: 'Bengaluru',
    diet: 'veg',
    allergens: [],
    budget: '500',
  })
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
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
    return <Navigate to="/chat" replace />
  }

  const update = <K extends keyof SignupForm>(field: K, value: SignupForm[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }))
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[field]
        return next
      })
    }
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const errors = validateForm(form)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    const payload: SignupRequest = {
      email: form.email.trim(),
      password: form.password,
      name: form.name.trim(),
      phone: form.phone.trim() || null,
      address: form.address.trim(),
      city: form.city,
      diet: form.diet,
      allergens: form.allergens,
      budget: Number(form.budget),
    }
    setSubmitting(true)
    setBanner(null)
    try {
      await signup(payload)
      navigate('/chat', { replace: true })
    } catch (error) {
      if (error instanceof ApiError) {
        const mapped = mapServerError(error)
        setFieldErrors((prev) => ({ ...prev, ...mapped.fieldErrors }))
        if (mapped.banner) setBanner(mapped.banner)
      } else {
        setBanner('Could not create your account. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="main-content auth-page">
      <div className="auth-shell auth-shell-signup">
        <AuthHero
          eyebrow="A little personal, a lot delicious"
          title="Set your taste. Genie handles the rest."
          subtitle="Three quick steps tailor every search, cart and order to your diet, allergies, city and everyday budget."
          tone="signup"
          points={[
            'Three-step onboarding: account, delivery, preferences',
            'Diet and allergen guardrails applied in code',
            'One-restaurant cart with clear previews before ordering',
          ]}
        />
        <div className="card auth-card auth-card-wide auth-card-signup">
        <span className="eyebrow">Create your profile</span>
        <h1>Create your Twiggy Genie profile</h1>
        <p className="muted">Three quick steps — account, delivery, and food preferences.</p>

        {banner && <ErrorBanner message={banner} />}

        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <fieldset className="form-section">
            <legend>1. Account</legend>
            <div className="field">
              <label htmlFor="signup-email">Email</label>
              <input
                id="signup-email"
                type="email"
                autoComplete="email"
                value={form.email}
                onChange={(event) => update('email', event.target.value)}
                aria-invalid={Boolean(fieldErrors.email)}
              />
              {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="signup-password">Password</label>
                <input
                  id="signup-password"
                  type="password"
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(event) => update('password', event.target.value)}
                  aria-invalid={Boolean(fieldErrors.password)}
                />
                {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
              </div>
              <div className="field">
                <label htmlFor="signup-name">Name</label>
                <input
                  id="signup-name"
                  type="text"
                  autoComplete="name"
                  value={form.name}
                  onChange={(event) => update('name', event.target.value)}
                  aria-invalid={Boolean(fieldErrors.name)}
                />
                {fieldErrors.name && <span className="field-error">{fieldErrors.name}</span>}
              </div>
            </div>
            <div className="field">
              <label htmlFor="signup-phone">Phone (optional)</label>
              <input
                id="signup-phone"
                type="tel"
                autoComplete="tel"
                value={form.phone}
                onChange={(event) => update('phone', event.target.value)}
                aria-invalid={Boolean(fieldErrors.phone)}
              />
              {fieldErrors.phone && <span className="field-error">{fieldErrors.phone}</span>}
            </div>
          </fieldset>

          <fieldset className="form-section">
            <legend>2. Delivery</legend>
            <div className="field">
              <label htmlFor="signup-address">Delivery address</label>
              <input
                id="signup-address"
                type="text"
                autoComplete="street-address"
                value={form.address}
                onChange={(event) => update('address', event.target.value)}
                aria-invalid={Boolean(fieldErrors.address)}
              />
              {fieldErrors.address && <span className="field-error">{fieldErrors.address}</span>}
            </div>
            <div className="field">
              <label htmlFor="signup-city">City</label>
              <CitySelect id="signup-city" value={form.city} onChange={(city) => update('city', city)} />
              {fieldErrors.city && <span className="field-error">{fieldErrors.city}</span>}
            </div>
          </fieldset>

          <fieldset className="form-section">
            <legend>3. Preferences</legend>
            <div className="field">
              <span className="field-label">Diet</span>
              <DietPicker name="signup-diet" value={form.diet} onChange={(diet) => update('diet', diet)} />
              {fieldErrors.diet && <span className="field-error">{fieldErrors.diet}</span>}
            </div>
            <div className="field">
              <span className="field-label">Allergens</span>
              <AllergenPicker value={form.allergens} onChange={(allergens) => update('allergens', allergens)} />
              {fieldErrors.allergens && <span className="field-error">{fieldErrors.allergens}</span>}
            </div>
            <div className="field">
              <label htmlFor="signup-budget">Default budget (₹)</label>
              <input
                id="signup-budget"
                type="number"
                min={0}
                step={1}
                value={form.budget}
                onChange={(event) => update('budget', event.target.value)}
                aria-invalid={Boolean(fieldErrors.budget)}
              />
              {fieldErrors.budget && <span className="field-error">{fieldErrors.budget}</span>}
            </div>
          </fieldset>

          <button type="submit" disabled={submitting}>
            {submitting ? 'Creating account…' : 'Create account'}
          </button>
        </form>

        <p className="auth-switch">
          Already have an account? <Link to="/login" state={location.state}>Log in</Link>
        </p>
        </div>
      </div>
    </main>
  )
}
