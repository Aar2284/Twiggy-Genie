import { useState, type FormEvent } from 'react'
import { ApiError } from '../../api/http'
import { useAuth } from '../../state/AuthContext'
import { useCart } from '../../state/CartContext'
import type { Diet, ProfilePatch, User } from '../../types/contract'
import AllergenPicker from '../ui/AllergenPicker'
import CitySelect, { CITIES, type City } from '../ui/CitySelect'
import DietPicker, { DIET_OPTIONS } from '../ui/DietPicker'
import ErrorBanner from '../ui/ErrorBanner'

interface ProfileForm {
  name: string
  phone: string
  address: string
  city: City
  diet: Diet
  allergens: string[]
  budget: string
}

function formFromUser(user: User): ProfileForm {
  return {
    name: user.name,
    phone: user.phone ?? '',
    address: user.address,
    city: (CITIES.includes(user.city as City) ? user.city : 'Bengaluru') as City,
    diet: user.diet,
    allergens: [...user.allergens],
    budget: String(user.budget),
  }
}

function validateProfile(form: ProfileForm): Record<string, string> {
  const errors: Record<string, string> = {}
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

export default function ProfilePage() {
  const { user, updateProfile, logout } = useAuth()
  const { refresh: refreshCart } = useCart()
  const [form, setForm] = useState<ProfileForm>(() =>
    user
      ? formFromUser(user)
      : { name: '', phone: '', address: '', city: 'Bengaluru', diet: 'veg', allergens: [], budget: '500' },
  )
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [banner, setBanner] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  if (!user) return null

  const update = <K extends keyof ProfileForm>(field: K, value: ProfileForm[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }))
    setSuccess(null)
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
    const errors = validateProfile(form)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    const patch: ProfilePatch = {
      name: form.name.trim(),
      phone: form.phone.trim() || null,
      address: form.address.trim(),
      city: form.city,
      diet: form.diet,
      allergens: form.allergens,
      budget: Number(form.budget),
    }
    setSaving(true)
    setBanner(null)
    setSuccess(null)
    try {
      const updated = await updateProfile(patch)
      setForm(formFromUser(updated))
      await refreshCart()
      setSuccess('Profile saved. Your cart has been refreshed.')
    } catch (error) {
      if (error instanceof ApiError) setBanner(error.message)
      else setBanner('Could not save your profile. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="main-content">
      <div className="card auth-card auth-card-wide">
        <div className="page-heading">
          <div>
            <h1>Your profile</h1>
            <p className="muted">{user.email}</p>
          </div>
          <button type="button" className="button-secondary" onClick={logout}>
            Log out
          </button>
        </div>

        {banner && <ErrorBanner message={banner} />}
        {success && (
          <div className="success-banner" role="status">
            {success}
          </div>
        )}

        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <div className="field-row">
            <div className="field">
              <label htmlFor="profile-name">Name</label>
              <input
                id="profile-name"
                type="text"
                value={form.name}
                onChange={(event) => update('name', event.target.value)}
                aria-invalid={Boolean(fieldErrors.name)}
              />
              {fieldErrors.name && <span className="field-error">{fieldErrors.name}</span>}
            </div>
            <div className="field">
              <label htmlFor="profile-phone">Phone (optional)</label>
              <input
                id="profile-phone"
                type="tel"
                value={form.phone}
                onChange={(event) => update('phone', event.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="profile-address">Delivery address</label>
            <input
              id="profile-address"
              type="text"
              value={form.address}
              onChange={(event) => update('address', event.target.value)}
              aria-invalid={Boolean(fieldErrors.address)}
            />
            {fieldErrors.address && <span className="field-error">{fieldErrors.address}</span>}
          </div>

          <div className="field">
            <label htmlFor="profile-city">City</label>
            <CitySelect id="profile-city" value={form.city} onChange={(city) => update('city', city)} />
            {fieldErrors.city && <span className="field-error">{fieldErrors.city}</span>}
          </div>

          <div className="field">
            <span className="field-label">Diet</span>
            <DietPicker name="profile-diet" value={form.diet} onChange={(diet) => update('diet', diet)} />
            {fieldErrors.diet && <span className="field-error">{fieldErrors.diet}</span>}
          </div>

          <div className="field">
            <span className="field-label">Allergens</span>
            <AllergenPicker value={form.allergens} onChange={(allergens) => update('allergens', allergens)} />
            <p className="field-hint">Changing diet or allergens removes incompatible items from your cart.</p>
          </div>

          <div className="field">
            <label htmlFor="profile-budget">Default budget (₹)</label>
            <input
              id="profile-budget"
              type="number"
              min={0}
              step={1}
              value={form.budget}
              onChange={(event) => update('budget', event.target.value)}
              aria-invalid={Boolean(fieldErrors.budget)}
            />
            {fieldErrors.budget && <span className="field-error">{fieldErrors.budget}</span>}
          </div>

          <button type="submit" disabled={saving}>
            {saving && <span className="btn-spinner" aria-hidden="true" />}
            {saving ? 'Saving?' : 'Save profile'}
          </button>
        </form>
      </div>
    </main>
  )
}
