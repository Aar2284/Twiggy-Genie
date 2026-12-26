import { useCallback, useEffect, useRef, useState } from 'react'
import { useChat } from '../../state/ChatContext'
import CartPanel from '../cart/CartPanel'
import ErrorBanner from '../ui/ErrorBanner'
import Skeleton from '../ui/Skeleton'
import Spinner from '../ui/Spinner'
import Composer from './Composer'
import MessageList from './MessageList'
import SessionSidebar from './SessionSidebar'

export default function ChatPage() {
  const {
    thread,
    sessionId,
    sessions,
    streaming,
    loadingHistory,
    streamError,
    failedMessage,
    retryLastMessage,
    resetChat,
  } = useChat()
  const [cartOpen, setCartOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [showJump, setShowJump] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(true)

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const element = scrollRef.current
    if (!element) return
    stickToBottomRef.current = true
    setShowJump(false)
    if (behavior === 'smooth' && typeof element.scrollTo === 'function') {
      element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
    } else {
      element.scrollTop = element.scrollHeight
    }
  }, [])

  useEffect(() => {
    if (loadingHistory) return
    const element = scrollRef.current
    if (!element) return
    if (stickToBottomRef.current) {
      element.scrollTop = element.scrollHeight
      return
    }
    if (element.scrollHeight - element.scrollTop - element.clientHeight > 72) {
      setShowJump(true)
    }
  }, [thread, streaming, loadingHistory])

  useEffect(() => {
    if (loadingHistory) return
    stickToBottomRef.current = true
    setShowJump(false)
    const frame = window.requestAnimationFrame(() => {
      const element = scrollRef.current
      if (element) element.scrollTop = element.scrollHeight
    })
    return () => window.cancelAnimationFrame(frame)
  }, [sessionId, loadingHistory])

  useEffect(() => {
    if (!cartOpen && !historyOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCartOpen(false)
        setHistoryOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [cartOpen, historyOpen])

  const handleThreadScroll = () => {
    const element = scrollRef.current
    if (!element) return
    const distanceFromBottom = element.scrollHeight - element.scrollTop - element.clientHeight
    const nearBottom = distanceFromBottom <= 72
    stickToBottomRef.current = nearBottom
    setShowJump(!nearBottom)
  }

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
                  className="button-secondary history-toggle"
                  onClick={() => {
                    setHistoryOpen(true)
                    setCartOpen(false)
                  }}
                  aria-expanded={historyOpen}
                  aria-controls="chat-history"
                  aria-label={
                    sessions.length > 0
                      ? `Conversation history, ${sessions.length} chats`
                      : 'Conversation history'
                  }
                >
                  <svg viewBox="0 0 20 20" width="14" height="14" fill="none" aria-hidden="true">
                    <path
                      d="M4 5.5A2.5 2.5 0 0 1 6.5 3h7A2.5 2.5 0 0 1 16 5.5v4A2.5 2.5 0 0 1 13.5 12H9l-4 3.5V12A2.5 2.5 0 0 1 4 9.5v-4Z"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                    />
                    <path d="M7 6.5h6M7 9h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                  History
                  {sessions.length > 0 && <span className="history-count">{sessions.length}</span>}
                </button>
                <button
                  type="button"
                  className="button-secondary mobile-cart-toggle"
                  onClick={() => {
                    setCartOpen((open) => !open)
                    setHistoryOpen(false)
                  }}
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

          <div className="thread-area">
            <div className="thread-scroll" ref={scrollRef} onScroll={handleThreadScroll}>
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
            {showJump && (
              <button type="button" className="jump-latest" onClick={() => scrollToBottom('smooth')}>
                <span aria-hidden="true">↓</span>
                Jump to latest
              </button>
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
      <SessionSidebar open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </section>
  )
}
