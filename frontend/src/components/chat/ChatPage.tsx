import { useEffect, useRef, useState } from 'react'
import { useChat } from '../../state/ChatContext'
import CartPanel from '../cart/CartPanel'
import ErrorBanner from '../ui/ErrorBanner'
import Skeleton from '../ui/Skeleton'
import Spinner from '../ui/Spinner'
import Composer from './Composer'
import MessageList from './MessageList'

export default function ChatPage() {
  const { thread, streaming, loadingHistory, streamError, failedMessage, retryLastMessage, resetChat } = useChat()
  const [cartOpen, setCartOpen] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const element = scrollRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [thread, streaming])

  return (
    <section className="page">
      <div className="chat-layout">
        <div className="card chat-panel">
          <div className="chat-heading">
            <div className="chat-heading-title">
              <span className="eyebrow">Genie concierge</span>
              <h1>Genie</h1>
              <p className="muted">Visible tool calls, previews, and confirmation before every order.</p>
            </div>
            <div className="chat-heading-side">
              <span className="live-pill">
                <span className="live-dot" aria-hidden="true" />
                {streaming ? 'Thinking…' : 'Ready to help'}
              </span>
              <div className="chat-heading-actions">
                <button
                  type="button"
                  className="button-secondary mobile-cart-toggle"
                  onClick={() => setCartOpen((open) => !open)}
                  aria-expanded={cartOpen}
                  aria-controls="chat-cart"
                >
                  {cartOpen ? 'Hide cart' : 'Cart'}
                </button>
                <button type="button" className="button-secondary" onClick={resetChat} disabled={streaming}>
                  New chat
                </button>
              </div>
            </div>
          </div>

          <div className="thread-scroll" ref={scrollRef}>
            {loadingHistory ? (
              <Skeleton lines={4} label="Loading conversation…" />
            ) : (
              <MessageList />
            )}
            {streaming && (
              <div className="typing-indicator">
                <Spinner label="Genie is thinking…" />
              </div>
            )}
          </div>

          {streamError && (
            <div className="chat-error-row">
              <ErrorBanner message={streamError} />
              {failedMessage && (
                <button type="button" className="button-secondary" onClick={retryLastMessage}>
                  Retry
                </button>
              )}
            </div>
          )}

          <Composer />
        </div>
        {cartOpen && (
          <button
            type="button"
            className="cart-drawer-backdrop"
            aria-label="Close cart"
            onClick={() => setCartOpen(false)}
          />
        )}
        <aside id="chat-cart" className={`chat-sidebar${cartOpen ? ' open' : ''}`} aria-label="Cart drawer">
          <button type="button" className="button-secondary cart-drawer-close" onClick={() => setCartOpen(false)}>
            Close cart
          </button>
          <CartPanel />
        </aside>
      </div>
    </section>
  )
}
