import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { api } from '../api'
import type {
  ChatMessage,
  Order,
  PendingAction,
  Preview,
  SSEEventMap,
} from '../types/contract'
import { useAuth } from './AuthContext'
import { useCart } from './CartContext'

export type ToolTraceStatus = 'running' | 'ok' | 'error'

export interface ToolTraceEntry {
  callId: string
  name: string
  arguments: Record<string, unknown>
  status: ToolTraceStatus
  ok?: boolean
  durationMs?: number
  result?: unknown
  errorCode?: string
}

export interface MessageThreadItem {
  kind: 'message'
  id: string
  role: 'user' | 'assistant'
  content: string
  toolCalls: ToolTraceEntry[]
  createdAt: string
  streaming?: boolean
}

export interface ClarificationThreadItem {
  kind: 'clarification'
  id: string
  question: string
  options: string[]
}

export interface PreviewThreadItem {
  kind: 'preview'
  id: string
  confirmationId: string
  preview: Preview
  superseded?: boolean
}

export interface OrderThreadItem {
  kind: 'order'
  id: string
  order: Order
}

export interface ErrorThreadItem {
  kind: 'error'
  id: string
  message: string
  code?: string
}

export type ChatThreadItem =
  | MessageThreadItem
  | ClarificationThreadItem
  | PreviewThreadItem
  | OrderThreadItem
  | ErrorThreadItem

export interface ChatContextValue {
  sessionId: string | null
  thread: ChatThreadItem[]
  pendingAction: PendingAction
  streaming: boolean
  loadingHistory: boolean
  streamError: string | null
  failedMessage: string | null
  sendMessage: (message: string) => Promise<void>
  stopStreaming: () => void
  retryLastMessage: () => void
  resetChat: () => void
}

const ChatContext = createContext<ChatContextValue | null>(null)

let localIdCounter = 0

function nextLocalId(prefix: string): string {
  localIdCounter += 1
  return `${prefix}-${Date.now()}-${localIdCounter}`
}

function messageItemFromSession(message: ChatMessage): MessageThreadItem {
  return {
    kind: 'message',
    id: message.id,
    role: message.role,
    content: message.content,
    createdAt: message.created_at,
    toolCalls: (message.tool_calls ?? []).map((trace) => ({
      callId: trace.call_id,
      name: trace.name,
      arguments: trace.arguments,
      status: trace.ok ? 'ok' : 'error',
      ok: trace.ok,
      durationMs: trace.duration_ms,
      result: trace.result_summary ? { summary: trace.result_summary } : undefined,
    })),
  }
}

function errorCodeFromResult(result: unknown): string | undefined {
  if (!result || typeof result !== 'object') return undefined
  const error = (result as { error?: unknown }).error
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code
    return typeof code === 'string' ? code : undefined
  }
  return undefined
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const { setCart, refresh: refreshCart } = useCart()
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [thread, setThread] = useState<ChatThreadItem[]>([])
  const [pendingAction, setPendingAction] = useState<PendingAction>(null)
  const [streaming, setStreaming] = useState(false)
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [streamError, setStreamError] = useState<string | null>(null)
  const [failedMessage, setFailedMessage] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const abortingRef = useRef(false)
  const initializedUserIdRef = useRef<string | null>(null)
  const userId = user?.id ?? null

  useEffect(() => {
    abortRef.current?.abort()
    abortingRef.current = false
    setStreaming(false)
    setStreamError(null)
    setFailedMessage(null)
    setPendingAction(null)
    setSessionId(null)
    setThread([])

    if (!userId) {
      initializedUserIdRef.current = null
      return
    }
    if (initializedUserIdRef.current === userId) return
    initializedUserIdRef.current = userId

    let cancelled = false
    setLoadingHistory(true)
    void (async () => {
      try {
        const sessions = await api.listChatSessions()
        if (cancelled) return
        const latest = sessions.sessions[0]
        if (latest) {
          const detail = await api.getChatSession(latest.session_id)
          if (cancelled) return
          setSessionId(detail.session_id)
          setThread(detail.messages.map(messageItemFromSession))
          setPendingAction(detail.pending_action)
        }
      } catch {
        // A missing history should never block a fresh chat.
      } finally {
        if (!cancelled) setLoadingHistory(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [userId])

  const sendMessage = useCallback(
    async (rawMessage: string) => {
      const message = rawMessage.trim()
      if (!message || streaming) return

      setStreamError(null)
      setFailedMessage(null)
      setStreaming(true)
      abortingRef.current = false
      const controller = new AbortController()
      abortRef.current = controller

      const assistantId = nextLocalId('assistant')
      const userItem: MessageThreadItem = {
        kind: 'message',
        id: nextLocalId('user'),
        role: 'user',
        content: message,
        toolCalls: [],
        createdAt: new Date().toISOString(),
      }
      const assistantItem: MessageThreadItem = {
        kind: 'message',
        id: assistantId,
        role: 'assistant',
        content: '',
        toolCalls: [],
        createdAt: new Date().toISOString(),
        streaming: true,
      }
      setThread((prev) => [...prev, userItem, assistantItem])

      const updateAssistant = (updater: (item: MessageThreadItem) => MessageThreadItem) => {
        setThread((prev) =>
          prev.map((item) => (item.kind === 'message' && item.id === assistantId ? updater(item) : item)),
        )
      }
      let doneReceived = false

      try {
        await api.streamChat(
          { session_id: sessionId, message },
          (event) => {
            switch (event.event) {
              case 'meta':
                setSessionId(event.data.session_id)
                break
              case 'token':
                updateAssistant((item) => ({ ...item, content: item.content + event.data.delta }))
                break
              case 'tool_call':
                updateAssistant((item) => ({
                  ...item,
                  toolCalls: [
                    ...item.toolCalls,
                    {
                      callId: event.data.call_id,
                      name: event.data.name,
                      arguments: event.data.arguments,
                      status: 'running',
                    },
                  ],
                }))
                break
              case 'tool_result':
                updateAssistant((item) => ({
                  ...item,
                  toolCalls: item.toolCalls.map((trace) =>
                    trace.callId === event.data.call_id
                      ? {
                          ...trace,
                          status: event.data.ok ? 'ok' : 'error',
                          ok: event.data.ok,
                          durationMs: event.data.duration_ms,
                          result: event.data.result,
                          errorCode: errorCodeFromResult(event.data.result),
                        }
                      : trace,
                  ),
                }))
                break
              case 'cart':
                setCart(event.data)
                break
              case 'preview': {
                const preview = event.data
                setThread((prev) => {
                  const exists = prev.some(
                    (item) => item.kind === 'preview' && item.confirmationId === preview.confirmation_id,
                  )
                  const supersededOthers = prev.map((item) =>
                    item.kind === 'preview' && item.confirmationId !== preview.confirmation_id
                      ? { ...item, superseded: true }
                      : item,
                  )
                  if (exists) {
                    return supersededOthers.map((item) =>
                      item.kind === 'preview' && item.confirmationId === preview.confirmation_id
                        ? { ...item, preview, superseded: false }
                        : item,
                    )
                  }
                  const newItem: PreviewThreadItem = {
                    kind: 'preview',
                    id: `preview-${preview.confirmation_id}`,
                    confirmationId: preview.confirmation_id,
                    preview,
                    superseded: false,
                  }
                  return [...supersededOthers, newItem]
                })
                setPendingAction({
                  type: 'preview_confirmation',
                  confirmation_id: preview.confirmation_id,
                  requires_extra_confirmation: preview.requires_extra_confirmation,
                  total: preview.total,
                })
                break
              }
              case 'clarification':
                setThread((prev) => [
                  ...prev,
                  {
                    kind: 'clarification',
                    id: nextLocalId('clarify'),
                    question: event.data.question,
                    options: event.data.options,
                  },
                ])
                setPendingAction({ type: 'clarification' })
                break
              case 'order': {
                const order = event.data
                setThread((prev) => [
                  ...prev
                    .map((item) => (item.kind === 'preview' ? { ...item, superseded: true } : item))
                    .filter((item) => !(item.kind === 'order' && item.order.id === order.id)),
                  { kind: 'order', id: `order-${order.id}`, order },
                ])
                setPendingAction(null)
                void refreshCart()
                break
              }
              case 'error': {
                const err = (event.data as SSEEventMap['error']).error
                setThread((prev) => [
                  ...prev,
                  { kind: 'error', id: nextLocalId('error'), message: err.message, code: err.code },
                ])
                break
              }
              case 'done':
                doneReceived = true
                setPendingAction(event.data.pending_action)
                updateAssistant((item) => ({ ...item, streaming: false }))
                setStreaming(false)
                break
              default:
                break
            }
          },
          controller.signal,
        )
        if (!doneReceived && !abortingRef.current) {
          setStreamError('Connection dropped before Genie finished. You can retry your message.')
          setFailedMessage(message)
        }
      } catch (error) {
        if (!abortingRef.current && !(error instanceof Error && error.name === 'AbortError')) {
          const messageText = error instanceof Error ? error.message : 'Connection dropped before Genie finished.'
          setStreamError(messageText)
          setFailedMessage(message)
        }
      } finally {
        updateAssistant((item) => ({ ...item, streaming: false }))
        setStreaming(false)
        abortRef.current = null
      }
    },
    [sessionId, streaming, setCart, refreshCart],
  )

  const stopStreaming = useCallback(() => {
    abortingRef.current = true
    abortRef.current?.abort()
    setStreaming(false)
  }, [])

  const retryLastMessage = useCallback(() => {
    if (!failedMessage || streaming) return
    const message = failedMessage
    setStreamError(null)
    setFailedMessage(null)
    void sendMessage(message)
  }, [failedMessage, streaming, sendMessage])

  const resetChat = useCallback(() => {
    abortingRef.current = true
    abortRef.current?.abort()
    abortRef.current = null
    setStreaming(false)
    setSessionId(null)
    setThread([])
    setPendingAction(null)
    setStreamError(null)
    setFailedMessage(null)
  }, [])

  const value = useMemo<ChatContextValue>(
    () => ({
      sessionId,
      thread,
      pendingAction,
      streaming,
      loadingHistory,
      streamError,
      failedMessage,
      sendMessage,
      stopStreaming,
      retryLastMessage,
      resetChat,
    }),
    [
      sessionId,
      thread,
      pendingAction,
      streaming,
      loadingHistory,
      streamError,
      failedMessage,
      sendMessage,
      stopStreaming,
      retryLastMessage,
      resetChat,
    ],
  )

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>
}

export function useChat(): ChatContextValue {
  const value = useContext(ChatContext)
  if (!value) throw new Error('useChat must be used inside ChatProvider')
  return value
}
