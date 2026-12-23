import type { OrderState } from '../../types/contract'

export default function OrderStatusBubble({ message, status }: { message: string; status: OrderState }) {
  return (
    <div className={`order-status-bubble status-${status.toLowerCase()}`} role="status">
      <span className="order-status-dot" aria-hidden="true" />
      {message}
    </div>
  )
}
