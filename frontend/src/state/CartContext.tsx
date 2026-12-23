import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../api'
import { ApiError, getStoredToken } from '../api/http'
import type { Cart } from '../types/contract'
import { useAuth } from './AuthContext'

export interface CartContextValue {
  cart: Cart | null
  loading: boolean
  error: string | null
  refresh: () => Promise<Cart | null>
  setCart: (cart: Cart | null) => void
}

const CartContext = createContext<CartContextValue | null>(null)

export function CartProvider({ children }: { children: ReactNode }) {
  const { token, user } = useAuth()
  const [cart, setCart] = useState<Cart | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async (): Promise<Cart | null> => {
    if (!getStoredToken()) {
      setCart(null)
      return null
    }
    setLoading(true)
    setError(null)
    try {
      const next = await api.getCart()
      setCart(next)
      return next
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load cart')
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (user && token) {
      void refresh()
    } else {
      setCart(null)
      setError(null)
    }
  }, [user, token, refresh])

  const value = useMemo<CartContextValue>(
    () => ({ cart, loading, error, refresh, setCart }),
    [cart, loading, error, refresh],
  )

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export function useCart(): CartContextValue {
  const value = useContext(CartContext)
  if (!value) throw new Error('useCart must be used inside CartProvider')
  return value
}
