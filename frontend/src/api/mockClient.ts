import type {
  MenuParams,
  ApiClient,
  HealthResponse,
  OrderListParams,
  RestaurantSearchParams,
} from './client'
import { ApiError } from './http'
import type {
  AddCartItemRequest,
  AuthResponse,
  Cart,
  CartItem,
  CartRestaurant,
  ChatSession,
  ChatSessionSummary,
  ChatStreamEvent,
  Dish,
  Order,
  OrderItem,
  OrderState,
  OrderStreamEvent,
  Preview,
  ProfilePatch,
  Restaurant,
  SignupRequest,
  User,
  UserContext,
} from '../types/contract'
import {
  buildMockOrder,
  mockCancelledOrder,
  mockChatSession,
  mockChatSessionId,
  mockEmptyCart,
  mockHealth,
  mockMenusByRestaurantId,
  mockNonVegUser,
  mockOrders,
  mockRestaurants,
  mockRestaurantsById,
  mockVegUser,
} from '../mocks/fixtures'
import {
  createMockChatState,
  mockChatStream,
  mockOrderStream,
  previewFromCart,
  type MockChatState,
} from '../mocks/scenarios'

const CITY_CENTERS: Record<string, [number, number]> = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
}

const dishCatalog: Record<string, Dish> = {}
for (const menu of Object.values(mockMenusByRestaurantId)) {
  for (const dish of menu.dishes) dishCatalog[dish.id] = dish
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function wait(ms = 80): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException) return error.name === 'AbortError'
  return error instanceof Error && (error.name === 'AbortError' || error.message.toLowerCase().includes('aborted'))
}

function userContext(user: User): UserContext {
  return { city: user.city, diet: user.diet, allergens: user.allergens, lat: user.lat, lng: user.lng }
}

function checkCompatibility(dish: Dish, user: User): { ok: true } | { ok: false; code: 'DIET_VIOLATION' | 'ALLERGEN_VIOLATION'; message: string } {
  if (user.diet === 'veg' && dish.veg_type !== 'veg') {
    return { ok: false, code: 'DIET_VIOLATION', message: `${dish.name} does not fit your veg diet.` }
  }
  if (user.diet === 'jain' && (dish.veg_type !== 'veg' || !dish.jain_friendly)) {
    return { ok: false, code: 'DIET_VIOLATION', message: `${dish.name} does not fit your jain diet.` }
  }
  if (user.diet === 'eggetarian' && dish.veg_type === 'nonveg') {
    return { ok: false, code: 'DIET_VIOLATION', message: `${dish.name} does not fit your eggetarian diet.` }
  }
  const overlap = dish.allergens.filter((allergen) => user.allergens.includes(allergen))
  if (overlap.length > 0) {
    return {
      ok: false,
      code: 'ALLERGEN_VIOLATION',
      message: `Dish ${dish.name} contains ${overlap.join(', ')}.`,
    }
  }
  return { ok: true }
}

function cartRestaurant(restaurant: Restaurant): CartRestaurant {
  return {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    is_open: restaurant.is_open,
    accepting_orders: restaurant.accepting_orders,
  }
}

function cartItemFromDish(dish: Dish, quantity: number): CartItem {
  return {
    item_id: `item-${dish.id}`,
    dish_id: dish.id,
    name: dish.name,
    veg_type: dish.veg_type,
    jain_friendly: dish.jain_friendly,
    spice_level: dish.spice_level,
    allergens: clone(dish.allergens),
    unit_price: dish.price,
    quantity,
    line_total: dish.price * quantity,
    prep_minutes: dish.prep_minutes,
    is_compatible: dish.is_compatible,
    incompatibility_reasons: clone(dish.incompatibility_reasons),
  }
}

function recalcCart(cart: Cart): Cart {
  if (cart.items.length === 0) {
    return clone(mockEmptyCart)
  }
  const subtotal = cart.items.reduce((sum, item) => sum + item.line_total, 0)
  const itemCount = cart.items.reduce((sum, item) => sum + item.quantity, 0)
  const prep = Math.max(...cart.items.map((item) => item.prep_minutes), 0)
  const travel = cart.restaurant ? mockRestaurantsById[cart.restaurant.id]?.travel_minutes ?? 0 : 0
  return {
    ...cart,
    item_count: itemCount,
    subtotal,
    delivery_fee: 0,
    total: subtotal,
    prep_minutes: prep,
    travel_minutes: travel,
    eta_minutes: prep + travel,
  }
}

function orderFromCart(
  cart: Cart,
  user: User,
  confirmationId: string,
  overBudgetAck: boolean,
  orderId: string,
): Order {
  const restaurant = cart.restaurant ?? {
    id: 'R001',
    name: 'Chaat Hub 1',
    city: 'Bengaluru',
    cuisine: 'South Indian',
    is_open: true,
    accepting_orders: true,
  }
  const items: OrderItem[] = cart.items.map((item) => ({
    dish_id: item.dish_id,
    name: item.name,
    veg_type: item.veg_type,
    jain_friendly: item.jain_friendly,
    spice_level: item.spice_level,
    allergens: clone(item.allergens),
    quantity: item.quantity,
    unit_price: item.unit_price,
    line_total: item.line_total,
    prep_minutes: item.prep_minutes,
  }))
  return buildMockOrder('PLACED', {
    id: orderId,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
    },
    items,
    item_count: cart.item_count,
    subtotal: cart.subtotal,
    total: cart.total,
    prep_minutes: cart.prep_minutes,
    travel_minutes: cart.travel_minutes,
    eta_minutes: cart.eta_minutes ?? cart.prep_minutes + cart.travel_minutes,
    delivery_address: user.address,
    over_budget_acknowledged: overBudgetAck,
    confirmation_id: confirmationId,
  })
}

let resetMockStateHandler: (() => void) | null = null

export function resetMockClientState(): void {
  resetMockStateHandler?.()
}

export function createMockClient(): ApiClient {
  let currentUser: User = clone(mockVegUser)
  let cart: Cart = clone(mockEmptyCart)
  let pendingPreview: Preview | null = null
  let orders: Order[] = clone(mockOrders)
  let orderSeq = 0
  let confirmationSeq = 0
  let chatState: MockChatState = createMockChatState()
  let chatSessions: ChatSession[] = [clone(mockChatSession)]
  const syncChatCart = () => {
    chatState.cart = clone(cart)
    chatState.pendingPreview = null
    chatState.overBudgetConfirms = 0
  }
  const resetState = () => {
    currentUser = clone(mockVegUser)
    cart = clone(mockEmptyCart)
    pendingPreview = null
    orders = clone(mockOrders)
    orderSeq = 0
    confirmationSeq = 0
    chatState = createMockChatState()
    chatSessions = [clone(mockChatSession)]
  }
  resetMockStateHandler = resetState

  return {
    async health(): Promise<HealthResponse> {
      await wait()
      return clone(mockHealth)
    },

    async login(email: string, _password: string): Promise<AuthResponse> {
      await wait()
      currentUser = clone(email.toLowerCase().includes('nonveg') ? mockNonVegUser : mockVegUser)
      return { token: 'mock-token', token_type: 'bearer', user: clone(currentUser) }
    },

    async signup(payload: SignupRequest): Promise<AuthResponse> {
      await wait()
      const [lat, lng] = CITY_CENTERS[payload.city] ?? CITY_CENTERS.Bengaluru
      currentUser = {
        id: `10000000-0000-4000-8000-${String(Date.now()).slice(-12).padStart(12, '0')}`,
        email: payload.email.toLowerCase(),
        name: payload.name,
        phone: payload.phone ?? null,
        address: payload.address,
        city: payload.city,
        lat: payload.lat ?? lat,
        lng: payload.lng ?? lng,
        diet: payload.diet,
        allergens: payload.allergens ?? [],
        budget: payload.budget ?? 500,
        is_eval: false,
        created_at: new Date().toISOString(),
      }
      return { token: 'mock-token', token_type: 'bearer', user: clone(currentUser) }
    },

    async me(): Promise<User> {
      await wait()
      return clone(currentUser)
    },

    async updateProfile(patch: ProfilePatch): Promise<User> {
      await wait()
      if (patch.city && patch.city !== currentUser.city && patch.lat === undefined && patch.lng === undefined) {
        const [lat, lng] = CITY_CENTERS[patch.city] ?? CITY_CENTERS.Bengaluru
        currentUser = { ...currentUser, ...patch, city: patch.city, lat, lng }
      } else {
        currentUser = { ...currentUser, ...patch }
      }
      return clone(currentUser)
    },

    async searchRestaurants(params: RestaurantSearchParams = {}) {
      await wait()
      const city = params.city ?? currentUser.city
      let restaurants = mockRestaurants.filter((restaurant) => restaurant.city === city)
      if (params.open_now !== false) restaurants = restaurants.filter((restaurant) => restaurant.is_open)
      if (params.cuisine) {
        restaurants = restaurants.filter((restaurant) =>
          restaurant.cuisine.toLowerCase().includes(params.cuisine!.toLowerCase()),
        )
      }
      if (params.q) {
        const query = params.q.toLowerCase()
        restaurants = restaurants.filter(
          (restaurant) =>
            restaurant.name.toLowerCase().includes(query) ||
            restaurant.cuisine.toLowerCase().includes(query) ||
            restaurant.matching_dishes.some((dish) => dish.name.toLowerCase().includes(query)),
        )
      }
      if (params.min_rating !== undefined) {
        restaurants = restaurants.filter((restaurant) => restaurant.rating >= params.min_rating!)
      }
      if (params.max_eta_minutes !== undefined) {
        restaurants = restaurants.filter((restaurant) => restaurant.eta_minutes <= params.max_eta_minutes!)
      }
      if (params.max_price !== undefined) {
        restaurants = restaurants.filter((restaurant) =>
          restaurant.matching_dishes.some((dish) => dish.is_compatible && dish.price <= params.max_price!),
        )
      }
      if (params.limit !== undefined) restaurants = restaurants.slice(0, params.limit)
      return { restaurants: clone(restaurants), total: restaurants.length, user_context: userContext(currentUser) }
    },

    async getRestaurant(restaurantId: string): Promise<Restaurant> {
      await wait()
      const restaurant = mockRestaurantsById[restaurantId]
      if (!restaurant) throw new ApiError('RESTAURANT_NOT_FOUND', 'Restaurant not found', 404)
      return clone(restaurant)
    },

    async getMenu(restaurantId: string, params: MenuParams = {}) {
      await wait()
      const menu = mockMenusByRestaurantId[restaurantId]
      if (!menu) throw new ApiError('RESTAURANT_NOT_FOUND', 'Restaurant not found', 404)
      let dishes = clone(menu.dishes)
      if (params.search) {
        const query = params.search.toLowerCase()
        dishes = dishes.filter((dish) => dish.name.toLowerCase().includes(query))
      }
      if (params.max_price !== undefined) dishes = dishes.filter((dish) => dish.price <= params.max_price!)
      if (params.min_spice_level !== undefined) {
        dishes = dishes.filter((dish) => dish.spice_level >= params.min_spice_level!)
      }
      if (params.veg_type) dishes = dishes.filter((dish) => dish.veg_type === params.veg_type)
      const totalDishes = dishes.length
      const compatibleCount = dishes.filter((dish) => dish.is_compatible).length
      if (params.compatible_only) dishes = dishes.filter((dish) => dish.is_compatible)
      if (params.limit !== undefined) dishes = dishes.slice(0, params.limit)
      return {
        restaurant: clone(menu.restaurant),
        dishes,
        total_dishes: totalDishes,
        compatible_count: compatibleCount,
        user_context: userContext(currentUser),
      }
    },

    async getCart(): Promise<Cart> {
      await wait()
      return clone(cart)
    },

    async addCartItem(payload: AddCartItemRequest): Promise<Cart> {
      await wait()
      const dish = dishCatalog[payload.dish_id]
      if (!dish) throw new ApiError('DISH_NOT_FOUND', 'Dish not found', 404)
      const restaurant = mockRestaurantsById[dish.restaurant_id]
      if (payload.mode === 'remove') {
        if (!cart.items.some((item) => item.dish_id === dish.id)) {
          throw new ApiError('CART_ITEM_NOT_FOUND', 'Dish is not in your cart', 404)
        }
        cart = recalcCart({ ...cart, items: cart.items.filter((item) => item.dish_id !== dish.id) })
        syncChatCart()
        return clone(cart)
      }
      if (!restaurant || !restaurant.is_open) {
        throw new ApiError('RESTAURANT_CLOSED', `${restaurant?.name ?? 'Restaurant'} is currently closed.`, 409)
      }
      const compatibility = checkCompatibility(dish, currentUser)
      if (!compatibility.ok) {
        throw new ApiError(compatibility.code, compatibility.message, 409)
      }
      const quantity = payload.quantity ?? 1
      if (quantity < 1 || quantity > 20) {
        throw new ApiError('VALIDATION_ERROR', 'Quantity must be between 1 and 20', 422)
      }
      if (payload.replace_cart) cart = clone(mockEmptyCart)
      if (cart.restaurant && cart.restaurant.id !== dish.restaurant_id) {
        throw new ApiError('CART_RESTAURANT_CONFLICT', 'Your cart has items from another restaurant.', 409)
      }
      const existing = cart.items.find((item) => item.dish_id === dish.id)
      let items: CartItem[]
      if (existing) {
        const nextQuantity = payload.mode === 'set' ? quantity : Math.min(20, existing.quantity + quantity)
        items = cart.items.map((item) =>
          item.dish_id === dish.id ? cartItemFromDish(dish, nextQuantity) : item,
        )
      } else {
        items = [...cart.items, cartItemFromDish(dish, quantity)]
      }
      cart = recalcCart({
        ...cart,
        cart_id: cart.cart_id,
        restaurant: cartRestaurant(restaurant),
        items,
      })
      syncChatCart()
      return clone(cart)
    },

    async updateCartItem(itemId: string, quantity: number): Promise<Cart> {
      await wait()
      if (!cart.items.some((item) => item.item_id === itemId)) {
        throw new ApiError('CART_ITEM_NOT_FOUND', 'Cart item not found', 404)
      }
      if (quantity < 1 || quantity > 20) {
        throw new ApiError('VALIDATION_ERROR', 'Quantity must be between 1 and 20', 422)
      }
      cart = recalcCart({
        ...cart,
        items: cart.items.map((item) =>
          item.item_id === itemId ? { ...item, quantity, line_total: item.unit_price * quantity } : item,
        ),
      })
      syncChatCart()
      return clone(cart)
    },

    async removeCartItem(itemId: string): Promise<Cart> {
      await wait()
      if (!cart.items.some((item) => item.item_id === itemId)) {
        throw new ApiError('CART_ITEM_NOT_FOUND', 'Cart item not found', 404)
      }
      cart = recalcCart({ ...cart, items: cart.items.filter((item) => item.item_id !== itemId) })
      syncChatCart()
      return clone(cart)
    },

    async clearCart(): Promise<Cart> {
      await wait()
      cart = clone(mockEmptyCart)
      syncChatCart()
      return clone(cart)
    },

    async previewOrder(): Promise<Preview> {
      await wait()
      if (cart.items.length === 0) throw new ApiError('CART_EMPTY', 'Your cart is empty.', 409)
      confirmationSeq += 1
      const confirmationId = `40000000-0000-4000-8000-${String(confirmationSeq).padStart(12, '0')}`
      pendingPreview = {
        ...previewFromCart(cart, confirmationId),
        delivery_address: currentUser.address,
      }
      return clone(pendingPreview)
    },

    async placeOrder(confirmationId: string, confirmOverBudget = false): Promise<Order> {
      await wait()
      if (!pendingPreview || pendingPreview.confirmation_id !== confirmationId) {
        throw new ApiError('CONFIRMATION_NOT_FOUND', 'Confirmation not found', 404)
      }
      if (pendingPreview.requires_extra_confirmation && !confirmOverBudget) {
        throw new ApiError(
          'OVER_BUDGET_ACK_REQUIRED',
          'This order total exceeds Rs 2,000. Confirm again explicitly.',
          409,
        )
      }
      orderSeq += 1
      const orderId = `50000000-0000-4000-8000-${String(orderSeq).padStart(12, '0')}`
      const order = orderFromCart(cart, currentUser, confirmationId, confirmOverBudget, orderId)
      orders = [order, ...orders]
      pendingPreview = null
      cart = clone(mockEmptyCart)
      return clone(order)
    },

    async listOrders(params: OrderListParams = {}) {
      await wait()
      let list = orders
      if (params.status) list = list.filter((order) => order.status === params.status)
      const total = list.length
      const start = params.offset ?? 0
      const end = params.limit !== undefined ? start + params.limit : undefined
      return { orders: clone(list.slice(start, end)), total }
    },

    async getOrder(orderId: string): Promise<Order> {
      await wait()
      const order = orders.find((item) => item.id === orderId)
      if (!order) throw new ApiError('ORDER_NOT_FOUND', 'Order not found', 404)
      return clone(order)
    },

    async cancelOrder(orderId: string): Promise<Order> {
      await wait()
      const index = orders.findIndex((item) => item.id === orderId)
      if (index === -1) throw new ApiError('ORDER_NOT_FOUND', 'Order not found', 404)
      const current = orders[index]
      if (!current.can_cancel) {
        throw new ApiError('ORDER_NOT_CANCELLABLE', `Order cannot be cancelled in status ${current.status}.`, 409)
      }
      const cancelled: Order = {
        ...current,
        ...clone(mockCancelledOrder),
        id: current.id,
        restaurant: clone(current.restaurant),
        items: clone(current.items),
        total: current.total,
        eta_minutes: current.eta_minutes,
        confirmation_id: current.confirmation_id,
      }
      orders = orders.map((item, idx) => (idx === index ? cancelled : item))
      return clone(cancelled)
    },

    async streamOrderEvents(
      orderId: string,
      onEvent: (event: OrderStreamEvent) => void,
      signal?: AbortSignal,
    ): Promise<void> {
      try {
        for await (const event of mockOrderStream(orderId, { intervalMs: 900, signal })) {
          onEvent(event as OrderStreamEvent)
        }
      } catch (error) {
        if (isAbortError(error)) return
        throw error
      }
    },

    async streamChat(
      payload: { session_id?: string | null; message: string },
      onEvent: (event: ChatStreamEvent) => void,
      signal?: AbortSignal,
    ): Promise<void> {
      if (payload.session_id) chatState.sessionId = payload.session_id
      try {
        for await (const event of mockChatStream(payload, chatState, { delayMs: 35, signal })) {
          if (event.event === 'cart') {
            cart = clone(event.data)
          }
          onEvent(event as unknown as ChatStreamEvent)
        }
      } catch (error) {
        if (isAbortError(error)) return
        throw error
      }
    },

    async listChatSessions() {
      await wait()
      const sessions: ChatSessionSummary[] = chatSessions.map((session) => ({
        session_id: session.session_id,
        title: session.title,
        pending_action: session.pending_action,
        created_at: session.created_at,
        updated_at: session.updated_at,
      }))
      return { sessions: clone(sessions) }
    },

    async getChatSession(sessionId: string): Promise<ChatSession> {
      await wait()
      const session = chatSessions.find((item) => item.session_id === sessionId)
      if (!session) throw new ApiError('SESSION_NOT_FOUND', 'Chat session not found', 404)
      return clone(session)
    },

    async deleteChatSession(sessionId: string) {
      await wait()
      if (!chatSessions.some((item) => item.session_id === sessionId)) {
        throw new ApiError('SESSION_NOT_FOUND', 'Chat session not found', 404)
      }
      chatSessions = chatSessions.filter((item) => item.session_id !== sessionId)
      return { deleted: true }
    },
  }
}

export const MOCK_SESSION_ID = mockChatSessionId
export const MOCK_ORDER_STATUSES: OrderState[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
]
