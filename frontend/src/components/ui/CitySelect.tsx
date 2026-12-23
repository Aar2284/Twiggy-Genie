export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] as const
export type City = (typeof CITIES)[number]

interface CitySelectProps {
  id?: string
  value: string
  onChange: (city: City) => void
  disabled?: boolean
}

export default function CitySelect({ id = 'city', value, onChange, disabled = false }: CitySelectProps) {
  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value as City)}
      disabled={disabled}
    >
      {CITIES.map((city) => (
        <option key={city} value={city}>
          {city}
        </option>
      ))}
    </select>
  )
}
