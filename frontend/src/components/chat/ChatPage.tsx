import { useEffect, useRef } from 'react'
import { useChat } from '../../state/ChatContext'
import CartPanel from '../cart/CartPanel'
import ErrorBanner from '../ui/ErrorBanner'
import Spinner from '../ui/Spinner'
import Composer from './Composer'
import MessageList from './MessageList'

export default function ChatPage() {
  const { thread, streaming, loadingHistory, streamError, failedMessage, retryLastMessage, resetChat } = useChat()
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
            <div>
              <h1>Genie</h1>
              <p className="muted">Visible tool calls, previews, and confirmation before every order.</p>
            </div>
            <button type="button" className="button-secondary" onClick={resetChat} disabled={streaming}>
              New chat
            </button>
          </div>

          <div className="thread-scroll" ref={scrollRef}>
            {loadingHistory ? (
              <Spinner label="Loading conversation…" />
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
        <aside className="chat-sidebar">
          <CartPanel />
        </aside>
      </div>
    </section>
  )
}
