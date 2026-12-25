import { useState, type KeyboardEvent } from 'react'
import { useChat } from '../../state/ChatContext'

export default function Composer() {
  const { sendMessage, stopStreaming, streaming } = useChat()
  const [value, setValue] = useState('')

  const submit = () => {
    const message = value.trim()
    if (!message || streaming) return
    setValue('')
    void sendMessage(message)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submit()
    }
  }

  return (
    <div className="composer-shell">
      <div className="composer">
        <textarea
          id="genie-composer"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask Genie to find or order food…"
          rows={2}
          disabled={streaming}
          aria-label="Message Genie"
        />
        {streaming ? (
          <button type="button" className="button-secondary" onClick={stopStreaming}>
            Stop
          </button>
        ) : (
          <button type="button" className="composer-send" onClick={submit} disabled={!value.trim()}>
            Send
            <svg viewBox="0 0 18 18" width="14" height="14" fill="none" aria-hidden="true">
              <path d="m3 9 11-5-3.2 10L8 11l-5-2Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
          </button>
        )}
      </div>
      <div className="composer-hint">
        <span>Enter to send · Shift + Enter for a new line</span>
        <span>Your order is placed only after you confirm the preview</span>
      </div>
    </div>
  )
}
