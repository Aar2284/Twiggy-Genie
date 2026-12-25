import type { ReactNode } from 'react'
import type { MessageThreadItem } from '../../state/ChatContext'
import ToolTrace from './ToolTrace'

function renderInline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part, index) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return <strong key={index}>{part.slice(2, -2)}</strong>
      }
      return <span key={index}>{part}</span>
    })
}

export default function MessageBubble({ item }: { item: MessageThreadItem }) {
  const isUser = item.role === 'user'
  return (
    <div className={`message-row ${isUser ? 'user' : 'assistant'}`}>
      {!isUser && (
        <span className="message-avatar assistant-avatar" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none">
            <path
              d="M12 3c.5 4.1 2.5 6.1 6.6 6.6C14.5 10.1 12.5 12.1 12 16.2c-.5-4.1-2.5-6.1-6.6-6.6C9.5 9.1 11.5 7.1 12 3Z"
              fill="currentColor"
            />
            <path d="M18 15.5c.2 1.7 1 2.5 2.8 2.8-1.8.2-2.6 1-2.8 2.7-.2-1.7-1-2.5-2.8-2.7 1.8-.3 2.6-1.1 2.8-2.8Z" fill="currentColor" opacity=".65" />
          </svg>
        </span>
      )}
      <div className="message-stack">
        <span className="message-sender" aria-hidden="true">{isUser ? 'You' : 'Genie'}</span>
        <div className={`message-bubble ${isUser ? 'user' : 'assistant'}`}>
          {!isUser && item.toolCalls.length > 0 && <ToolTrace entries={item.toolCalls} />}
          {item.content && <div className="message-content">{renderInline(item.content)}</div>}
          {item.streaming && <span className="streaming-cursor" aria-hidden="true" />}
        </div>
      </div>
      {isUser && <span className="message-avatar user-avatar" aria-hidden="true">Y</span>}
    </div>
  )
}
