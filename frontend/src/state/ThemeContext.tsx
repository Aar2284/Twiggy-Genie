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

function readSavedTheme(): Theme | null {
  if (typeof window === 'undefined') return null
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // Storage can be unavailable in private modes.
  }
  return null
}

function systemTheme(): Theme {
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'light'
}

function initialTheme(): Theme {
  return readSavedTheme() ?? systemTheme()
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [ink, setInk] = useState<InkState | null>(null)
  const inkActive = useRef(false)
  const pendingTo = useRef<Theme | null>(null)
  const fallbackTimeout = useRef<number | null>(null)
  const releaseTimeout = useRef<number | null>(null)
  const persistPreference = useRef(false)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    if (!persistPreference.current) return
    try {
      window.localStorage.setItem(STORAGE_KEY, theme)
    } catch {
      // Ignore storage failures.
    }
  }, [theme])

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const handleSystemTheme = (event: MediaQueryListEvent) => {
      if (readSavedTheme()) return
      persistPreference.current = false
      setTheme(event.matches ? 'dark' : 'light')
    }
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', handleSystemTheme)
      return () => query.removeEventListener('change', handleSystemTheme)
    }
    if (typeof query.addListener === 'function') {
      query.addListener(handleSystemTheme)
      return () => query.removeListener(handleSystemTheme)
    }
    return undefined
  }, [])

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return
      if (event.newValue === 'light' || event.newValue === 'dark') {
        persistPreference.current = false
        setTheme(event.newValue)
      } else if (event.newValue === null) {
        persistPreference.current = false
        setTheme(systemTheme())
      }
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [])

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
        persistPreference.current = true
        setTheme(next)
        return
      }
      if (inkActive.current) return
      persistPreference.current = true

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
