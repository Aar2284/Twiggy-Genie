interface AuthHeroProps {
  eyebrow: string
  title: string
  subtitle: string
  points: string[]
  tone?: 'login' | 'signup'
}

export default function AuthHero({ eyebrow, title, subtitle, points, tone = 'login' }: AuthHeroProps) {
  return (
    <aside className={`auth-hero auth-hero-${tone}`}>
      <div className="auth-hero-glow" aria-hidden="true" />
      <div className="auth-hero-brand">
        <span className="auth-hero-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="22" height="22" fill="none">
            <path
              d="M16 3.5c.7 5.9 3.6 8.8 9.5 9.5-5.9.7-8.8 3.6-9.5 9.5-.7-5.9-3.6-8.8-9.5-9.5 5.9-.7 8.8-3.6 9.5-9.5Z"
              fill="currentColor"
            />
            <path
              d="M25.5 20.5c.3 2.3 1.4 3.4 3.7 3.7-2.3.3-3.4 1.4-3.7 3.7-.3-2.3-1.4-3.4-3.7-3.7 2.3-.3 3.4-1.4 3.7-3.7Z"
              fill="currentColor"
              opacity=".7"
            />
          </svg>
        </span>
        <span className="auth-hero-brandname">Twiggy Genie</span>
      </div>

      <div className="auth-hero-copy">
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>

      <ul className="auth-hero-points">
        {points.map((point) => (
          <li key={point}>
            <span className="auth-point-check" aria-hidden="true">
              <svg viewBox="0 0 16 16" width="12" height="12" fill="none">
                <path d="m3.5 8.2 2.8 2.8 6.2-6.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span>{point}</span>
          </li>
        ))}
      </ul>

      <div className="auth-hero-footer">
        <span className="auth-hero-dot" aria-hidden="true" />
        Thoughtful ordering, one conversation at a time.
      </div>
    </aside>
  )
}
