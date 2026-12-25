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
      <div className={`message-bubble ${isUser ? 'user' : 'assistant'}`}>
        {!isUser && item.toolCalls.length > 0 && <ToolTrace entries={item.toolCalls} />}
        {item.content && <div className="message-content">{renderInline(item.content)}</div>}
        {item.streaming && <span className="streaming-cursor" aria-hidden="true" />}
      </div>
    </div>
  )
}
