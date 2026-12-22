import { createContext, useContext, type ReactNode } from 'react'
import type { User } from '../types/contract'

export interface AuthContextValue {
  user: User | null
  token: string | null
  loading: boolean
}

const AuthContext = createContext<AuthContextValue>({ user: null, token: null, loading: false })

export function AuthProvider({ children }: { children: ReactNode }) {
  return (
    <AuthContext.Provider value={{ user: null, token: null, loading: false }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext)
}
