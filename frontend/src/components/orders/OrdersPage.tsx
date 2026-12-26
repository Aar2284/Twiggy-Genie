import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../api'
import { ApiError } from '../../api/http'
import { useToast } from '../../state/ToastContext'
import type { Order } from '../../types/contract'
import ErrorBanner from '../ui/ErrorBanner'
import Skeleton from '../ui/Skeleton'
import OrderCard from '../chat/OrderCard'

type OrderFilter = 'all' | 'active' | 'delivered' | 'cancelled'

const FILTERS: Array<{ value: OrderFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
]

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
  const { pushToast } = useToast()
  const [orders, setOrders] = useState<Order[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<OrderFilter>('all')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const streamControllerRef = useRef<AbortController | null>(null)
  const lastStatusRef = useRef<Record<string, Order['status']>>({})

  const loadOrders = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await api.listOrders({ limit: 50 })
      setOrders(response.orders)
      lastStatusRef.current = Object.fromEntries(
        response.orders.map((order) => [order.id, order.status]),
      )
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

  const normalizedQuery = query.trim().toLowerCase()
  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      const matchesFilter =
        statusFilter === 'all' ||
        (statusFilter === 'active' && !isTerminal(order)) ||
        (statusFilter === 'delivered' && order.status === 'DELIVERED') ||
        (statusFilter === 'cancelled' && order.status === 'CANCELLED')
      if (!matchesFilter) return false
      if (!normalizedQuery) return true
      return (
        order.id.toLowerCase().includes(normalizedQuery) ||
        order.restaurant.name.toLowerCase().includes(normalizedQuery) ||
        order.items.some((item) => item.name.toLowerCase().includes(normalizedQuery))
      )
    })
  }, [orders, statusFilter, normalizedQuery])

  const selectedOrder = filteredOrders.find((order) => order.id === selectedId) ?? null
  const selectedIsTerminal = selectedOrder ? isTerminal(selectedOrder) : true

  useEffect(() => {
    if (filteredOrders.length === 0) {
      if (selectedId !== null) setSelectedId(null)
      return
    }
    if (!selectedId || !filteredOrders.some((order) => order.id === selectedId)) {
      setSelectedId(filteredOrders[0].id)
    }
  }, [filteredOrders, selectedId])

  const summary = useMemo(
    () => ({
      orders: filteredOrders.length,
      items: filteredOrders.reduce((total, order) => total + order.item_count, 0),
      value: filteredOrders.reduce((total, order) => total + order.total, 0),
    }),
    [filteredOrders],
  )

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
      const previousStatus = lastStatusRef.current[updated.id]
      if (previousStatus && previousStatus !== updated.status) {
        pushToast(
          `${updated.restaurant.name} order is now ${updated.status.replace(/_/g, ' ')}`,
          updated.status === 'CANCELLED' ? 'info' : 'success',
        )
      }
      lastStatusRef.current[updated.id] = updated.status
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
  }, [selectedId, selectedIsTerminal, pushToast])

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
      lastStatusRef.current[orderId] = cancelled.status
      setOrders((prev) => prev.map((order) => (order.id === orderId ? cancelled : order)))
      pushToast(`${cancelled.restaurant.name} order cancelled`, 'info')
    } catch (err) {
      const message = err instanceof ApiError ? `${err.code}: ${err.message}` : 'Could not cancel the order.'
      setError(message)
      pushToast(message, 'error')
    } finally {
      setCancellingId(null)
    }
  }

  const clearFilters = () => {
    setStatusFilter('all')
    setQuery('')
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

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {selectedOrder
          ? `Order from ${selectedOrder.restaurant.name} is ${selectedOrder.status.replace(/_/g, ' ')}.`
          : ''}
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
        <>
          <div className="orders-toolbar card">
            <label className="orders-search">
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
                <circle cx="9" cy="9" r="5.2" stroke="currentColor" strokeWidth="1.6" />
                <path d="m13 13 3.4 3.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              <span className="sr-only">Search orders</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search restaurant, order id, or dish…"
                aria-label="Search orders"
              />
            </label>
            <div className="orders-filters" role="group" aria-label="Filter orders">
              {FILTERS.map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  className={`order-filter${statusFilter === filter.value ? ' selected' : ''}`}
                  aria-pressed={statusFilter === filter.value}
                  onClick={() => setStatusFilter(filter.value)}
                >
                  {filter.label}
                </button>
              ))}
            </div>
          </div>

          <div className="orders-summary" aria-label="Order summary">
            <div>
              <span className="summary-value">{summary.orders}</span>
              <span className="summary-label">orders shown</span>
            </div>
            <div>
              <span className="summary-value">{summary.items}</span>
              <span className="summary-label">items</span>
            </div>
            <div>
              <span className="summary-value">{rupees(summary.value)}</span>
              <span className="summary-label">total value</span>
            </div>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="card empty-orders">
              <h2>No matching orders</h2>
              <p className="muted">Try a different status filter or search term.</p>
              <button type="button" className="button-secondary" onClick={clearFilters}>
                Clear filters
              </button>
            </div>
          ) : (
            <div className="orders-layout">
              <div className="card order-list" role="list" aria-label="Order history">
                {filteredOrders.map((order) => (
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
        </>
      )}
    </section>
  )
}
