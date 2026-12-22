import { createContext, useContext, type ReactNode } from 'react'

export interface ChatContextValue {
  sessionId: string | null
  streaming: boolean
}

const ChatContext = createContext<ChatContextValue>({ sessionId: null, streaming: false })

export function ChatProvider({ children }: { children: ReactNode }) {
  return (
    <ChatContext.Provider value={{ sessionId: null, streaming: false }}>{children}</ChatContext.Provider>
  )
}

export function useChat(): ChatContextValue {
  return useContext(ChatContext)
}
