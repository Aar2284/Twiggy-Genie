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
  ChatSession,
  ChatSessionSummary,
  Order,
  PendingAction,
  Preview,
  SSEEventMap,
} from '../types/contract'
import { useAuth } from './AuthContext'
import { useCart } from './CartContext'
import { useToast } from './ToastContext'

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

export interface OrderStatusThreadItem {
  kind: 'order_status'
  id: string
  orderId: string
  status: Order['status']
  message: string
}

export interface NoticeThreadItem {
  kind: 'notice'
  id: string
  message: string
}

export const GUARDRAIL_ERROR_CODES = new Set([
  'CUISINE_NOT_AVAILABLE',
  'EXCLUSION_VIOLATION',
  'ETA_CONSTRAINT_EXCEEDED',
  'CART_REPLACE_REQUIRES_CONFIRMATION',
])

export interface GuardrailThreadItem {
  kind: 'guardrail'
  id: string
  code: string
  message: string
  details: Record<string, unknown>
}

export type ChatThreadItem =
  | MessageThreadItem
  | ClarificationThreadItem
  | PreviewThreadItem
  | OrderThreadItem
  | ErrorThreadItem
  | OrderStatusThreadItem
  | NoticeThreadItem
  | GuardrailThreadItem

export interface ChatContextValue {
  sessionId: string | null
  sessions: ChatSessionSummary[]
  sessionsLoading: boolean
  sessionsError: string | null
  deletingSessionId: string | null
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
  switchSession: (sessionId: string) => Promise<void>
  deleteSession: (sessionId: string) => Promise<void>
  refreshSessions: () => Promise<void>
  cancelOrder: (orderId: string) => Promise<void>
  cancellingOrderId: string | null
  invalidatePreview: () => void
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

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const finish = () => {
      window.clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      resolve()
    }
    const timer = window.setTimeout(finish, ms)
    const onAbort = () => finish()
    signal.addEventListener('abort', onAbort, { once: true })
  })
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

function guardrailFromResult(
  result: unknown,
  callId: string,
): GuardrailThreadItem | null {
  if (!result || typeof result !== 'object') return null
  const error = (result as { error?: unknown }).error
  if (!error || typeof error !== 'object') return null
  const code = (error as { code?: unknown }).code
  if (typeof code !== 'string' || !GUARDRAIL_ERROR_CODES.has(code)) return null
  const message = (error as { message?: unknown }).message
  const details = (error as { details?: unknown }).details
  return {
    kind: 'guardrail',
    id: `guardrail-${callId}`,
    code,
    message: typeof message === 'string' ? message : '',
    details:
      details && typeof details === 'object' && !Array.isArray(details)
        ? (details as Record<string, unknown>)
        : {},
  }
}

async function buildThreadForSession(
  detail: ChatSession,
  userAddress: string | undefined,
): Promise<ChatThreadItem[]> {
  const restoredThread: ChatThreadItem[] = detail.messages.map(messageItemFromSession)
  if (detail.pending_action?.type === 'preview_confirmation') {
    try {
      const cart = await api.getCart()
      if (cart.restaurant && cart.items.length > 0) {
        const pending = detail.pending_action
        const preview: Preview = {
          confirmation_id: pending.confirmation_id,
          expires_at: new Date(Date.now() + 600_000).toISOString(),
          expires_in_seconds: 600,
          restaurant: cart.restaurant,
          items: cart.items,
          item_count: cart.item_count,
          subtotal: cart.subtotal,
          delivery_fee: cart.delivery_fee,
          total: pending.total ?? cart.total,
          prep_minutes: cart.prep_minutes,
          travel_minutes: cart.travel_minutes,
          eta_minutes: cart.eta_minutes ?? cart.prep_minutes + cart.travel_minutes,
          requires_extra_confirmation: pending.requires_extra_confirmation,
          over_budget_threshold: 2000,
          delivery_address: userAddress ?? 'your saved address',
          warnings: cart.warnings,
        }
        restoredThread.push({
          kind: 'preview',
          id: `preview-${preview.confirmation_id}`,
          confirmationId: preview.confirmation_id,
          preview,
          superseded: false,
        })
      }
    } catch {
      // Cart may have changed or expired; user can ask Genie to preview again.
    }
  }
  return restoredThread
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const { setCart, refresh: refreshCart } = useCart()
  const { pushToast } = useToast()
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(false)
  const [sessionsError, setSessionsError] = useState<string | null>(null)
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null)
  const [thread, setThread] = useState<ChatThreadItem[]>([])
  const [pendingAction, setPendingAction] = useState<PendingAction>(null)
  const [streaming, setStreaming] = useState(false)
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [streamError, setStreamError] = useState<string | null>(null)
  const [failedMessage, setFailedMessage] = useState<string | null>(null)
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const abortingRef = useRef(false)
  const initializedUserIdRef = useRef<string | null>(null)
  const statusByOrderRef = useRef<Record<string, Order['status']>>({})
  const trackControllersRef = useRef<Map<string, AbortController>>(new Map())
  const stalePreviewRef = useRef(false)
  const sessionLoadSeqRef = useRef(0)
  const userId = user?.id ?? null
  const userAddress = user?.address

  const applyOrderToThread = useCallback((order: Order) => {
    const previousStatus = statusByOrderRef.current[order.id]
    statusByOrderRef.current[order.id] = order.status
    setThread((prev) => {
      const existingIndex = prev.findIndex((item) => item.kind === 'order' && item.order.id === order.id)
      let next: ChatThreadItem[]
      if (existingIndex >= 0) {
        next = prev.map((item, index) =>
          index === existingIndex && item.kind === 'order' ? { ...item, order } : item,
        )
      } else {
        next = [...prev, { kind: 'order', id: `order-${order.id}`, order }]
      }
      if (previousStatus !== order.status) {
        next = [
          ...next,
          {
            kind: 'order_status',
            id: nextLocalId('order-status'),
            orderId: order.id,
            status: order.status,
            message: `Your order from ${order.restaurant.name} is ${order.status.replace(/_/g, ' ')}`,
          },
        ]
      }
      return next
    })
    if (previousStatus !== undefined && previousStatus !== order.status) {
      pushToast(
        `${order.restaurant.name} order is now ${order.status.replace(/_/g, ' ')}`,
        order.status === 'CANCELLED' ? 'info' : 'success',
      )
    }
  }, [pushToast])

  const trackOrder = useCallback(
    async (orderId: string) => {
      const existingController = trackControllersRef.current.get(orderId)
      if (existingController) existingController.abort()
      const controller = new AbortController()
      trackControllersRef.current.set(orderId, controller)
      let terminal = false
      let attempt = 0

      try {
        while (!controller.signal.aborted && !terminal) {
          try {
            await api.streamOrderEvents(
              orderId,
              (event) => {
                if (event.event === 'order_status') {
                  applyOrderToThread(event.data.order)
                  if (event.data.is_terminal) terminal = true
                } else if (event.event === 'done') {
                  terminal = true
                }
              },
              controller.signal,
            )
            if (terminal) break
            throw new Error('Order stream ended before completion')
          } catch (error) {
            if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
              return
            }
            attempt += 1
            try {
              const snapshot = await api.getOrder(orderId)
              applyOrderToThread(snapshot)
              if (snapshot.status === 'DELIVERED' || snapshot.status === 'CANCELLED') {
                terminal = true
                break
              }
            } catch (refreshError) {
              if (
                controller.signal.aborted ||
                (refreshError instanceof Error && refreshError.name === 'AbortError')
              ) {
                return
              }
            }
            const backoff = Math.min(15000, 1000 * 2 ** Math.min(attempt - 1, 4))
            await sleepWithAbort(backoff, controller.signal)
          }
        }
      } finally {
        if (trackControllersRef.current.get(orderId) === controller) {
          trackControllersRef.current.delete(orderId)
        }
      }
    },
    [applyOrderToThread],
  )

  const abortOrderStreams = useCallback(() => {
    for (const controller of trackControllersRef.current.values()) controller.abort()
    trackControllersRef.current.clear()
  }, [])

  const cancelOrder = useCallback(
    async (orderId: string) => {
      setCancellingOrderId(orderId)
      try {
        const cancelled = await api.cancelOrder(orderId)
        applyOrderToThread(cancelled)
        const controller = trackControllersRef.current.get(orderId)
        if (controller) controller.abort()
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not cancel order.'
        setThread((prev) => [...prev, { kind: 'error', id: nextLocalId('error'), message }])
      } finally {
        setCancellingOrderId(null)
      }
    },
    [applyOrderToThread],
  )

  const refreshSessions = useCallback(async () => {
    setSessionsError(null)
    try {
      const response = await api.listChatSessions()
      setSessions(response.sessions)
    } catch {
      setSessionsError('Could not load conversation history.')
    }
  }, [])

  useEffect(() => {
    abortRef.current?.abort()
    abortOrderStreams()
    abortingRef.current = false
    statusByOrderRef.current = {}
    stalePreviewRef.current = false
    sessionLoadSeqRef.current += 1
    setStreaming(false)
    setStreamError(null)
    setFailedMessage(null)
    setPendingAction(null)
    setSessionId(null)
    setThread([])
    setSessions([])
    setSessionsError(null)
    setSessionsLoading(false)

    if (!userId) {
      initializedUserIdRef.current = null
      return
    }
    if (initializedUserIdRef.current === userId) return
    initializedUserIdRef.current = userId

    let cancelled = false
    setLoadingHistory(true)
    setSessionsLoading(true)
    void (async () => {
      try {
        const response = await api.listChatSessions()
        if (cancelled) return
        setSessions(response.sessions)
        const latest = response.sessions[0]
        if (latest) {
          const detail = await api.getChatSession(latest.session_id)
          if (cancelled) return
          const restoredThread = await buildThreadForSession(detail, userAddress)
          if (cancelled) return
          setSessionId(detail.session_id)
          setThread(restoredThread)
          setPendingAction(detail.pending_action)
        }
      } catch {
        if (!cancelled) setSessionsError('Could not load conversation history.')
      } finally {
        if (!cancelled) {
          setLoadingHistory(false)
          setSessionsLoading(false)
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [userId, abortOrderStreams])

  useEffect(
    () => () => {
      abortRef.current?.abort()
      abortOrderStreams()
    },
    [abortOrderStreams],
  )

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
              case 'tool_result': {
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
                const guardrail = guardrailFromResult(event.data.result, event.data.call_id)
                if (guardrail) {
                  setThread((prev) =>
                    prev.some((item) => item.kind === 'guardrail' && item.id === guardrail.id)
                      ? prev
                      : [...prev, guardrail],
                  )
                }
                break
              }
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
                delete statusByOrderRef.current[order.id]
                setThread((prev) => [
                  ...prev
                    .map((item) => (item.kind === 'preview' ? { ...item, superseded: true } : item))
                    .filter((item) => !(item.kind === 'order' && item.order.id === order.id)),
                  { kind: 'order', id: `order-${order.id}`, order },
                ])
                setPendingAction(null)
                pushToast(`Order placed at ${order.restaurant.name}`, 'success')
                void refreshCart()
                void trackOrder(order.id)
                break
              }
              case 'error': {
                const err = (event.data as SSEEventMap['error']).error
                const staleCodes = ['CONFIRMATION_STALE', 'CONFIRMATION_EXPIRED', 'CONFIRMATION_USED']
                if (staleCodes.includes(err.code)) {
                  stalePreviewRef.current = true
                  setPendingAction(null)
                  setThread((prev) => [
                    ...prev.map((item) => (item.kind === 'preview' ? { ...item, superseded: true } : item)),
                    {
                      kind: 'error',
                      id: nextLocalId('error'),
                      message: `${err.message} Ask Genie to preview again.`,
                      code: err.code,
                    },
                  ])
                } else {
                  setThread((prev) => [
                    ...prev,
                    { kind: 'error', id: nextLocalId('error'), message: err.message, code: err.code },
                  ])
                }
                break
              }
              case 'done':
                doneReceived = true
                if (stalePreviewRef.current) {
                  stalePreviewRef.current = false
                  setPendingAction(null)
                } else {
                  setPendingAction(event.data.pending_action)
                }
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
        void refreshSessions()
      }
    },
    [sessionId, streaming, setCart, refreshCart, trackOrder, refreshSessions, pushToast],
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

  const invalidatePreview = useCallback(() => {
    setThread((prev) => {
      const hasActivePreview = prev.some((item) => item.kind === 'preview' && !item.superseded)
      if (!hasActivePreview) return prev
      return [
        ...prev.map((item) => (item.kind === 'preview' ? { ...item, superseded: true } : item)),
        {
          kind: 'notice',
          id: nextLocalId('notice'),
          message: 'Cart changed - ask Genie to preview again.',
        },
      ]
    })
    setPendingAction((current) => (current?.type === 'preview_confirmation' ? null : current))
  }, [])

  const resetChat = useCallback(() => {
    sessionLoadSeqRef.current += 1
    abortingRef.current = true
    abortRef.current?.abort()
    abortRef.current = null
    abortOrderStreams()
    statusByOrderRef.current = {}
    stalePreviewRef.current = false
    setStreaming(false)
    setLoadingHistory(false)
    setSessionId(null)
    setThread([])
    setPendingAction(null)
    setStreamError(null)
    setFailedMessage(null)
    setCancellingOrderId(null)
  }, [abortOrderStreams])

  const switchSession = useCallback(
    async (targetSessionId: string) => {
      if (!targetSessionId || targetSessionId === sessionId || streaming) return
      const requestSeq = ++sessionLoadSeqRef.current
      abortRef.current?.abort()
      abortRef.current = null
      abortOrderStreams()
      abortingRef.current = false
      statusByOrderRef.current = {}
      stalePreviewRef.current = false
      setStreaming(false)
      setStreamError(null)
      setFailedMessage(null)
      setCancellingOrderId(null)
      setPendingAction(null)
      setLoadingHistory(true)

      try {
        const detail = await api.getChatSession(targetSessionId)
        const restoredThread = await buildThreadForSession(detail, userAddress)
        if (requestSeq !== sessionLoadSeqRef.current) return
        setSessionId(detail.session_id)
        setThread(restoredThread)
        setPendingAction(detail.pending_action)
      } catch (error) {
        if (requestSeq !== sessionLoadSeqRef.current) return
        setStreamError(
          error instanceof Error ? error.message : 'Could not load that conversation.',
        )
      } finally {
        if (requestSeq === sessionLoadSeqRef.current) setLoadingHistory(false)
      }
    },
    [abortOrderStreams, sessionId, streaming, userAddress],
  )

  const deleteSession = useCallback(
    async (targetSessionId: string) => {
      if (!targetSessionId || deletingSessionId) return
      setDeletingSessionId(targetSessionId)
      setSessionsError(null)
      try {
        await api.deleteChatSession(targetSessionId)
        setSessions((prev) => prev.filter((session) => session.session_id !== targetSessionId))
        if (targetSessionId === sessionId) {
          sessionLoadSeqRef.current += 1
          abortingRef.current = true
          abortRef.current?.abort()
          abortRef.current = null
          abortOrderStreams()
          statusByOrderRef.current = {}
          stalePreviewRef.current = false
          setStreaming(false)
          setLoadingHistory(false)
          setSessionId(null)
          setThread([])
          setPendingAction(null)
          setStreamError(null)
          setFailedMessage(null)
          setCancellingOrderId(null)
        }
      } catch (error) {
        setSessionsError(
          error instanceof Error ? error.message : 'Could not delete that conversation.',
        )
      } finally {
        setDeletingSessionId(null)
      }
    },
    [abortOrderStreams, deletingSessionId, sessionId],
  )

  const value = useMemo<ChatContextValue>(
    () => ({
      sessionId,
      sessions,
      sessionsLoading,
      sessionsError,
      deletingSessionId,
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
      switchSession,
      deleteSession,
      refreshSessions,
      cancelOrder,
      cancellingOrderId,
      invalidatePreview,
    }),
    [
      sessionId,
      sessions,
      sessionsLoading,
      sessionsError,
      deletingSessionId,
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
      switchSession,
      deleteSession,
      refreshSessions,
      cancelOrder,
      cancellingOrderId,
      invalidatePreview,
    ],
  )

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>
}

export function useChat(): ChatContextValue {
  const value = useContext(ChatContext)
  if (!value) throw new Error('useChat must be used inside ChatProvider')
  return value
}
