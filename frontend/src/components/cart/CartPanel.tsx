import { useCart } from '../../state/CartContext'

function rupees(value: number): string {
  return `₹${value.toLocaleString('en-IN')}`
}

export default function CartPanel() {
  const { cart, loading, error } = useCart()

  if (loading && !cart) {
    return (
      <section className="card cart-panel" aria-label="Cart">
        <h2>Your cart</h2>
        <p className="muted">Loading cart…</p>
      </section>
    )
  }

  if (!cart || cart.item_count === 0) {
    return (
      <section className="card cart-panel" aria-label="Cart">
        <h2>Your cart</h2>
        <p className="muted">Your cart is empty. Ask Genie to add something.</p>
      </section>
    )
  }

  return (
    <section className="card cart-panel" aria-label="Cart">
      <h2>Your cart</h2>
      {error && <p className="field-error">{error}</p>}
      {cart.restaurant && (
        <div className="cart-restaurant">
          <strong>{cart.restaurant.name}</strong>
          <span className="muted">{cart.restaurant.city}</span>
          {!cart.restaurant.accepting_orders && (
            <div className="cart-warning">This restaurant is closed and cannot accept orders.</div>
          )}
        </div>
      )}
      <ul className="cart-items">
        {cart.items.map((item) => (
          <li key={item.item_id} className="cart-item">
            <div>
              <span className="cart-qty">{item.quantity}×</span> {item.name}
              {!item.is_compatible && (
                <div className="cart-warning">Not compatible with your profile</div>
              )}
            </div>
            <span>{rupees(item.line_total)}</span>
          </li>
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
    </section>
  )
}
