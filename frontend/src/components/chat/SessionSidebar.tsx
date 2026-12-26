import { useChat } from '../../state/ChatContext'
import ErrorBanner from '../ui/ErrorBanner'
import Skeleton from '../ui/Skeleton'

interface SessionSidebarProps {
  open: boolean
  onClose: () => void
}

function formatSessionTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Recently'
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (sameDay) {
    return date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
  }
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

export default function SessionSidebar({ open, onClose }: SessionSidebarProps) {
  const {
    sessions,
    sessionsLoading,
    sessionsError,
    sessionId,
    streaming,
    deletingSessionId,
    switchSession,
    deleteSession,
  } = useChat()

  const handleSwitch = async (targetId: string) => {
    if (targetId === sessionId) {
      onClose()
      return
    }
    await switchSession(targetId)
    onClose()
  }

  return (
    <>
      {open && (
        <button
          type="button"
          className="history-backdrop"
          aria-label="Close conversation history"
          onClick={onClose}
        />
      )}
      <aside
        id="chat-history"
        className={`history-drawer${open ? ' open' : ''}`}
        aria-label="Conversation history"
        aria-hidden={!open}
      >
        <div className="history-heading">
          <div>
            <span className="eyebrow">Your chats</span>
            <h2>Conversation history</h2>
          </div>
          <button type="button" className="button-secondary history-close" onClick={onClose}>
            Close
          </button>
        </div>

        {sessionsError && <ErrorBanner message={sessionsError} />}

        {sessionsLoading && sessions.length === 0 ? (
          <Skeleton lines={5} label="Loading conversation history…" />
        ) : sessions.length === 0 ? (
          <div className="history-empty">
            <p>No saved conversations yet.</p>
            <p className="muted">Start chatting with Genie and your conversations will appear here.</p>
          </div>
        ) : (
          <ul className="history-list">
            {sessions.map((session) => {
              const active = session.session_id === sessionId
              const deleting = deletingSessionId === session.session_id
              const title = (session.title || '').trim() || 'New conversation'
              return (
                <li key={session.session_id} className={`history-item${active ? ' active' : ''}`}>
                  <button
                    type="button"
                    className="history-item-main"
                    onClick={() => void handleSwitch(session.session_id)}
                    disabled={streaming || deleting}
                    aria-current={active ? 'true' : undefined}
                  >
                    <span className="history-item-title">{title}</span>
                    <span className="history-item-meta">
                      {formatSessionTime(session.updated_at)}
                      {session.pending_action ? ' · action pending' : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="history-delete"
                    aria-label={`Delete ${title}`}
                    title="Delete conversation"
                    onClick={() => void deleteSession(session.session_id)}
                    disabled={deleting || streaming}
                  >
                    {deleting ? (
                      <span aria-hidden="true">…</span>
                    ) : (
                      <svg viewBox="0 0 20 20" width="15" height="15" fill="none" aria-hidden="true">
                        <path
                          d="M4.5 6h11M8 6V4.5h4V6M6 6l.6 9.5h6.8L14 6M8.5 8.5v4.5M11.5 8.5v4.5"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </aside>
    </>
  )
}
