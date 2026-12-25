import type { Order, OrderState } from '../../types/contract'

const STAGES: OrderState[] = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']

function stageLabel(stage: OrderState): string {
  return stage === 'OUT_FOR_DELIVERY' ? 'Out for delivery' : stage.charAt(0) + stage.slice(1).toLowerCase()
}

export default function OrderTimeline({ order }: { order: Order }) {
  if (order.status === 'CANCELLED') {
    return <div className="order-cancelled">Order cancelled</div>
  }
  const currentIndex = STAGES.indexOf(order.status)
  return (
    <ol className="order-timeline" aria-label="Order progress">
      {STAGES.map((stage, index) => {
        const reached = index <= currentIndex
        const current = index === currentIndex
        const at = order.timeline.find((item) => item.status === stage)?.at
        return (
          <li
            key={stage}
            className={`timeline-stage${reached ? ' reached' : ''}${current ? ' current' : ''}`}
          >
            <span className="timeline-dot" aria-hidden="true" />
            <span className="timeline-label">{stageLabel(stage)}</span>
            {at && reached && (
              <span className="timeline-time">
                {new Date(at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}
