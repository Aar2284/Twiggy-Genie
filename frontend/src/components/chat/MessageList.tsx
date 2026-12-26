import { useChat } from '../../state/ChatContext'
import ErrorBanner from '../ui/ErrorBanner'
import ClarificationCard from './ClarificationCard'
import GuardrailCard from './GuardrailCard'
import MessageBubble from './MessageBubble'
import OrderCard from './OrderCard'
import OrderStatusBubble from './OrderStatusBubble'
import PreviewCard from './PreviewCard'

const STARTER_PROMPTS = [
  { text: 'Order something spicy under ₹300 that arrives in 30 minutes', tag: 'Quick dinner' },
  { text: 'Order 10 paneer biryanis for the office', tag: 'Group order' },
  { text: 'Something nice', tag: 'Surprise me' },
]

export default function MessageList() {
  const { thread, sendMessage, streaming, pendingAction, cancelOrder, cancellingOrderId } = useChat()

  if (thread.length === 0) {
    return (
      <div className="empty-chat">
        <div className="empty-chat-icon" aria-hidden="true">
          <svg viewBox="0 0 48 48" width="30" height="30" fill="none">
            <path
              d="M24 6c1 8.2 5 12.2 13.2 13.2C29 20.2 25 24.2 24 32.4c-1-8.2-5-12.2-13.2-13.2C19 18.2 23 14.2 24 6Z"
              fill="currentColor"
            />
            <path
              d="M36 29c.4 3.4 2.1 5.1 5.5 5.5-3.4.4-5.1 2.1-5.5 5.5-.4-3.4-2.1-5.1-5.5-5.5 3.4-.4 5.1-2.1 5.5-5.5Z"
              fill="currentColor"
              opacity=".65"
            />
          </svg>
        </div>
        <span className="eyebrow">Start a conversation</span>
        <h2>What are you craving today?</h2>
        <p className="muted">
          Tell Genie what you feel like eating. Every tool step is visible, and nothing is ordered until you confirm the preview.
        </p>
        <div className="starter-grid">
          {STARTER_PROMPTS.map((item) => (
            <button
              key={item.text}
              type="button"
              className="starter-card"
              onClick={() => void sendMessage(item.text)}
              disabled={streaming}
              aria-label={item.text}
            >
              <span className="starter-tag">{item.tag}</span>
              <span className="starter-prompt">{item.text}</span>
              <span className="starter-arrow" aria-hidden="true">→</span>
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="message-list" aria-label="Chat messages">
      {thread.map((item) => {
        switch (item.kind) {
          case 'message':
            return <MessageBubble key={item.id} item={item} />
          case 'clarification':
            return (
              <ClarificationCard
                key={item.id}
                question={item.question}
                options={item.options}
                onSelect={(text) => void sendMessage(text)}
                disabled={streaming}
              />
            )
          case 'preview': {
            const isActive =
              pendingAction?.type === 'preview_confirmation' &&
              pendingAction.confirmation_id === item.confirmationId
            return (
              <PreviewCard
                key={item.id}
                preview={item.preview}
                superseded={Boolean(item.superseded) || !isActive}
                confirmDisabled={streaming}
                onConfirm={() =>
                  void sendMessage(
                    item.preview.requires_extra_confirmation ? 'yes, confirm above 2000' : 'yes',
                  )
                }
                onModify={() => {
                  const element = document.getElementById('genie-composer')
                  if (element instanceof HTMLTextAreaElement) element.focus()
                }}
              />
            )
          }
          case 'order':
            return (
              <OrderCard
                key={item.id}
                order={item.order}
                cancelling={cancellingOrderId === item.order.id}
                onCancel={(orderId) => void cancelOrder(orderId)}
              />
            )
          case 'order_status':
            return <OrderStatusBubble key={item.id} message={item.message} status={item.status} />
          case 'notice':
            return (
              <div key={item.id} className="notice-bubble" role="status">
                {item.message}
              </div>
            )
          case 'guardrail':
            return (
              <GuardrailCard
                key={item.id}
                item={item}
                onAction={(text) => void sendMessage(text)}
                disabled={streaming}
              />
            )
          case 'error':
            return <ErrorBanner key={item.id} message={item.code ? `${item.code}: ${item.message}` : item.message} />
          default:
            return null
        }
      })}
    </div>
  )
}
