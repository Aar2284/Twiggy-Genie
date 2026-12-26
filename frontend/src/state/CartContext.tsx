import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../api'
import { ApiError, getStoredToken } from '../api/http'
import type { Cart } from '../types/contract'
import { useAuth } from './AuthContext'
import { useToast } from './ToastContext'

export interface CartContextValue {
  cart: Cart | null
  loading: boolean
  error: string | null
  busyItemId: string | null
  clearing: boolean
  refresh: () => Promise<Cart | null>
  setCart: (cart: Cart | null) => void
  clearError: () => void
  updateQuantity: (itemId: string, quantity: number) => Promise<boolean>
  removeItem: (itemId: string) => Promise<boolean>
  clearCart: () => Promise<boolean>
}

const CartContext = createContext<CartContextValue | null>(null)

function cartErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.code && error.code !== 'VALIDATION_ERROR') {
      return `${error.code}: ${error.message}`
    }
    return error.message
  }
  return fallback
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { token, user } = useAuth()
  const { pushToast } = useToast()
  const [cart, setCart] = useState<Cart | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busyItemId, setBusyItemId] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)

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
      setError(cartErrorMessage(err, 'Unable to load cart'))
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

  const clearError = useCallback(() => setError(null), [])

  const updateQuantity = useCallback(async (itemId: string, quantity: number): Promise<boolean> => {
    setBusyItemId(itemId)
    setError(null)
    try {
      const next = await api.updateCartItem(itemId, quantity)
      setCart(next)
      pushToast(
        next.item_count > 0
          ? `Cart updated · ${next.item_count} item${next.item_count === 1 ? '' : 's'}`
          : 'Cart updated',
        'success',
      )
      return true
    } catch (err) {
      const message = cartErrorMessage(err, 'Could not update cart item.')
      setError(message)
      pushToast(message, 'error')
      return false
    } finally {
      setBusyItemId(null)
    }
  }, [pushToast])

  const removeItem = useCallback(async (itemId: string): Promise<boolean> => {
    setBusyItemId(itemId)
    setError(null)
    try {
      const next = await api.removeCartItem(itemId)
      setCart(next)
      pushToast('Item removed from cart', 'info')
      return true
    } catch (err) {
      const message = cartErrorMessage(err, 'Could not remove cart item.')
      setError(message)
      pushToast(message, 'error')
      return false
    } finally {
      setBusyItemId(null)
    }
  }, [pushToast])

  const clearCart = useCallback(async (): Promise<boolean> => {
    setClearing(true)
    setError(null)
    try {
      const next = await api.clearCart()
      setCart(next)
      pushToast('Cart cleared', 'info')
      return true
    } catch (err) {
      const message = cartErrorMessage(err, 'Could not clear cart.')
      setError(message)
      pushToast(message, 'error')
      return false
    } finally {
      setClearing(false)
    }
  }, [pushToast])

  const value = useMemo<CartContextValue>(
    () => ({
      cart,
      loading,
      error,
      busyItemId,
      clearing,
      refresh,
      setCart,
      clearError,
      updateQuantity,
      removeItem,
      clearCart,
    }),
    [cart, loading, error, busyItemId, clearing, refresh, clearError, updateQuantity, removeItem, clearCart],
  )

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export function useCart(): CartContextValue {
  const value = useContext(CartContext)
  if (!value) throw new Error('useCart must be used inside CartProvider')
  return value
}
