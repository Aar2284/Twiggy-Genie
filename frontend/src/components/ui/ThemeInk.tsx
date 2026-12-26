import { useEffect, useState, type CSSProperties } from 'react'
import type { Theme } from '../../state/ThemeContext'

function PizzaIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none">
      <path d="M12 3 21 20H3L12 3Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="11" cy="10" r="1.2" fill="currentColor" />
      <circle cx="15" cy="15" r="1.2" fill="currentColor" />
      <circle cx="8.5" cy="15.5" r="1.2" fill="currentColor" />
    </svg>
  )
}

function DumplingIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none">
      <path d="M3.5 14.5c3-5 14-5 17 0-3.2 3.4-13.8 3.4-17 0Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M8 10.5c.5 1.2.5 2.2 0 3.3M12 9.5c.5 1.5.5 2.8 0 4.2M16 10.5c-.5 1.2-.5 2.2 0 3.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

function LeafIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
      <path d="M19 4C11 4 5 8.5 5 15c0 2 1.4 4 3.8 4C15 19 19 12.5 19 4Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M7 18c2.5-4.5 6-7.5 11-10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

function BowlIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none">
      <path d="M4 11h16c0 4.4-3.6 8-8 8s-8-3.6-8-8Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M2 19h20" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M8 7.5c1-1.5 1-2.5 0-4M12 7.5c1-1.5 1-2.5 0-4M16 7.5c1-1.5 1-2.5 0-4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity=".7" />
    </svg>
  )
}

function BurgerIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none">
      <path d="M4 9c0-3 3.6-5 8-5s8 2 8 5H4Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M4 12h16M4 15h16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M4.5 18c2 1.8 4.7 2.5 7.5 2.5s5.5-1.4 7.5-3.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function ChiliIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
      <path d="M13.5 5c-3 2.4-4.5 5.2-4.5 8.5A5.8 5.8 0 0 0 15 19.5c3.2 0 5.8-2.3 5.5-5.5-1.7 1-3.3.8-4.3-.8-1-1.6-.4-4.2-2.7-8.2Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M13.5 5c.4-1.8 1.7-2.8 3.6-2.9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

interface ThemeInkProps {
  to: Theme
  origin: { x: number; y: number }
  releasing?: boolean
  onCovered: () => void
}

export default function ThemeInk({ to, origin, releasing = false, onCovered }: ThemeInkProps) {
  const [spread, setSpread] = useState(false)

  useEffect(() => {
    let secondFrame = 0
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => setSpread(true))
    })
    return () => {
      cancelAnimationFrame(firstFrame)
      cancelAnimationFrame(secondFrame)
    }
  }, [])

  const style = {
    '--ink-x': `${origin.x}px`,
    '--ink-y': `${origin.y}px`,
  } as CSSProperties

  return (
    <div
      className={`theme-ink-stage theme-ink-stage-${to}${spread ? ' spread' : ''}${releasing ? ' release' : ''}`}
      style={style}
      aria-hidden="true"
    >
      <span className="ink-ripple ink-ripple-glow" />
      <span className="ink-ripple ink-ripple-ring" />
      <span className="ink-ripple ink-ripple-ring ink-ripple-ring-2" />
      <div
        className={`theme-ink theme-ink-${to}`}
        onTransitionEnd={(event) => {
          if (event.target === event.currentTarget && event.propertyName === 'clip-path') {
            onCovered()
          }
        }}
      >
        <div className="ink-food-layer">
          <span className="ink-food ink-food-1"><PizzaIcon /></span>
          <span className="ink-food ink-food-2"><DumplingIcon /></span>
          <span className="ink-food ink-food-3"><LeafIcon /></span>
          <span className="ink-food ink-food-4"><BowlIcon /></span>
          <span className="ink-food ink-food-5"><BurgerIcon /></span>
          <span className="ink-food ink-food-6"><ChiliIcon /></span>
          <span className="ink-food ink-food-7"><PizzaIcon /></span>
          <span className="ink-food ink-food-8"><LeafIcon /></span>
        </div>
      </div>
    </div>
  )
}
