import type { Diet } from '../../types/contract'

export const DIET_OPTIONS: { value: Diet; label: string }[] = [
  { value: 'veg', label: 'Veg' },
  { value: 'jain', label: 'Jain' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'nonveg', label: 'Non-veg' },
]

interface DietPickerProps {
  name?: string
  value: Diet
  onChange: (diet: Diet) => void
  disabled?: boolean
}

export default function DietPicker({ name = 'diet', value, onChange, disabled = false }: DietPickerProps) {
  return (
    <div className="radio-group" role="radiogroup" aria-label="Diet">
      {DIET_OPTIONS.map((option) => (
        <label key={option.value} className={`radio-chip${value === option.value ? ' selected' : ''}`}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            disabled={disabled}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  )
}
