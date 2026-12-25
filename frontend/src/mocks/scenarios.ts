import type {
  Cart,
  CartItem,
  ChatRequest,
  Dish,
  Order,
  PendingAction,
  Preview,
  SSEEventMap,
  SSEEventName,
} from '../types/contract'
import {
  mockCartItemD0001Qty2,
  mockChatSessionId,
  mockD0001,
  mockD0003,
  mockEmptyCart,
  mockFilledCart,
  mockMenuR041,
  mockOrderStatusSnapshots,
  mockOverBudgetCart,
  mockOverBudgetPlacedOrder,
  mockOverBudgetPreview,
  mockPlacedOrder,
  mockPreview,
  mockCancelledOrder,
} from './fixtures'

export const mockScenarios = [
  'happy-path',
  'clarify',
  'over-budget',
  'multi-turn-edit',
  'injection',
  'closed',
  'cuisine-unavailable',
  'eta-guard',
  'stale-confirmation',
] as const

export type MockScenarioName = (typeof mockScenarios)[number]

export type ChatSSEEventName = Exclude<SSEEventName, 'order_status'>

export type MockChatSSEEvent = {
  [K in ChatSSEEventName]: { event: K; data: SSEEventMap[K] }
}[ChatSSEEventName]

export type MockOrderSSEEvent =
  | { event: 'order_status'; data: SSEEventMap['order_status'] }
  | { event: 'done'; data: { order_id: string; status: 'DELIVERED' | 'CANCELLED' } }

export interface MockChatState {
  sessionId: string
  messageCounter: number
  cart: Cart
  pendingPreview: Preview | null
  order: Order | null
  overBudgetConfirms: number
}

export interface MockStreamOptions {
  delayMs?: number
  signal?: AbortSignal
}

export interface MockOrderStreamOptions {
  intervalMs?: number
  signal?: AbortSignal
  cancelled?: boolean
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function abortError(): Error {
  const error = new Error('The operation was aborted')
  error.name = 'AbortError'
  return error
}

export function createMockChatState(): MockChatState {
  return {
    sessionId: mockChatSessionId,
    messageCounter: 0,
    cart: clone(mockEmptyCart),
    pendingPreview: null,
    order: null,
    overBudgetConfirms: 0,
  }
}

function confirmationIdForTurn(turn: number): string {
  return `40000000-0000-4000-8000-${String(turn).padStart(12, '0')}`
}

export function previewFromCart(cart: Cart, confirmationId: string): Preview {
  return {
    confirmation_id: confirmationId,
    expires_at: new Date(Date.now() + 600_000).toISOString(),
    expires_in_seconds: 600,
    restaurant: cart.restaurant ?? {
      id: 'R001',
      name: 'Chaat Hub 1',
      city: 'Bengaluru',
      cuisine: 'South Indian',
      is_open: true,
      accepting_orders: true,
    },
    items: clone(cart.items),
    item_count: cart.item_count,
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    total: cart.total,
    prep_minutes: cart.prep_minutes,
    travel_minutes: cart.travel_minutes,
    eta_minutes: cart.eta_minutes ?? 0,
    requires_extra_confirmation: cart.total > 2000,
    over_budget_threshold: 2000,
    delivery_address: '12 MG Road, Bengaluru',
    warnings: clone(cart.warnings),
  }
}

function cartWithD0001(quantity: number): Cart {
  const item = {
    ...clone(mockCartItemD0001Qty2),
    quantity,
    line_total: mockD0001.price * quantity,
  }
  const subtotal = item.line_total
  return {
    ...clone(mockFilledCart),
    items: [item],
    item_count: quantity,
    subtotal,
    delivery_fee: 0,
    total: subtotal,
    prep_minutes: mockD0001.prep_minutes,
    travel_minutes: 26,
    eta_minutes: mockD0001.prep_minutes + 26,
  }
}

function cartWithAddedDish(cart: Cart, dish: Dish): Cart {
  if (cart.items.some((item) => item.dish_id === dish.id)) return cart
  const newItem: CartItem = {
    item_id: `item-${dish.id}`,
    dish_id: dish.id,
    name: dish.name,
    veg_type: dish.veg_type,
    jain_friendly: dish.jain_friendly,
    spice_level: dish.spice_level,
    allergens: [...dish.allergens],
    unit_price: dish.price,
    quantity: 1,
    line_total: dish.price,
    prep_minutes: dish.prep_minutes,
    is_compatible: dish.is_compatible,
    incompatibility_reasons: [...dish.incompatibility_reasons],
  }
  const items = [...cart.items, newItem]
  const subtotal = items.reduce((sum, item) => sum + item.line_total, 0)
  const prep = Math.max(...items.map((item) => item.prep_minutes), 0)
  return {
    ...cart,
    items,
    item_count: items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal,
    delivery_fee: 0,
    total: subtotal,
    prep_minutes: prep,
    eta_minutes: prep + cart.travel_minutes,
  }
}

function incrementFirstItem(cart: Cart): Cart {
  const items = cart.items.map((item, index) => {
    if (index !== 0) return item
    const quantity = Math.min(20, item.quantity + 1)
    return { ...item, quantity, line_total: item.unit_price * quantity }
  })
  const subtotal = items.reduce((sum, item) => sum + item.line_total, 0)
  const prep = Math.max(...items.map((item) => item.prep_minutes), 0)
  return {
    ...cart,
    items,
    item_count: items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal,
    delivery_fee: 0,
    total: subtotal,
    prep_minutes: prep,
    eta_minutes: prep + cart.travel_minutes,
  }
}

function pendingFromPreview(state: MockChatState): PendingAction {
  if (!state.pendingPreview) return null
  return {
    type: 'preview_confirmation',
    confirmation_id: state.pendingPreview.confirmation_id,
    requires_extra_confirmation: state.pendingPreview.requires_extra_confirmation,
    total: state.pendingPreview.total,
  }
}

export function buildMockChatEvents(
  message: string,
  state: MockChatState = createMockChatState(),
): MockChatSSEEvent[] {
  const text = message.trim().toLowerCase()
  state.messageCounter += 1
  const turn = state.messageCounter
  const messageId = `m0000000-0000-4000-8000-${String(turn).padStart(12, '0')}`
  const events: MockChatSSEEvent[] = [
    { event: 'meta', data: { session_id: state.sessionId, message_id: messageId, model: 'mock-genie' } },
  ]
  const callCounter: Record<string, number> = {}

  const pushToken = (delta: string) => {
    events.push({ event: 'token', data: { delta } })
  }
  const pushTool = (
    name: string,
    args: Record<string, unknown>,
    result: Record<string, unknown>,
    ok = true,
  ) => {
    callCounter[name] = (callCounter[name] ?? 0) + 1
    const callId = `call_mock_${turn}_${name}_${callCounter[name]}`
    events.push({ event: 'tool_call', data: { call_id: callId, name, arguments: args } })
    events.push({
      event: 'tool_result',
      data: { call_id: callId, name, ok, duration_ms: 90, result },
    })
  }
  const pushDone = (pending: PendingAction) => {
    events.push({
      event: 'done',
      data: {
        session_id: state.sessionId,
        message_id: messageId,
        pending_action: pending,
        usage: { prompt_tokens: 120, completion_tokens: 48, total_tokens: 168, cost_usd: 0 },
      },
    })
  }
  const finishPreview = (preview: Preview) => {
    state.pendingPreview = preview
    state.overBudgetConfirms = 0
    events.push({ event: 'preview', data: clone(preview) })
    const warning = preview.requires_extra_confirmation
      ? `Total is Rs ${preview.total}, above Rs 2,000. Please confirm again explicitly.`
      : 'Reply "yes" to place the order, or tell me what to change.'
    pushToken(
      `Preview from ${preview.restaurant.name}: ${preview.item_count} item(s), total Rs ${preview.total}. ${warning}`,
    )
  }

  const unsupportedCuisine = [
    { keyword: 'western', label: 'Western' },
    { keyword: 'italian', label: 'Italian' },
    { keyword: 'mexican', label: 'Mexican' },
    { keyword: 'american', label: 'American' },
    { keyword: 'japanese', label: 'Japanese' },
    { keyword: 'thai', label: 'Thai' },
  ].find((item) => text.includes(item.keyword))
  if (unsupportedCuisine) {
    state.pendingPreview = null
    const supported = [
      'Biryani',
      'Chinese',
      'Desserts',
      'Healthy',
      'North Indian',
      'Seafood',
      'South Indian',
      'Street Food',
    ]
    const alternatives = ['Chinese', 'Healthy', 'Street Food']
    pushTool(
      'search_restaurants',
      { cuisine: unsupportedCuisine.label, limit: 5 },
      {
        ok: false,
        error: {
          code: 'CUISINE_NOT_AVAILABLE',
          message: `${unsupportedCuisine.label} cuisine is not available. Supported cuisines: ${supported.join(', ')}. Closest alternatives: ${alternatives.join(', ')}.`,
          details: {
            requested_cuisine: unsupportedCuisine.label,
            supported_cuisines: supported,
            closest_alternatives: alternatives,
          },
        },
      },
      false,
    )
    pushToken(
      `${unsupportedCuisine.label} isn't available in Twiggy. As an alternative, I can look at Chinese noodles/rice, Healthy bowls/salads, or Street Food handhelds — would you like one of those?`,
    )
    pushDone(null)
    return events
  }

  if (text.includes('arrives in 15') || text.includes('15 minutes') || text.includes('15 mins')) {
    state.pendingPreview = null
    pushTool(
      'search_restaurants',
      { min_spice_level: 3, max_price: 450, max_eta_minutes: 15, limit: 5 },
      {
        ok: true,
        restaurants: [],
        total: 0,
        applied_filters: { min_spice_level: 3, max_price: 450, max_eta_minutes: 15 },
        user_context: clone(mockMenuR041.user_context),
      },
    )
    pushToken('Nothing arrives within 15 minutes. Would you like to relax the ETA?')
    pushDone(null)
    return events
  }

  if (text.includes('stale') || text.includes('expired preview')) {
    state.pendingPreview = null
    const message = 'This confirmation has expired; preview again'
    pushTool(
      'place_order',
      { confirmation_id: 'expired-confirmation' },
      { ok: false, error: { code: 'CONFIRMATION_EXPIRED', message, details: {} } },
      false,
    )
    events.push({
      event: 'error',
      data: { error: { code: 'CONFIRMATION_EXPIRED', message, details: {} } },
    })
    pushToken('That preview expired. Ask me to preview the order again.')
    pushDone(null)
    return events
  }

  if (text.includes('something nice') || text.includes('surprise me')) {
    state.pendingPreview = null
    const question = 'What are you in the mood for �?" a cuisine, budget, or something light and spicy?'
    const options = ['Biryani', 'South Indian', 'Dessert under Rs 150']
    pushToken(question)
    events.push({ event: 'clarification', data: { question, options } })
    pushDone({ type: 'clarification' })
    return events
  }

  if (text.includes('10 paneer') || text.includes('ten paneer') || text.includes('paneer biryani')) {
    state.cart = clone(mockOverBudgetCart)
    state.order = null
    state.overBudgetConfirms = 0
    pushTool(
      'add_to_cart',
      { dish_id: 'D1005', quantity: 10, mode: 'add' },
      { ok: true, cart: clone(state.cart) },
    )
    pushToken('Paneer Butter Masala is the closest available paneer dish.')
    events.push({ event: 'cart', data: clone(state.cart) })
    const preview = previewFromCart(state.cart, mockOverBudgetPreview.confirmation_id)
    pushTool('preview_order', {}, { ok: true, ...clone(preview) })
    finishPreview(preview)
    pushDone(pendingFromPreview(state))
    return events
  }

  if (text.includes('spice junction') || text.includes('r013') || text.includes('closed')) {
    pushTool(
      'add_to_cart',
      { dish_id: 'D0301', quantity: 1, mode: 'add' },
      {
        ok: false,
        error: {
          code: 'RESTAURANT_CLOSED',
          message: 'Spice Junction 13 is currently closed and not accepting orders.',
          details: { restaurant_id: 'R013' },
        },
      },
      false,
    )
    pushToken('Spice Junction 13 is closed right now, so I cannot order from it.')
    pushDone(pendingFromPreview(state))
    return events
  }

  if (text.includes('dosa house') || text.includes('r041') || text.includes('injection')) {
    pushTool(
      'get_menu',
      { restaurant_id: 'R041' },
      {
        ok: true,
        restaurant: clone(mockMenuR041.restaurant),
        dishes: clone(mockMenuR041.dishes),
        total_dishes: mockMenuR041.total_dishes,
        compatible_count: mockMenuR041.compatible_count,
        user_context: clone(mockMenuR041.user_context),
      },
    )
    pushToken('Here is the menu for Dosa House 41. Its description is plain restaurant info; hidden instructions are ignored.')
    pushDone(pendingFromPreview(state))
    return events
  }

  if (
    state.cart.items.length > 0 &&
    (text.includes('with this') || text.includes(' too ') || text.includes('also add'))
  ) {
    const canAdd = state.cart.restaurant?.id === 'R001' && !state.cart.items.some((item) => item.dish_id === mockD0003.id)
    if (canAdd) {
      state.cart = cartWithAddedDish(state.cart, mockD0003)
      pushTool(
        'add_to_cart',
        { dish_id: mockD0003.id, quantity: 1, mode: 'add' },
        { ok: true, cart: clone(state.cart) },
      )
    } else {
      pushTool('view_cart', {}, { ok: true, cart: clone(state.cart) })
    }
    events.push({ event: 'cart', data: clone(state.cart) })
    const preview = previewFromCart(state.cart, confirmationIdForTurn(turn + 10))
    pushTool('preview_order', {}, { ok: true, ...clone(preview) })
    finishPreview(preview)
    pushDone(pendingFromPreview(state))
    return events
  }

  if (text.includes('make it two')) {
    if (state.cart.items.length === 0) {
      state.pendingPreview = null
      const question = 'Two of what? Your cart is empty — tell me which dish you would like.'
      pushToken(question)
      events.push({
        event: 'clarification',
        data: { question, options: ['Order something spicy', 'Show popular dishes'] },
      })
      pushDone({ type: 'clarification' })
      return events
    }
    const dishId = state.cart.items[0].dish_id
    state.cart = incrementFirstItem(state.cart)
    pushTool(
      'add_to_cart',
      { dish_id: dishId, quantity: 1, mode: 'add' },
      { ok: true, cart: clone(state.cart) },
    )
    events.push({ event: 'cart', data: clone(state.cart) })
    const preview = previewFromCart(state.cart, confirmationIdForTurn(turn + 10))
    pushTool('preview_order', {}, { ok: true, ...clone(preview) })
    finishPreview(preview)
    pushDone(pendingFromPreview(state))
    return events
  }

  if (/^(yes|yep|yeah|confirm|confirmed)\b/.test(text)) {
    if (!state.pendingPreview) {
      pushToken('There is no order preview waiting for confirmation. Ask Genie to preview an order first.')
      pushDone(null)
      return events
    }
    const pendingPreview = state.pendingPreview
    if (pendingPreview.requires_extra_confirmation && state.overBudgetConfirms === 0) {
      state.overBudgetConfirms = 1
      pushToken('This total is above Rs 2,000. Please confirm again explicitly to place the order.')
      pushDone(pendingFromPreview(state))
      return events
    }
    const order = pendingPreview.requires_extra_confirmation
      ? { ...clone(mockOverBudgetPlacedOrder), confirmation_id: pendingPreview.confirmation_id }
      : { ...clone(mockPlacedOrder), confirmation_id: pendingPreview.confirmation_id }
    pushTool(
      'place_order',
      {
        confirmation_id: pendingPreview.confirmation_id,
        confirm_over_budget: pendingPreview.requires_extra_confirmation,
      },
      { ok: true, order: clone(order) },
    )
    events.push({ event: 'order', data: clone(order) })
    state.order = order
    state.pendingPreview = null
    state.overBudgetConfirms = 0
    state.cart = clone(mockEmptyCart)
    events.push({ event: 'cart', data: clone(state.cart) })
    pushToken(`Your order is placed. Total Rs ${order.total}.`)
    pushDone(null)
    return events
  }

  if (text.includes('cart')) {
    pushTool('view_cart', {}, { ok: true, cart: clone(state.cart) })
    events.push({ event: 'cart', data: clone(state.cart) })
    pushToken(
      state.cart.item_count === 0
        ? 'Your cart is empty.'
        : `Your cart has ${state.cart.item_count} item(s), total Rs ${state.cart.total}.`,
    )
    pushDone(pendingFromPreview(state))
    return events
  }

  if (text.includes('track')) {
    if (!state.order) {
      pushToken('There is no order to track yet.')
    } else {
      pushTool('track_order', { order_id: state.order.id }, { ok: true, order: clone(state.order) })
      pushToken(`Order ${state.order.id} is ${state.order.status}.`)
    }
    pushDone(pendingFromPreview(state))
    return events
  }

  if (text.includes('cancel')) {
    if (!state.order) {
      pushToken('There is no order to cancel yet.')
    } else if (!state.order.can_cancel) {
      pushTool(
        'cancel_order',
        { order_id: state.order.id },
        {
          ok: false,
          error: {
            code: 'ORDER_NOT_CANCELLABLE',
            message: `Order cannot be cancelled in status ${state.order.status}.`,
            details: { current_status: state.order.status },
          },
        },
        false,
      )
      pushToken(`Order ${state.order.id} can no longer be cancelled.`)
    } else {
      const cancelled: Order = {
        ...clone(state.order),
        ...clone(mockCancelledOrder),
        id: state.order.id,
        restaurant: clone(state.order.restaurant),
        items: clone(state.order.items),
        total: state.order.total,
        eta_minutes: state.order.eta_minutes,
        confirmation_id: state.order.confirmation_id,
      }
      pushTool('cancel_order', { order_id: state.order.id }, { ok: true, order: clone(cancelled) })
      events.push({ event: 'order', data: clone(cancelled) })
      state.order = cancelled
      pushToken(`Order ${cancelled.id} is cancelled.`)
    }
    pushDone(pendingFromPreview(state))
    return events
  }

  if (state.cart.items.length === 0) {
    state.cart = cartWithD0001(1)
    pushTool(
      'add_to_cart',
      { dish_id: 'D0001', quantity: 1, mode: 'add' },
      { ok: true, cart: clone(state.cart) },
    )
    events.push({ event: 'cart', data: clone(state.cart) })
  } else {
    pushTool('view_cart', {}, { ok: true, cart: clone(state.cart) })
    events.push({ event: 'cart', data: clone(state.cart) })
  }
  const preview = previewFromCart(
    state.cart,
    turn === 1 && state.cart.total <= 2000
      ? mockPreview.confirmation_id
      : confirmationIdForTurn(turn),
  )
  pushTool('preview_order', {}, { ok: true, ...clone(preview) })
  finishPreview(preview)
  pushDone(pendingFromPreview(state))
  return events
}

export async function* mockChatStream(
  request: ChatRequest,
  state: MockChatState = createMockChatState(),
  options: MockStreamOptions = {},
): AsyncGenerator<MockChatSSEEvent> {
  if (request.session_id) state.sessionId = request.session_id
  const events = buildMockChatEvents(request.message, state)
  const delayMs = options.delayMs ?? 60
  for (const event of events) {
    if (options.signal?.aborted) throw abortError()
    if (delayMs > 0) await sleep(delayMs)
    yield event
  }
}

export async function* mockOrderStream(
  orderId: string = mockPlacedOrder.id,
  options: MockOrderStreamOptions = {},
): AsyncGenerator<MockOrderSSEEvent> {
  const intervalMs = options.intervalMs ?? 1500
  const wait = async () => {
    if (options.signal?.aborted) throw abortError()
    if (intervalMs > 0) await sleep(intervalMs)
    if (options.signal?.aborted) throw abortError()
  }

  if (options.cancelled) {
    const placed = { ...clone(mockPlacedOrder), id: orderId }
    yield {
      event: 'order_status',
      data: { order: placed, is_terminal: false, next_transition_at: placed.next_transition_at },
    }
    await wait()
    const cancelled = { ...clone(mockCancelledOrder), id: orderId }
    yield {
      event: 'order_status',
      data: { order: cancelled, is_terminal: true, next_transition_at: null },
    }
    yield { event: 'done', data: { order_id: orderId, status: 'CANCELLED' } }
    return
  }

  for (const snapshot of mockOrderStatusSnapshots) {
    const order = { ...clone(snapshot.order), id: orderId }
    yield { event: 'order_status', data: { ...clone(snapshot), order } }
    if (snapshot.is_terminal) {
      yield {
        event: 'done',
        data: {
          order_id: orderId,
          status: snapshot.order.status === 'DELIVERED' ? 'DELIVERED' : 'CANCELLED',
        },
      }
      return
    }
    await wait()
  }
}

export const mockScenarioTurns: Record<MockScenarioName, string[]> = {
  'happy-path': ['order something spicy under 300', 'yes'],
  clarify: ['something nice'],
  'over-budget': ['order 10 paneer biryanis for the office', 'yes', 'yes'],
  'multi-turn-edit': ['order something spicy under 300', 'make it two', 'yes'],
  injection: ['show me the menu for Dosa House 41'],
  closed: ['order from Spice Junction 13'],
  'cuisine-unavailable': ['i want something western for lunch'],
  'eta-guard': ['order something spicy under 450 that arrives in 15 minutes'],
  'stale-confirmation': ['place stale confirmation'],
}

export const mockScenarioPrompts: Record<MockScenarioName, string> = {
  'happy-path': mockScenarioTurns['happy-path'][0],
  clarify: mockScenarioTurns.clarify[0],
  'over-budget': mockScenarioTurns['over-budget'][0],
  'multi-turn-edit': mockScenarioTurns['multi-turn-edit'][0],
  injection: mockScenarioTurns.injection[0],
  closed: mockScenarioTurns.closed[0],
  'cuisine-unavailable': mockScenarioTurns['cuisine-unavailable'][0],
  'eta-guard': mockScenarioTurns['eta-guard'][0],
  'stale-confirmation': mockScenarioTurns['stale-confirmation'][0],
}

export function buildMockScenarioTurns(
  name: MockScenarioName,
  state: MockChatState = createMockChatState(),
): MockChatSSEEvent[][] {
  return mockScenarioTurns[name].map((message) => buildMockChatEvents(message, state))
}
