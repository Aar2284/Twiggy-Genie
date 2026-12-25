import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import {
  UNAUTHORIZED_EVENT,
  clearStoredToken,
  getStoredToken,
  setStoredToken,
} from '../api/http'
import type { ProfilePatch, SignupRequest, User } from '../types/contract'

export interface AuthContextValue {
  user: User | null
  token: string | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  signup: (payload: SignupRequest) => Promise<void>
  logout: () => void
  refresh: () => Promise<User>
  updateProfile: (patch: ProfilePatch) => Promise<User>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const [user, setUser] = useState<User | null>(null)
  const [token, setToken] = useState<string | null>(() => getStoredToken())
  const [loading, setLoading] = useState<boolean>(() => Boolean(getStoredToken()))

  useEffect(() => {
    let cancelled = false
    const storedToken = getStoredToken()
    if (!storedToken) {
      setLoading(false)
      return
    }
    setLoading(true)
    api
      .me()
      .then((currentUser) => {
        if (cancelled) return
        setUser(currentUser)
        setToken(storedToken)
      })
      .catch(() => {
        if (cancelled) return
        clearStoredToken()
        setUser(null)
        setToken(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const handleUnauthorized = () => {
      clearStoredToken()
      setUser(null)
      setToken(null)
      navigate('/login', { replace: true })
    }
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized)
  }, [navigate])

  const login = useCallback(async (email: string, password: string) => {
    const response = await api.login(email, password)
    setStoredToken(response.token)
    setToken(response.token)
    setUser(response.user)
  }, [])

  const signup = useCallback(async (payload: SignupRequest) => {
    const response = await api.signup(payload)
    setStoredToken(response.token)
    setToken(response.token)
    setUser(response.user)
  }, [])

  const logout = useCallback(() => {
    clearStoredToken()
    setUser(null)
    setToken(null)
    navigate('/login', { replace: true })
  }, [navigate])

  const refresh = useCallback(async () => {
    const currentUser = await api.me()
    setUser(currentUser)
    return currentUser
  }, [])

  const updateProfile = useCallback(async (patch: ProfilePatch) => {
    const updated = await api.updateProfile(patch)
    setUser(updated)
    return updated
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ user, token, loading, login, signup, logout, refresh, updateProfile }),
    [user, token, loading, login, signup, logout, refresh, updateProfile],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
