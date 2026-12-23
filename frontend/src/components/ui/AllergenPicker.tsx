import { useState } from 'react'

export const ALLERGEN_OPTIONS = [
  'dairy',
  'egg',
  'gluten',
  'peanut',
  'shellfish',
  'soy',
  'tree_nut',
] as const

const ALLERGEN_LABELS: Record<string, string> = {
  dairy: 'Dairy',
  egg: 'Egg',
  gluten: 'Gluten',
  peanut: 'Peanut',
  shellfish: 'Shellfish',
  soy: 'Soy',
  tree_nut: 'Tree nut',
}

const KNOWN_ALLERGENS = new Set<string>(ALLERGEN_OPTIONS)

interface AllergenPickerProps {
  id?: string
  value: string[]
  onChange: (allergens: string[]) => void
  disabled?: boolean
}

export default function AllergenPicker({
  id = 'allergens',
  value,
  onChange,
  disabled = false,
}: AllergenPickerProps) {
  const [custom, setCustom] = useState('')

  const toggle = (allergen: string) => {
    if (value.includes(allergen)) {
      onChange(value.filter((item) => item !== allergen))
    } else {
      onChange([...value, allergen])
    }
  }

  const addCustom = () => {
    const normalized = custom.trim().toLowerCase()
    if (!normalized) return
    if (!value.includes(normalized)) onChange([...value, normalized])
    setCustom('')
  }

  const customSelected = value.filter((item) => !KNOWN_ALLERGENS.has(item))

  return (
    <div className="allergen-picker" id={id}>
      <div className="chip-row">
        {ALLERGEN_OPTIONS.map((allergen) => {
          const selected = value.includes(allergen)
          return (
            <button
              key={allergen}
              type="button"
              className={`chip${selected ? ' selected' : ''}`}
              aria-pressed={selected}
              onClick={() => toggle(allergen)}
              disabled={disabled}
            >
              {ALLERGEN_LABELS[allergen] ?? allergen}
            </button>
          )
        })}
        {customSelected.map((allergen) => (
          <button
            key={allergen}
            type="button"
            className="chip selected"
            aria-pressed="true"
            onClick={() => toggle(allergen)}
            disabled={disabled}
          >
            {allergen} ×
          </button>
        ))}
      </div>
      <div className="custom-allergen">
        <input
          type="text"
          value={custom}
          placeholder="Add custom allergen"
          onChange={(event) => setCustom(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              addCustom()
            }
          }}
          disabled={disabled}
          aria-label="Add custom allergen"
        />
        <button
          type="button"
          className="button-secondary"
          onClick={addCustom}
          disabled={disabled || !custom.trim()}
        >
          Add
        </button>
      </div>
    </div>
  )
}
