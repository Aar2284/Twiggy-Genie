import { createContext, useContext, type ReactNode } from 'react'
import type { Cart } from '../types/contract'

export interface CartContextValue {
  cart: Cart | null
}

const CartContext = createContext<CartContextValue>({ cart: null })

export function CartProvider({ children }: { children: ReactNode }) {
  return <CartContext.Provider value={{ cart: null }}>{children}</CartContext.Provider>
}

export function useCart(): CartContextValue {
  return useContext(CartContext)
}
