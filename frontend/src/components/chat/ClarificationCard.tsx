interface ClarificationCardProps {
  question: string
  options: string[]
  onSelect: (text: string) => void
  disabled?: boolean
}

export default function ClarificationCard({
  question,
  options,
  onSelect,
  disabled = false,
}: ClarificationCardProps) {
  return (
    <div className="card inline-card clarification-card">
      <div className="inline-card-label">Genie needs one detail</div>
      <p className="inline-card-question">{question}</p>
      {options.length > 0 && (
        <div className="chip-row">
          {options.map((option) => (
            <button
              key={option}
              type="button"
              className="chip"
              onClick={() => onSelect(option)}
              disabled={disabled}
            >
              {option}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
