import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import ThemeInk from '../components/ui/ThemeInk'

export type Theme = 'light' | 'dark'

interface ThemeContextValue {
  theme: Theme
  toggleTheme: (origin?: { x: number; y: number }) => void
}

const STORAGE_KEY = 'twiggy_theme'
const INK_FALLBACK_MS = 1550
const RELEASE_MS = 220

interface InkState {
  key: number
  to: Theme
  origin: { x: number; y: number }
  releasing: boolean
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

function initialTheme(): Theme {
  if (typeof window === 'undefined') return 'light'
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // Storage can be unavailable in private modes.
  }
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark'
  }
  return 'light'
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [ink, setInk] = useState<InkState | null>(null)
  const inkActive = useRef(false)
  const pendingTo = useRef<Theme | null>(null)
  const fallbackTimeout = useRef<number | null>(null)
  const releaseTimeout = useRef<number | null>(null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      window.localStorage.setItem(STORAGE_KEY, theme)
    } catch {
      // Ignore storage failures.
    }
  }, [theme])

  useEffect(
    () => () => {
      if (fallbackTimeout.current) window.clearTimeout(fallbackTimeout.current)
      if (releaseTimeout.current) window.clearTimeout(releaseTimeout.current)
      inkActive.current = false
    },
    [],
  )

  const finishInk = useCallback(() => {
    const next = pendingTo.current
    if (!inkActive.current || !next) return
    pendingTo.current = null
    if (fallbackTimeout.current) {
      window.clearTimeout(fallbackTimeout.current)
      fallbackTimeout.current = null
    }

    // The circle now fully covers the viewport; swap the theme underneath it.
    setTheme(next)
    setInk((current) => (current ? { ...current, releasing: true } : current))

    releaseTimeout.current = window.setTimeout(() => {
      setInk(null)
      inkActive.current = false
      releaseTimeout.current = null
    }, RELEASE_MS)
  }, [])

  const toggleTheme = useCallback(
    (origin?: { x: number; y: number }) => {
      const next: Theme = theme === 'light' ? 'dark' : 'light'
      const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches

      if (prefersReducedMotion) {
        setTheme(next)
        return
      }
      if (inkActive.current) return

      const point =
        origin ??
        (typeof window !== 'undefined'
          ? { x: window.innerWidth - 44, y: 44 }
          : { x: 0, y: 0 })

      inkActive.current = true
      pendingTo.current = next
      setInk({ key: Date.now(), to: next, origin: point, releasing: false })
      fallbackTimeout.current = window.setTimeout(finishInk, INK_FALLBACK_MS)
    },
    [finishInk, theme],
  )

  const value = useMemo(() => ({ theme, toggleTheme }), [theme, toggleTheme])
  return (
    <ThemeContext.Provider value={value}>
      {children}
      {ink && (
        <ThemeInk
          key={ink.key}
          to={ink.to}
          origin={ink.origin}
          releasing={ink.releasing}
          onCovered={finishInk}
        />
      )}
    </ThemeContext.Provider>
  )
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used within ThemeProvider')
  return context
}
