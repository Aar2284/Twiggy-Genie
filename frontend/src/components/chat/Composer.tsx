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
        <button type="button" onClick={submit} disabled={!value.trim()}>
          Send
        </button>
      )}
    </div>
  )
}
