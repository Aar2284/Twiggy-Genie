import Composer from './Composer'
import MessageList from './MessageList'
import CartPanel from '../cart/CartPanel'

export default function ChatPage() {
  return (
    <section className="page">
      <div className="chat-layout">
        <div className="card">
          <h1>Genie</h1>
          <p className="muted">Chat streaming and tool traces will be implemented in Phase F2.</p>
          <MessageList />
          <Composer />
        </div>
        <aside>
          <CartPanel />
        </aside>
      </div>
    </section>
  )
}
