import type { Order } from '../../types/contract'
import OrderTimeline from '../orders/OrderTimeline'

function rupees(value: number): string {
  return `₹${value.toLocaleString('en-IN')}`
}

export default function OrderCard({ order }: { order: Order }) {
  return (
    <div className="card inline-card order-card">
      <div className="inline-card-header">
        <div>
          <div className="inline-card-label">Order placed</div>
          <h3>{order.restaurant.name}</h3>
          <span className="muted">
            {order.restaurant.city} · Order {order.id.slice(0, 8)}
          </span>
        </div>
        <span className={`order-status status-${order.status.toLowerCase()}`}>
          {order.status.replace(/_/g, ' ')}
        </span>
      </div>

      <ul className="preview-items">
        {order.items.map((item) => (
          <li key={item.dish_id} className="preview-item">
            <span>
              <span className="cart-qty">{item.quantity}×</span> {item.name}
            </span>
            <span>{rupees(item.line_total)}</span>
          </li>
        ))}
      </ul>

      <div className="cart-totals">
        <div className="cart-total">
          <span>Total</span>
          <span>{rupees(order.total)}</span>
        </div>
        <div>
          <span>ETA</span>
          <span>{order.eta_minutes} min</span>
        </div>
      </div>

      <p className="muted preview-address">Delivering to {order.delivery_address}</p>
      <OrderTimeline order={order} />
    </div>
  )
}
