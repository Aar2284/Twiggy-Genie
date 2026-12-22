import OrderTimeline from './OrderTimeline'

export default function OrdersPage() {
  return (
    <section className="page">
      <div className="card">
        <h1>Orders</h1>
        <p className="muted">Order history and live tracking will be implemented in Phase F3.</p>
        <OrderTimeline />
      </div>
    </section>
  )
}
