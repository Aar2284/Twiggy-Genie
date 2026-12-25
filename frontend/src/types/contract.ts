export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg'
export type VegType = 'veg' | 'egg' | 'nonveg'
export type OrderState =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'

export interface ApiErrorShape {
  error: { code: string; message: string; details?: Record<string, unknown> }
}

export interface User {
  id: string
  email: string
  name: string
  phone: string | null
  address: string
  city: string
  lat: number
  lng: number
  diet: Diet
  allergens: string[]
  budget: number
  is_eval: boolean
  created_at: string
}

export interface AuthResponse {
  token: string
  token_type: string
  user: User
}

export interface UserResponse {
  user: User
}

export interface SignupRequest {
  email: string
  password: string
  name: string
  phone?: string | null
  address: string
  city: string
  diet: Diet
  allergens?: string[]
  budget?: number
  lat?: number | null
  lng?: number | null
}

export interface ProfilePatch {
  name?: string
  phone?: string | null
  address?: string
  city?: string
  lat?: number
  lng?: number
  diet?: Diet
  allergens?: string[]
  budget?: number
}

export interface UserContext {
  city: string
  diet: Diet
  allergens: string[]
  lat: number
  lng: number
}

export interface Dish {
  id: string
  restaurant_id: string
  name: string
  veg_type: VegType
  jain_friendly: boolean
  spice_level: number
  allergens: string[]
  price: number
  prep_minutes: number
  rating: number
  is_compatible: boolean
  incompatibility_reasons: string[]
  eta_minutes: number
}

export interface Restaurant {
  id: string
  name: string
  city: string
  cuisine: string
  description: string
  rating: number
  price_band: number
  open_hours: string
  is_open: boolean
  accepting_orders: boolean
  lat: number
  lng: number
  distance_km: number
  prep_minutes: number
  travel_minutes: number
  eta_minutes: number
  matching_dishes: Dish[]
}

export interface SearchResponse {
  restaurants: Restaurant[]
  total: number
  user_context: UserContext
}

export interface MenuResponse {
  restaurant: Restaurant
  dishes: Dish[]
  total_dishes: number
  compatible_count: number
  user_context: UserContext
}

export interface CartRestaurant {
  id: string
  name: string
  city: string
  cuisine: string
  is_open: boolean
  accepting_orders: boolean
}

export interface CartItem {
  item_id: string
  dish_id: string
  name: string
  veg_type: VegType
  jain_friendly: boolean
  spice_level: number
  allergens: string[]
  unit_price: number
  quantity: number
  line_total: number
  prep_minutes: number
  is_compatible: boolean
  incompatibility_reasons: string[]
}

export interface CartWarning {
  code: string
  message: string
}

export interface Cart {
  cart_id: string
  restaurant: CartRestaurant | null
  items: CartItem[]
  item_count: number
  subtotal: number
  delivery_fee: number
  total: number
  prep_minutes: number
  travel_minutes: number
  eta_minutes: number | null
  warnings: CartWarning[]
}

export interface CartResponse {
  cart: Cart
}

export interface AddCartItemRequest {
  dish_id: string
  quantity?: number
  mode?: 'add' | 'set' | 'remove'
  replace_cart?: boolean
}

export interface Preview {
  confirmation_id: string
  expires_at: string
  expires_in_seconds: number
  restaurant: CartRestaurant
  items: CartItem[]
  item_count: number
  subtotal: number
  delivery_fee: number
  total: number
  prep_minutes: number
  travel_minutes: number
  eta_minutes: number
  requires_extra_confirmation: boolean
  over_budget_threshold: number
  delivery_address: string
  warnings: CartWarning[]
}

export interface OrderRestaurant {
  id: string
  name: string
  city: string
  cuisine: string
}

export interface OrderItem {
  dish_id: string
  name: string
  veg_type: VegType
  jain_friendly: boolean
  spice_level: number
  allergens: string[]
  quantity: number
  unit_price: number
  line_total: number
  prep_minutes: number
}

export interface TimelineStage {
  status: OrderState
  at: string
}

export interface Order {
  id: string
  restaurant: OrderRestaurant
  status: OrderState
  placed_at: string
  eta_minutes: number
  prep_minutes: number
  travel_minutes: number
  cancelled_at: string | null
  can_cancel: boolean
  next_status: OrderState | null
  next_transition_at: string | null
  timeline: TimelineStage[]
  items: OrderItem[]
  item_count: number
  subtotal: number
  delivery_fee: number
  total: number
  delivery_address: string
  over_budget_acknowledged: boolean
  confirmation_id: string
}

export interface OrderResponse {
  order: Order
}

export interface OrdersResponse {
  orders: Order[]
  total: number
}

export interface ChatRequest {
  session_id?: string | null
  message: string
}

export type PendingAction =
  | null
  | { type: 'clarification' }
  | {
      type: 'preview_confirmation'
      confirmation_id: string
      requires_extra_confirmation: boolean
      total: number
    }
  | {
      type: 'cart_replace_confirmation'
      dish_id: string | null
      quantity: number | null
      mode?: string
      cart_item_count?: number
      current_restaurant_id?: string | null
      current_restaurant_name?: string | null
      source?: string
    }

export interface ToolCallTrace {
  call_id: string
  name: string
  arguments: Record<string, unknown>
  ok: boolean
  duration_ms: number
  result_summary?: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  tool_calls: ToolCallTrace[]
  created_at: string
}

export interface ChatSessionSummary {
  session_id: string
  title: string
  pending_action: PendingAction
  created_at: string
  updated_at: string
}

export interface ChatSession extends ChatSessionSummary {
  messages: ChatMessage[]
}

export interface ChatSessionsResponse {
  sessions: ChatSessionSummary[]
}

export interface UsageInfo {
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  cost_usd: number
}

export interface SSEEventMap {
  meta: { session_id: string; message_id: string; model: string }
  token: { delta: string }
  tool_call: { call_id: string; name: string; arguments: Record<string, unknown> }
  tool_result: {
    call_id: string
    name: string
    ok: boolean
    duration_ms: number
    result: Record<string, unknown>
  }
  cart: Cart
  preview: Preview
  clarification: { question: string; options: string[] }
  order: Order
  error: ApiErrorShape
  done: {
    session_id: string
    message_id: string
    pending_action: PendingAction
    usage: UsageInfo
  }
  order_status: { order: Order; is_terminal: boolean; next_transition_at: string | null }
}

export type SSEEventName = keyof SSEEventMap

export type ChatStreamEventName = Exclude<SSEEventName, 'order_status'>

export type ChatStreamEvent = {
  [K in ChatStreamEventName]: { event: K; data: SSEEventMap[K] }
}[ChatStreamEventName]

export type OrderStreamEvent =
  | { event: 'order_status'; data: SSEEventMap['order_status'] }
  | { event: 'done'; data: { order_id: string; status: 'DELIVERED' | 'CANCELLED' } }
