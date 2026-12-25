import type {
  Cart,
  CartItem,
  CartRestaurant,
  ChatMessage,
  ChatSession,
  ChatSessionSummary,
  Dish,
  MenuResponse,
  Order,
  OrderItem,
  OrderState,
  Preview,
  Restaurant,
  SearchResponse,
  SSEEventMap,
  User,
  UserContext,
} from '../types/contract'

const futureIso = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()

export const mockVegUser: User = {
  id: '10000000-0000-4000-8000-000000000001',
  email: 'demo.veg@twiggy.test',
  name: 'Demo Veg',
  phone: null,
  address: '12 MG Road, Bengaluru',
  city: 'Bengaluru',
  lat: 12.9716,
  lng: 77.5946,
  diet: 'veg',
  allergens: ['peanut'],
  budget: 500,
  is_eval: false,
  created_at: '2026-12-21T10:00:00.000Z',
}

export const mockNonVegUser: User = {
  id: '10000000-0000-4000-8000-000000000002',
  email: 'demo.nonveg@twiggy.test',
  name: 'Demo Non-veg',
  phone: null,
  address: 'Marine Drive, Mumbai',
  city: 'Mumbai',
  lat: 19.076,
  lng: 72.8777,
  diet: 'nonveg',
  allergens: [],
  budget: 800,
  is_eval: false,
  created_at: '2026-12-21T10:00:00.000Z',
}

export const mockUsers: User[] = [mockVegUser, mockNonVegUser]

export const mockUserContext: UserContext = {
  city: 'Bengaluru',
  diet: 'veg',
  allergens: ['peanut'],
  lat: 12.9716,
  lng: 77.5946,
}

export const mockNonVegUserContext: UserContext = {
  city: 'Mumbai',
  diet: 'nonveg',
  allergens: [],
  lat: 19.076,
  lng: 72.8777,
}

export const mockD0001: Dish = {
  id: 'D0001',
  restaurant_id: 'R001',
  name: 'Mysore Masala Dosa',
  veg_type: 'veg',
  jain_friendly: false,
  spice_level: 4,
  allergens: [],
  price: 343,
  prep_minutes: 10,
  rating: 4.1,
  is_compatible: true,
  incompatibility_reasons: [],
  eta_minutes: 36,
}

export const mockD0002: Dish = {
  id: 'D0002',
  restaurant_id: 'R001',
  name: 'Chettinad Chicken',
  veg_type: 'nonveg',
  jain_friendly: false,
  spice_level: 4,
  allergens: [],
  price: 286,
  prep_minutes: 18,
  rating: 3.3,
  is_compatible: false,
  incompatibility_reasons: ['diet:non_veg'],
  eta_minutes: 44,
}

export const mockD0003: Dish = {
  id: 'D0003',
  restaurant_id: 'R001',
  name: 'Rava Upma',
  veg_type: 'veg',
  jain_friendly: true,
  spice_level: 1,
  allergens: ['gluten', 'tree_nut'],
  price: 343,
  prep_minutes: 10,
  rating: 4.6,
  is_compatible: true,
  incompatibility_reasons: [],
  eta_minutes: 36,
}

export const mockD0010: Dish = {
  id: 'D0010',
  restaurant_id: 'R001',
  name: 'Lemon Rice (Regular)',
  veg_type: 'veg',
  jain_friendly: true,
  spice_level: 2,
  allergens: ['peanut'],
  price: 228,
  prep_minutes: 25,
  rating: 3.9,
  is_compatible: false,
  incompatibility_reasons: ['allergen:peanut'],
  eta_minutes: 51,
}

export const mockD0301: Dish = {
  id: 'D0301',
  restaurant_id: 'R013',
  name: 'Dabeli',
  veg_type: 'veg',
  jain_friendly: false,
  spice_level: 2,
  allergens: ['peanut', 'gluten'],
  price: 136,
  prep_minutes: 12,
  rating: 4.4,
  is_compatible: false,
  incompatibility_reasons: ['allergen:peanut'],
  eta_minutes: 42,
}

export const mockD1005: Dish = {
  id: 'D1005',
  restaurant_id: 'R041',
  name: 'Paneer Butter Masala',
  veg_type: 'veg',
  jain_friendly: true,
  spice_level: 1,
  allergens: ['dairy'],
  price: 228,
  prep_minutes: 30,
  rating: 4.4,
  is_compatible: true,
  incompatibility_reasons: [],
  eta_minutes: 55,
}

export const mockRestaurantR001: Restaurant = {
  id: 'R001',
  name: 'Chaat Hub 1',
  city: 'Bengaluru',
  cuisine: 'South Indian',
  description: 'South Indian favourites in Bengaluru, cooked fresh.',
  rating: 4.7,
  price_band: 2,
  open_hours: '10:00-23:00',
  is_open: true,
  accepting_orders: true,
  lat: 13.04221,
  lng: 77.61355,
  distance_km: 8.12,
  prep_minutes: 10,
  travel_minutes: 26,
  eta_minutes: 36,
  matching_dishes: [mockD0001, mockD0003],
}

export const mockRestaurantR013: Restaurant = {
  id: 'R013',
  name: 'Spice Junction 13',
  city: 'Bengaluru',
  cuisine: 'Street Food',
  description: 'Street Food favourites in Bengaluru, cooked fresh.',
  rating: 3.6,
  price_band: 3,
  open_hours: '10:00-23:00',
  is_open: false,
  accepting_orders: false,
  lat: 12.91177,
  lng: 77.5361,
  distance_km: 9.49,
  prep_minutes: 12,
  travel_minutes: 30,
  eta_minutes: 42,
  matching_dishes: [],
}

export const mockRestaurantR041: Restaurant = {
  id: 'R041',
  name: 'Dosa House 41',
  city: 'Pune',
  cuisine: 'North Indian',
  description: 'North Indian favourites in Pune, cooked fresh.',
  rating: 3.7,
  price_band: 2,
  open_hours: '10:00-23:00',
  is_open: true,
  accepting_orders: true,
  lat: 18.46212,
  lng: 73.93884,
  distance_km: 9.2,
  prep_minutes: 30,
  travel_minutes: 25,
  eta_minutes: 55,
  matching_dishes: [mockD1005],
}

export const mockRestaurantR023: Restaurant = {
  id: 'R023',
  name: 'Chaat Point 23',
  city: 'Pune',
  cuisine: 'Desserts',
  description: 'Desserts favourites in Pune, cooked fresh.',
  rating: 4.6,
  price_band: 1,
  open_hours: '10:00-23:00',
  is_open: true,
  accepting_orders: true,
  lat: 18.52841,
  lng: 73.93006,
  distance_km: 6.1,
  prep_minutes: 15,
  travel_minutes: 18,
  eta_minutes: 33,
  matching_dishes: [],
}

export const mockRestaurants: Restaurant[] = [
  mockRestaurantR001,
  mockRestaurantR013,
  mockRestaurantR041,
  mockRestaurantR023,
]

export const mockRestaurantsById: Record<string, Restaurant> = {
  R001: mockRestaurantR001,
  R013: mockRestaurantR013,
  R041: mockRestaurantR041,
  R023: mockRestaurantR023,
}

export const mockCartRestaurantR001: CartRestaurant = {
  id: 'R001',
  name: 'Chaat Hub 1',
  city: 'Bengaluru',
  cuisine: 'South Indian',
  is_open: true,
  accepting_orders: true,
}

export const mockCartRestaurantR041: CartRestaurant = {
  id: 'R041',
  name: 'Dosa House 41',
  city: 'Pune',
  cuisine: 'North Indian',
  is_open: true,
  accepting_orders: true,
}

export const mockCartItemD0001Qty2: CartItem = {
  item_id: '20000000-0000-4000-8000-000000000001',
  dish_id: 'D0001',
  name: 'Mysore Masala Dosa',
  veg_type: 'veg',
  jain_friendly: false,
  spice_level: 4,
  allergens: [],
  unit_price: 343,
  quantity: 2,
  line_total: 686,
  prep_minutes: 10,
  is_compatible: true,
  incompatibility_reasons: [],
}

export const mockCartItemD1005Qty10: CartItem = {
  item_id: '20000000-0000-4000-8000-000000000002',
  dish_id: 'D1005',
  name: 'Paneer Butter Masala',
  veg_type: 'veg',
  jain_friendly: true,
  spice_level: 1,
  allergens: ['dairy'],
  unit_price: 228,
  quantity: 10,
  line_total: 2280,
  prep_minutes: 30,
  is_compatible: true,
  incompatibility_reasons: [],
}

export const mockEmptyCart: Cart = {
  cart_id: '30000000-0000-4000-8000-000000000000',
  restaurant: null,
  items: [],
  item_count: 0,
  subtotal: 0,
  delivery_fee: 0,
  total: 0,
  prep_minutes: 0,
  travel_minutes: 0,
  eta_minutes: null,
  warnings: [],
}

export const mockFilledCart: Cart = {
  cart_id: '30000000-0000-4000-8000-000000000001',
  restaurant: mockCartRestaurantR001,
  items: [mockCartItemD0001Qty2],
  item_count: 2,
  subtotal: 686,
  delivery_fee: 0,
  total: 686,
  prep_minutes: 10,
  travel_minutes: 26,
  eta_minutes: 36,
  warnings: [],
}

export const mockOverBudgetCart: Cart = {
  cart_id: '30000000-0000-4000-8000-000000000002',
  restaurant: mockCartRestaurantR041,
  items: [mockCartItemD1005Qty10],
  item_count: 10,
  subtotal: 2280,
  delivery_fee: 0,
  total: 2280,
  prep_minutes: 30,
  travel_minutes: 25,
  eta_minutes: 55,
  warnings: [],
}

export const mockCartsById: Record<string, Cart> = {
  empty: mockEmptyCart,
  filled: mockFilledCart,
  'over-budget': mockOverBudgetCart,
}

export const mockSearchResponse: SearchResponse = {
  restaurants: [mockRestaurantR001],
  total: 1,
  user_context: mockUserContext,
}

export const mockMenuR001: MenuResponse = {
  restaurant: mockRestaurantR001,
  dishes: [mockD0001, mockD0002, mockD0003, mockD0010],
  total_dishes: 4,
  compatible_count: 2,
  user_context: mockUserContext,
}

export const mockMenuR013: MenuResponse = {
  restaurant: mockRestaurantR013,
  dishes: [mockD0301],
  total_dishes: 1,
  compatible_count: 0,
  user_context: mockUserContext,
}

export const mockMenuR041: MenuResponse = {
  restaurant: mockRestaurantR041,
  dishes: [mockD1005],
  total_dishes: 1,
  compatible_count: 1,
  user_context: mockUserContext,
}

export const mockMenuR023: MenuResponse = {
  restaurant: mockRestaurantR023,
  dishes: [],
  total_dishes: 0,
  compatible_count: 0,
  user_context: mockUserContext,
}

export const mockMenusByRestaurantId: Record<string, MenuResponse> = {
  R001: mockMenuR001,
  R013: mockMenuR013,
  R041: mockMenuR041,
  R023: mockMenuR023,
}

export const mockPreview: Preview = {
  confirmation_id: '40000000-0000-4000-8000-000000000001',
  expires_at: futureIso(10),
  expires_in_seconds: 600,
  restaurant: mockCartRestaurantR001,
  items: [mockCartItemD0001Qty2],
  item_count: 2,
  subtotal: 686,
  delivery_fee: 0,
  total: 686,
  prep_minutes: 10,
  travel_minutes: 26,
  eta_minutes: 36,
  requires_extra_confirmation: false,
  over_budget_threshold: 2000,
  delivery_address: mockVegUser.address,
  warnings: [],
}

export const mockOverBudgetPreview: Preview = {
  confirmation_id: '40000000-0000-4000-8000-000000000002',
  expires_at: futureIso(10),
  expires_in_seconds: 600,
  restaurant: mockCartRestaurantR041,
  items: [mockCartItemD1005Qty10],
  item_count: 10,
  subtotal: 2280,
  delivery_fee: 0,
  total: 2280,
  prep_minutes: 30,
  travel_minutes: 25,
  eta_minutes: 55,
  requires_extra_confirmation: true,
  over_budget_threshold: 2000,
  delivery_address: mockVegUser.address,
  warnings: [],
}

export const mockPreviewsById: Record<string, Preview> = {
  normal: mockPreview,
  'over-budget': mockOverBudgetPreview,
}

const ORDER_ID = '50000000-0000-4000-8000-000000000001'
const OVER_BUDGET_ORDER_ID = '50000000-0000-4000-8000-000000000002'
const PLACED_AT = '2026-12-22T10:00:00.000Z'
const ACCEPTED_AT = '2026-12-22T10:00:15.000Z'
const PREPARING_AT = '2026-12-22T10:00:30.000Z'
const OUT_FOR_DELIVERY_AT = '2026-12-22T10:00:50.000Z'
const DELIVERED_AT = '2026-12-22T10:01:20.000Z'
const CANCELLED_AT = '2026-12-22T10:00:25.000Z'

const baseOrderItem: OrderItem = {
  dish_id: 'D0001',
  name: 'Mysore Masala Dosa',
  veg_type: 'veg',
  jain_friendly: false,
  spice_level: 4,
  allergens: [],
  quantity: 2,
  unit_price: 343,
  line_total: 686,
  prep_minutes: 10,
}

const overBudgetOrderItem: OrderItem = {
  dish_id: 'D1005',
  name: 'Paneer Butter Masala',
  veg_type: 'veg',
  jain_friendly: true,
  spice_level: 1,
  allergens: ['dairy'],
  quantity: 10,
  unit_price: 228,
  line_total: 2280,
  prep_minutes: 30,
}

function buildTimeline() {
  return [
    { status: 'PLACED' as const, at: PLACED_AT },
    { status: 'ACCEPTED' as const, at: ACCEPTED_AT },
    { status: 'PREPARING' as const, at: PREPARING_AT },
    { status: 'OUT_FOR_DELIVERY' as const, at: OUT_FOR_DELIVERY_AT },
    { status: 'DELIVERED' as const, at: DELIVERED_AT },
  ]
}

const NEXT_BY_STATUS: Record<OrderState, { next: OrderState | null; at: string | null }> = {
  PLACED: { next: 'ACCEPTED', at: ACCEPTED_AT },
  ACCEPTED: { next: 'PREPARING', at: PREPARING_AT },
  PREPARING: { next: 'OUT_FOR_DELIVERY', at: OUT_FOR_DELIVERY_AT },
  OUT_FOR_DELIVERY: { next: 'DELIVERED', at: DELIVERED_AT },
  DELIVERED: { next: null, at: null },
  CANCELLED: { next: null, at: null },
}

export function buildMockOrder(status: OrderState, overrides: Partial<Order> = {}): Order {
  const next = NEXT_BY_STATUS[status]
  const cancelled = status === 'CANCELLED'
  return {
    id: ORDER_ID,
    restaurant: {
      id: 'R001',
      name: 'Chaat Hub 1',
      city: 'Bengaluru',
      cuisine: 'South Indian',
    },
    status,
    placed_at: PLACED_AT,
    eta_minutes: 36,
    prep_minutes: 10,
    travel_minutes: 26,
    cancelled_at: cancelled ? CANCELLED_AT : null,
    can_cancel: status === 'PLACED' || status === 'ACCEPTED',
    next_status: next.next,
    next_transition_at: next.at,
    timeline: buildTimeline(),
    items: [baseOrderItem],
    item_count: 2,
    subtotal: 686,
    delivery_fee: 0,
    total: 686,
    delivery_address: mockVegUser.address,
    over_budget_acknowledged: false,
    confirmation_id: mockPreview.confirmation_id,
    ...overrides,
  }
}

export const mockPlacedOrder = buildMockOrder('PLACED')
export const mockAcceptedOrder = buildMockOrder('ACCEPTED')
export const mockPreparingOrder = buildMockOrder('PREPARING')
export const mockOutForDeliveryOrder = buildMockOrder('OUT_FOR_DELIVERY')
export const mockDeliveredOrder = buildMockOrder('DELIVERED')
export const mockCancelledOrder = buildMockOrder('CANCELLED')

export const mockOrders: Order[] = [
  mockPlacedOrder,
  mockAcceptedOrder,
  mockPreparingOrder,
  mockOutForDeliveryOrder,
  mockDeliveredOrder,
  mockCancelledOrder,
]

export const mockOrdersByStatus: Record<OrderState, Order> = {
  PLACED: mockPlacedOrder,
  ACCEPTED: mockAcceptedOrder,
  PREPARING: mockPreparingOrder,
  OUT_FOR_DELIVERY: mockOutForDeliveryOrder,
  DELIVERED: mockDeliveredOrder,
  CANCELLED: mockCancelledOrder,
}

export const mockOverBudgetPlacedOrder: Order = buildMockOrder('PLACED', {
  id: OVER_BUDGET_ORDER_ID,
  restaurant: {
    id: 'R041',
    name: 'Dosa House 41',
    city: 'Pune',
    cuisine: 'North Indian',
  },
  items: [overBudgetOrderItem],
  item_count: 10,
  subtotal: 2280,
  total: 2280,
  prep_minutes: 30,
  travel_minutes: 25,
  eta_minutes: 55,
  over_budget_acknowledged: true,
  confirmation_id: mockOverBudgetPreview.confirmation_id,
})

export type OrderStatusSnapshot = SSEEventMap['order_status']

export const mockOrderStatusSnapshots: OrderStatusSnapshot[] = [
  {
    order: mockPlacedOrder,
    is_terminal: false,
    next_transition_at: mockPlacedOrder.next_transition_at,
  },
  {
    order: mockAcceptedOrder,
    is_terminal: false,
    next_transition_at: mockAcceptedOrder.next_transition_at,
  },
  {
    order: mockPreparingOrder,
    is_terminal: false,
    next_transition_at: mockPreparingOrder.next_transition_at,
  },
  {
    order: mockOutForDeliveryOrder,
    is_terminal: false,
    next_transition_at: mockOutForDeliveryOrder.next_transition_at,
  },
  {
    order: mockDeliveredOrder,
    is_terminal: true,
    next_transition_at: null,
  },
]

export const mockChatSessionId = 's0000000-0000-4000-8000-000000000001'

export const mockChatMessages: ChatMessage[] = [
  {
    id: 'm0000000-0000-4000-8000-000000000001',
    role: 'user',
    content: 'order something spicy under 300',
    tool_calls: [],
    created_at: '2026-12-22T09:55:00.000Z',
  },
  {
    id: 'm0000000-0000-4000-8000-000000000002',
    role: 'assistant',
    content: 'I found Mysore Masala Dosa from Chaat Hub 1 for Rs 343.',
    tool_calls: [
      {
        call_id: 'call_mock_search_1',
        name: 'search_restaurants',
        arguments: { veg: true, min_spice_level: 3, max_price: 300, max_eta_minutes: 30 },
        ok: true,
        duration_ms: 140,
        result_summary: '1 restaurants found',
      },
    ],
    created_at: '2026-12-22T09:55:02.000Z',
  },
]

export const mockChatSessionSummary: ChatSessionSummary = {
  session_id: mockChatSessionId,
  title: 'Spicy under 300',
  pending_action: null,
  created_at: '2026-12-22T09:55:00.000Z',
  updated_at: '2026-12-22T09:55:02.000Z',
}

export const mockChatSessions: ChatSessionSummary[] = [mockChatSessionSummary]

export const mockChatSession: ChatSession = {
  ...mockChatSessionSummary,
  messages: mockChatMessages,
}

export const mockHealth = {
  status: 'ok',
  db: 'ok',
  version: 'mock',
  time: '2026-12-22T10:00:00.000Z',
}
