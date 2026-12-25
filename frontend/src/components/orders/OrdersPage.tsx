import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../api'
import { ApiError } from '../../api/http'
import type { Order } from '../../types/contract'
import ErrorBanner from '../ui/ErrorBanner'
import Skeleton from '../ui/Skeleton'
import OrderCard from '../chat/OrderCard'

function rupees(value: number): string {
  return `₹${value.toLocaleString('en-IN')}`
}

function formatPlacedAt(value: string): string {
  return new Date(value).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function isTerminal(order: Order): boolean {
  return order.status === 'DELIVERED' || order.status === 'CANCELLED'
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const onAbort = () => {
      window.clearTimeout(timer)
      resolve()
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const streamControllerRef = useRef<AbortController | null>(null)

  const loadOrders = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await api.listOrders({ limit: 50 })
      setOrders(response.orders)
      setSelectedId((current) => {
        if (current && response.orders.some((order) => order.id === current)) return current
        return response.orders[0]?.id ?? null
      })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load your orders.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadOrders()
  }, [loadOrders])

  const selectedOrder = orders.find((order) => order.id === selectedId) ?? null
  const selectedIsTerminal = selectedOrder ? isTerminal(selectedOrder) : true

  useEffect(() => {
    streamControllerRef.current?.abort()
    if (!selectedId || selectedIsTerminal) {
      streamControllerRef.current = null
      return
    }
    const controller = new AbortController()
    streamControllerRef.current = controller
    let cancelled = false

    const updateOrder = (updated: Order) => {
      if (cancelled) return
      setOrders((prev) =>
        prev.some((order) => order.id === updated.id)
          ? prev.map((order) => (order.id === updated.id ? updated : order))
          : [updated, ...prev],
      )
    }

    void (async () => {
      let attempt = 0
      while (!cancelled && !controller.signal.aborted) {
        try {
          let terminal = false
          await api.streamOrderEvents(
            selectedId,
            (event) => {
              if (event.event === 'order_status') {
                updateOrder(event.data.order)
                if (event.data.is_terminal) terminal = true
              } else if (event.event === 'done') {
                terminal = true
              }
            },
            controller.signal,
          )
          if (terminal) return
          throw new Error('Order stream ended early')
        } catch (err) {
          if (cancelled || controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
            return
          }
          attempt += 1
          try {
            const snapshot = await api.getOrder(selectedId)
            updateOrder(snapshot)
            if (isTerminal(snapshot)) return
          } catch (refreshError) {
            if (
              cancelled ||
              controller.signal.aborted ||
              (refreshError instanceof Error && refreshError.name === 'AbortError')
            ) {
              return
            }
          }
          await sleepWithAbort(Math.min(15000, 1000 * 2 ** Math.min(attempt - 1, 4)), controller.signal)
        }
      }
    })()

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [selectedId, selectedIsTerminal])

  useEffect(
    () => () => {
      streamControllerRef.current?.abort()
    },
    [],
  )

  const handleCancel = async (orderId: string) => {
    setCancellingId(orderId)
    setError(null)
    try {
      const cancelled = await api.cancelOrder(orderId)
      setOrders((prev) => prev.map((order) => (order.id === orderId ? cancelled : order)))
    } catch (err) {
      setError(err instanceof ApiError ? `${err.code}: ${err.message}` : 'Could not cancel the order.')
    } finally {
      setCancellingId(null)
    }
  }

  if (loading) {
    return (
      <section className="page">
        <div className="page-heading">
          <div>
            <h1>Orders</h1>
            <p className="muted">Your order history and live status updates.</p>
          </div>
        </div>
        <div className="card">
          <Skeleton lines={5} label="Loading orders…" />
        </div>
      </section>
    )
  }

  return (
    <section className="page">
      <div className="page-heading">
        <div>
          <h1>Orders</h1>
          <p className="muted">Your order history and live status updates.</p>
        </div>
        <button type="button" className="button-secondary" onClick={() => void loadOrders()}>
          Refresh
        </button>
      </div>

      {error && (
        <div className="chat-error-row">
          <ErrorBanner message={error} />
          <button type="button" className="button-secondary" onClick={() => void loadOrders()}>
            Retry
          </button>
        </div>
      )}

      {orders.length === 0 ? (
        <div className="card empty-orders">
          <h2>No orders yet</h2>
          <p className="muted">Ask Genie to order something and your orders will appear here.</p>
          <Link to="/chat" className="button-secondary link-button">
            Go to chat
          </Link>
        </div>
      ) : (
        <div className="orders-layout">
          <div className="card order-list" role="list" aria-label="Order history">
            {orders.map((order) => (
              <button
                key={order.id}
                type="button"
                role="listitem"
                className={`order-list-item${order.id === selectedId ? ' selected' : ''}`}
                onClick={() => setSelectedId(order.id)}
              >
                <div className="order-list-main">
                  <strong>{order.restaurant.name}</strong>
                  <span className="muted">
                    {order.restaurant.city} · {formatPlacedAt(order.placed_at)}
                  </span>
                </div>
                <div className="order-list-meta">
                  <span className={`order-status status-${order.status.toLowerCase()}`}>
                    {order.status.replace(/_/g, ' ')}
                  </span>
                  <strong>{rupees(order.total)}</strong>
                </div>
              </button>
            ))}
          </div>

          <div className="order-detail">
            {selectedOrder ? (
              <>
                <OrderCard
                  order={selectedOrder}
                  cancelling={cancellingId === selectedOrder.id}
                  onCancel={(orderId) => void handleCancel(orderId)}
                />
                {!isTerminal(selectedOrder) && (
                  <p className="muted order-live-note">Live status updates are streaming for this order.</p>
                )}
              </>
            ) : (
              <div className="card">
                <p className="muted">Select an order to see its details.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
