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
        <h2>Your cart</h2>
        <Skeleton lines={3} label="Loading cart…" />
      </section>
    )
  }

  if (!cart || cart.item_count === 0) {
    return (
      <section className="card cart-panel" aria-label="Cart">
        <h2>Your cart</h2>
        <p className="muted">Ask Genie to find something.</p>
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
        <h2>Your cart</h2>
        <button
          type="button"
          className="link-button"
          onClick={() => void handleClear()}
          disabled={clearing || Boolean(busyItemId)}
        >
          {clearing ? 'Clearing…' : 'Clear cart'}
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
