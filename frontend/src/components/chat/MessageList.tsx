import { useChat } from '../../state/ChatContext'
import ErrorBanner from '../ui/ErrorBanner'
import ClarificationCard from './ClarificationCard'
import MessageBubble from './MessageBubble'
import OrderCard from './OrderCard'
import OrderStatusBubble from './OrderStatusBubble'
import PreviewCard from './PreviewCard'

const STARTER_PROMPTS = [
  'Order something spicy under ₹300 that arrives in 30 minutes',
  'Order 10 paneer biryanis for the office',
  'Something nice',
]

export default function MessageList() {
  const { thread, sendMessage, streaming, pendingAction, cancelOrder, cancellingOrderId } = useChat()

  if (thread.length === 0) {
    return (
      <div className="empty-chat">
        <p className="muted">Tell Genie what you feel like eating. It will show every tool step and confirm before ordering.</p>
        <div className="chip-row">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="chip"
              onClick={() => void sendMessage(prompt)}
              disabled={streaming}
            >
              {prompt}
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
          case 'error':
            return <ErrorBanner key={item.id} message={item.code ? `${item.code}: ${item.message}` : item.message} />
          default:
            return null
        }
      })}
    </div>
  )
}
