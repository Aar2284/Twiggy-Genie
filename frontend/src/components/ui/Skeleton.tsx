interface SkeletonProps {
  lines?: number
  label?: string
  className?: string
}

export default function Skeleton({ lines = 3, label = 'Loading', className = '' }: SkeletonProps) {
  return (
    <div className={`skeleton-group ${className}`.trim()} role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }).map((_, index) => (
        <span key={index} className="skeleton-line" aria-hidden="true" />
      ))}
    </div>
  )
}
