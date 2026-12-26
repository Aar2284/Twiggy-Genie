import { useCart } from '../../state/CartContext'
import { useChat } from '../../state/ChatContext'
import ErrorBanner from '../ui/ErrorBanner'
import Skeleton from '../ui/Skeleton'
import CartItemRow from './CartItemRow'

function rupees(value: number): string {
  return `₹${value.toLocaleString('en-IN')}`
}

export default function CartPanel() {
  const {
    cart,
    loading,
    error,
    busyItemId,
    clearing,
    updateQuantity,
    removeItem,
    clearCart,
    clearError,
  } = useCart()
  const { invalidatePreview, sendMessage, streaming } = useChat()

  if (loading && !cart) {
    return (
      <section className="card cart-panel" aria-label="Cart">
        <div className="cart-panel-heading">
          <div className="cart-title-row">
            <span className="cart-panel-icon" aria-hidden="true">
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none">
                <path d="M3 4h2l1.6 8.2a1.5 1.5 0 0 0 1.5 1.2h6.2a1.5 1.5 0 0 0 1.5-1.2L17 6.5H5.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="8" cy="16.2" r="1" fill="currentColor" />
                <circle cx="14" cy="16.2" r="1" fill="currentColor" />
              </svg>
            </span>
            <h2>Your cart</h2>
          </div>
        </div>
        <Skeleton lines={3} label="Loading cart…" />
      </section>
    )
  }

  if (!cart || cart.item_count === 0) {
    return (
      <section className="card cart-panel cart-panel-empty" aria-label="Cart">
        <div className="cart-panel-heading">
          <div className="cart-title-row">
            <span className="cart-panel-icon" aria-hidden="true">
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none">
                <path d="M3 4h2l1.6 8.2a1.5 1.5 0 0 0 1.5 1.2h6.2a1.5 1.5 0 0 0 1.5-1.2L17 6.5H5.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="8" cy="16.2" r="1" fill="currentColor" />
                <circle cx="14" cy="16.2" r="1" fill="currentColor" />
              </svg>
            </span>
            <h2>Your cart</h2>
          </div>
        </div>
        <div className="cart-empty-art" aria-hidden="true">
          <svg viewBox="0 0 64 48" width="64" height="48" fill="none">
            <ellipse cx="32" cy="42" rx="22" ry="4" fill="currentColor" opacity=".08" />
            <path d="M12 18h40l-4 19a4 4 0 0 1-4 3H20a4 4 0 0 1-4-3l-4-19Z" fill="currentColor" opacity=".12" />
            <path d="M22 18c0-6 4-10 10-10s10 4 10 10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity=".45" />
          </svg>
        </div>
        <p className="muted">Ask Genie to find something delicious and it will appear here.</p>
        {error && <ErrorBanner message={error} />}
      </section>
    )
  }

  const handleQuantity = async (itemId: string, quantity: number) => {
    const ok = await updateQuantity(itemId, quantity)
    if (ok) invalidatePreview()
  }

  const handleRemove = async (itemId: string) => {
    const ok = await removeItem(itemId)
    if (ok) invalidatePreview()
  }

  const handleClear = async () => {
    const ok = await clearCart()
    if (ok) invalidatePreview()
  }

  const handlePreviewWithGenie = () => {
    void sendMessage('preview my order')
  }

  return (
    <section className="card cart-panel" aria-label="Cart">
      <div className="cart-panel-heading">
        <div className="cart-title-row">
          <span className="cart-panel-icon" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="16" height="16" fill="none">
              <path d="M3 4h2l1.6 8.2a1.5 1.5 0 0 0 1.5 1.2h6.2a1.5 1.5 0 0 0 1.5-1.2L17 6.5H5.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="8" cy="16.2" r="1" fill="currentColor" />
              <circle cx="14" cy="16.2" r="1" fill="currentColor" />
            </svg>
          </span>
          <h2>Your cart</h2>
          <span className="cart-count">{cart.item_count}</span>
        </div>
        <button
          type="button"
          className="link-button"
          onClick={() => void handleClear()}
          disabled={clearing || Boolean(busyItemId)}
        >
          {clearing && <span className="btn-spinner" aria-hidden="true" />}
          {clearing ? 'Clearing?' : 'Clear cart'}
        </button>
      </div>

      {error && (
        <div className="cart-error-row">
          <ErrorBanner message={error} />
          <button type="button" className="link-button" onClick={clearError}>
            Dismiss
          </button>
        </div>
      )}

      {cart.restaurant && (
        <div className="cart-restaurant">
          <strong>{cart.restaurant.name}</strong>
          <span className="muted">
            {cart.restaurant.cuisine} · {cart.restaurant.city}
          </span>
          {!cart.restaurant.accepting_orders && (
            <div className="cart-warning">This restaurant is closed and cannot accept orders.</div>
          )}
        </div>
      )}

      <ul className="cart-items">
        {cart.items.map((item) => (
          <CartItemRow
            key={item.item_id}
            item={item}
            busy={busyItemId === item.item_id}
            disabled={clearing}
            onDecrease={() => void handleQuantity(item.item_id, Math.max(1, item.quantity - 1))}
            onIncrease={() => void handleQuantity(item.item_id, Math.min(20, item.quantity + 1))}
            onRemove={() => void handleRemove(item.item_id)}
          />
        ))}
      </ul>

      {cart.warnings.length > 0 && (
        <ul className="cart-warnings">
          {cart.warnings.map((warning) => (
            <li key={warning.code}>{warning.message}</li>
          ))}
        </ul>
      )}

      <div className="cart-totals">
        <div>
          <span>Subtotal</span>
          <span>{rupees(cart.subtotal)}</span>
        </div>
        <div>
          <span>Delivery</span>
          <span>{rupees(cart.delivery_fee)}</span>
        </div>
        <div className="cart-total">
          <span>Total</span>
          <span>{rupees(cart.total)}</span>
        </div>
        {cart.eta_minutes !== null && (
          <div>
            <span>ETA</span>
            <span>{cart.eta_minutes} min</span>
          </div>
        )}
      </div>

      <button
        type="button"
        className="button-secondary cart-preview-button"
        onClick={handlePreviewWithGenie}
        disabled={streaming || clearing || Boolean(busyItemId)}
      >
        Preview order with Genie
      </button>
    </section>
  )
}
