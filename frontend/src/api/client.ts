import type {
  AddCartItemRequest,
  AuthResponse,
  Cart,
  CartResponse,
  ChatRequest,
  ChatSession,
  ChatSessionsResponse,
  ChatStreamEvent,
  MenuResponse,
  Order,
  OrderResponse,
  OrderState,
  OrdersResponse,
  OrderStreamEvent,
  Preview,
  ProfilePatch,
  Restaurant,
  SearchResponse,
  SignupRequest,
  User,
  UserResponse,
} from '../types/contract'
import { request } from './http'
import { streamSSE } from './sse'

export interface HealthResponse {
  status: string
  db: string
  version: string
  time: string
}

export interface RestaurantSearchParams {
  city?: string
  q?: string
  cuisine?: string
  veg?: boolean
  max_price?: number
  min_rating?: number
  max_eta_minutes?: number
  min_spice_level?: number
  open_now?: boolean
  sort_by?: 'relevance' | 'eta' | 'rating' | 'price'
  limit?: number
  offset?: number
}

export interface MenuParams {
  search?: string
  max_price?: number
  min_spice_level?: number
  veg_type?: 'veg' | 'egg' | 'nonveg'
  compatible_only?: boolean
  limit?: number
}

export interface OrderListParams {
  status?: OrderState
  limit?: number
  offset?: number
}

export interface ApiClient {
  health(): Promise<HealthResponse>
  login(email: string, password: string): Promise<AuthResponse>
  signup(payload: SignupRequest): Promise<AuthResponse>
  me(): Promise<User>
  updateProfile(patch: ProfilePatch): Promise<User>
  searchRestaurants(params?: RestaurantSearchParams): Promise<SearchResponse>
  getRestaurant(restaurantId: string): Promise<Restaurant>
  getMenu(restaurantId: string, params?: MenuParams): Promise<MenuResponse>
  getCart(): Promise<Cart>
  addCartItem(payload: AddCartItemRequest): Promise<Cart>
  updateCartItem(itemId: string, quantity: number): Promise<Cart>
  removeCartItem(itemId: string): Promise<Cart>
  clearCart(): Promise<Cart>
  previewOrder(): Promise<Preview>
  placeOrder(confirmationId: string, confirmOverBudget?: boolean): Promise<Order>
  listOrders(params?: OrderListParams): Promise<OrdersResponse>
  getOrder(orderId: string): Promise<Order>
  cancelOrder(orderId: string): Promise<Order>
  streamOrderEvents(
    orderId: string,
    onEvent: (event: OrderStreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void>
  streamChat(
    payload: ChatRequest,
    onEvent: (event: ChatStreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void>
  listChatSessions(): Promise<ChatSessionsResponse>
  getChatSession(sessionId: string): Promise<ChatSession>
  deleteChatSession(sessionId: string): Promise<{ deleted: boolean }>
}

function buildQuery(params?: object): string {
  if (!params) return ''
  const entries = Object.entries(params as Record<string, unknown>).filter(
    ([, value]) => value !== undefined && value !== null && value !== '',
  )
  if (entries.length === 0) return ''
  const search = new URLSearchParams()
  for (const [key, value] of entries) search.append(key, String(value))
  return `?${search.toString()}`
}

export function createLiveClient(): ApiClient {
  return {
    health: () => request<HealthResponse>('GET', '/api/health'),

    login: (email, password) =>
      request<AuthResponse>('POST', '/api/auth/login', { email, password }),

    signup: (payload) => request<AuthResponse>('POST', '/api/auth/signup', payload),

    me: async () => (await request<UserResponse>('GET', '/api/auth/me')).user,

    updateProfile: async (patch) =>
      (await request<UserResponse>('PATCH', '/api/profile', patch)).user,

    searchRestaurants: (params) =>
      request<SearchResponse>('GET', `/api/restaurants${buildQuery(params)}`),

    getRestaurant: async (restaurantId) =>
      (
        await request<{ restaurant: Restaurant }>(
          'GET',
          `/api/restaurants/${encodeURIComponent(restaurantId)}`,
        )
      ).restaurant,

    getMenu: (restaurantId, params) =>
      request<MenuResponse>(
        'GET',
        `/api/restaurants/${encodeURIComponent(restaurantId)}/menu${buildQuery(params)}`,
      ),

    getCart: async () => (await request<CartResponse>('GET', '/api/cart')).cart,

    addCartItem: async (payload) =>
      (await request<CartResponse>('POST', '/api/cart/items', payload)).cart,

    updateCartItem: async (itemId, quantity) =>
      (
        await request<CartResponse>(
          'PATCH',
          `/api/cart/items/${encodeURIComponent(itemId)}`,
          { quantity },
        )
      ).cart,

    removeCartItem: async (itemId) =>
      (
        await request<CartResponse>(
          'DELETE',
          `/api/cart/items/${encodeURIComponent(itemId)}`,
        )
      ).cart,

    clearCart: async () => (await request<CartResponse>('DELETE', '/api/cart')).cart,

    previewOrder: () => request<Preview>('POST', '/api/cart/preview', {}),

    placeOrder: async (confirmationId, confirmOverBudget = false) =>
      (
        await request<OrderResponse>('POST', '/api/orders', {
          confirmation_id: confirmationId,
          confirm_over_budget: confirmOverBudget,
        })
      ).order,

    listOrders: (params) => request<OrdersResponse>('GET', `/api/orders${buildQuery(params)}`),

    getOrder: async (orderId) =>
      (await request<OrderResponse>('GET', `/api/orders/${encodeURIComponent(orderId)}`)).order,

    cancelOrder: async (orderId) =>
      (
        await request<OrderResponse>(
          'POST',
          `/api/orders/${encodeURIComponent(orderId)}/cancel`,
        )
      ).order,

    streamOrderEvents: (orderId, onEvent, signal) =>
      streamSSE<OrderStreamEvent>(
        `/api/orders/${encodeURIComponent(orderId)}/events`,
        { method: 'GET', signal },
        (event) => onEvent(event as unknown as OrderStreamEvent),
        signal,
      ),

    streamChat: (payload, onEvent, signal) =>
      streamSSE<ChatStreamEvent>(
        '/api/chat/stream',
        { method: 'POST', body: payload, signal },
        (event) => onEvent(event as unknown as ChatStreamEvent),
        signal,
      ),

    listChatSessions: () => request<ChatSessionsResponse>('GET', '/api/chat/sessions'),

    getChatSession: (sessionId) =>
      request<ChatSession>('GET', `/api/chat/sessions/${encodeURIComponent(sessionId)}`),

    deleteChatSession: (sessionId) =>
      request<{ deleted: boolean }>('DELETE', `/api/chat/sessions/${encodeURIComponent(sessionId)}`),
  }
}
