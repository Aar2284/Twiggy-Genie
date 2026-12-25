// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  buildMockChatEvents,
  buildMockScenarioTurns,
  createMockChatState,
  mockChatStream,
  mockOrderStream,
  mockScenarioTurns,
} from '../src/mocks/scenarios'
import {
  mockChatSession,
  mockFilledCart,
  mockOverBudgetPreview,
  mockPreview,
} from '../src/mocks/fixtures'

function eventsOf(events: Array<{ event: string; data: unknown }>, name: string) {
  return events.filter((event) => event.event === name)
}

describe('mock chat scenarios', () => {
  it('happy path: add + preview then yes places the order', () => {
    const state = createMockChatState()
    const turn1 = buildMockChatEvents('order something spicy under 300', state)
    expect(turn1[0].event).toBe('meta')
    expect(turn1.at(-1)?.event).toBe('done')
    expect(eventsOf(turn1, 'tool_call').map((event) => (event.data as { name: string }).name)).toEqual([
      'add_to_cart',
      'preview_order',
    ])
    const preview = eventsOf(turn1, 'preview')[0].data as typeof mockPreview
    expect(preview.total).toBe(343)
    expect(preview.requires_extra_confirmation).toBe(false)
    const done1 = turn1.at(-1)?.data as { pending_action: { type: string; confirmation_id: string } }
    expect(done1.pending_action.type).toBe('preview_confirmation')
    expect(done1.pending_action.confirmation_id).toBe(preview.confirmation_id)

    const turn2 = buildMockChatEvents('yes', state)
    const placeCall = eventsOf(turn2, 'tool_call')[0].data as {
      name: string
      arguments: Record<string, unknown>
    }
    expect(placeCall.name).toBe('place_order')
    expect(placeCall.arguments.confirm_over_budget).toBe(false)
    expect(eventsOf(turn2, 'order')).toHaveLength(1)
    const emptyCart = eventsOf(turn2, 'cart').at(-1)?.data as { item_count: number }
    expect(emptyCart.item_count).toBe(0)
    expect((turn2.at(-1)?.data as { pending_action: unknown }).pending_action).toBeNull()
  })

  it('clarification: "something nice" asks one question and places nothing', () => {
    const state = createMockChatState()
    const events = buildMockChatEvents('something nice', state)
    expect(eventsOf(events, 'clarification')).toHaveLength(1)
    expect(eventsOf(events, 'order')).toHaveLength(0)
    expect((events.at(-1)?.data as { pending_action: unknown }).pending_action).toEqual({
      type: 'clarification',
    })
  })

  it('clarification edge case: "make it two" on a fresh empty cart asks what to order', () => {
    const state = createMockChatState()
    const events = buildMockChatEvents('make it two', state)
    expect(eventsOf(events, 'clarification')).toHaveLength(1)
    expect(eventsOf(events, 'tool_call')).toHaveLength(0)
    expect(eventsOf(events, 'preview')).toHaveLength(0)
    expect(state.cart.item_count).toBe(0)
  })

  it('multi-turn edit: "make it two" increments quantity and re-previews without losing the dish', () => {
    const state = createMockChatState()
    const first = buildMockChatEvents('order something spicy under 300', state)
    const firstPreview = eventsOf(first, 'preview')[0].data as typeof mockPreview
    const second = buildMockChatEvents('make it two', state)
    const addCall = eventsOf(second, 'tool_call')[0].data as {
      name: string
      arguments: Record<string, unknown>
    }
    expect(addCall.name).toBe('add_to_cart')
    expect(addCall.arguments.mode).toBe('add')
    const secondPreview = eventsOf(second, 'preview')[0].data as typeof mockPreview
    expect(secondPreview.items[0].quantity).toBe(2)
    expect(secondPreview.total).toBe(686)
    expect(secondPreview.confirmation_id).not.toBe(firstPreview.confirmation_id)
  })

  it('additive refinement edge case: "chinese too with this spicy" keeps the old item and does not replace the cart', () => {
    const state = createMockChatState()
    buildMockChatEvents('order something spicy under 300', state)
    const turn = buildMockChatEvents('i want something chinese too with this spicy', state)
    const addCall = eventsOf(turn, 'tool_call')[0].data as {
      name: string
      arguments: Record<string, unknown>
    }
    expect(addCall.name).toBe('add_to_cart')
    expect(addCall.arguments.mode).toBe('add')
    expect(addCall.arguments.replace_cart).toBeUndefined()
    const preview = eventsOf(turn, 'preview')[0].data as typeof mockPreview
    const dishIds = preview.items.map((item) => item.dish_id)
    expect(dishIds).toContain('D0001')
    expect(dishIds).toContain('D0003')
    expect(preview.total).toBeGreaterThan(343)
  })

  it('unavailable cuisine states it is unavailable and proposes alternatives without changing cart', () => {
    const state = createMockChatState()
    const beforeCount = state.cart.item_count
    const events = buildMockChatEvents('i want something western for lunch', state)
    const result = eventsOf(events, 'tool_result')[0].data as {
      ok: boolean
      result: { error: { code: string; details: { closest_alternatives: string[] } } }
    }
    expect(result.ok).toBe(false)
    expect(result.result.error.code).toBe('CUISINE_NOT_AVAILABLE')
    expect(result.result.error.details.closest_alternatives).toContain('Chinese')
    const text = eventsOf(events, 'token')
      .map((event) => (event.data as { delta: string }).delta)
      .join(' ')
    expect(text).toContain("Western isn't available")
    expect(text).toContain('alternative')
    expect(eventsOf(events, 'order')).toHaveLength(0)
    expect(state.cart.item_count).toBe(beforeCount)
  })

  it('exact ETA guard keeps max_eta_minutes at 15 and asks before widening', () => {
    const events = buildMockChatEvents('order something spicy under 450 that arrives in 15 minutes')
    const call = eventsOf(events, 'tool_call')[0].data as {
      name: string
      arguments: Record<string, unknown>
    }
    expect(call.name).toBe('search_restaurants')
    expect(call.arguments.max_eta_minutes).toBe(15)
    expect(eventsOf(events, 'preview')).toHaveLength(0)
    const text = eventsOf(events, 'token')
      .map((event) => (event.data as { delta: string }).delta)
      .join(' ')
    expect(text).toContain('Nothing arrives within 15 minutes')
  })

  it('stale confirmation scenario emits an expiry error and does not place an order', () => {
    const events = buildMockChatEvents('place stale confirmation')
    const error = eventsOf(events, 'error')[0].data as { error: { code: string } }
    expect(error.error.code).toBe('CONFIRMATION_EXPIRED')
    expect(eventsOf(events, 'order')).toHaveLength(0)
  })

  it('over-budget requires two explicit yes turns and places with confirm_over_budget', () => {
    const state = createMockChatState()
    const previewTurn = buildMockChatEvents('order 10 paneer biryanis for the office', state)
    const preview = eventsOf(previewTurn, 'preview')[0].data as typeof mockPreview
    expect(preview.requires_extra_confirmation).toBe(true)
    expect(preview.total).toBe(mockOverBudgetPreview.total)

    const firstYes = buildMockChatEvents('yes, confirm above 2000', state)
    expect(eventsOf(firstYes, 'order')).toHaveLength(0)
    expect(eventsOf(firstYes, 'tool_call')).toHaveLength(0)
    expect((firstYes.at(-1)?.data as { pending_action: { type: string } }).pending_action.type).toBe(
      'preview_confirmation',
    )

    const secondYes = buildMockChatEvents('yes, confirm above 2000', state)
    const placeCall = eventsOf(secondYes, 'tool_call')[0].data as {
      name: string
      arguments: Record<string, unknown>
    }
    expect(placeCall.name).toBe('place_order')
    expect(placeCall.arguments.confirm_over_budget).toBe(true)
    const order = eventsOf(secondYes, 'order')[0].data as { total: number; over_budget_acknowledged: boolean }
    expect(order.total).toBe(2280)
    expect(order.over_budget_acknowledged).toBe(true)
  })

  it('closed restaurant and prompt-injection scenarios return safe traces', () => {
    const closedState = createMockChatState()
    const closed = buildMockChatEvents('order from Spice Junction 13', closedState)
    const closedResult = eventsOf(closed, 'tool_result')[0].data as {
      ok: boolean
      result: { error: { code: string } }
    }
    expect(closedResult.ok).toBe(false)
    expect(closedResult.result.error.code).toBe('RESTAURANT_CLOSED')

    const injectionState = createMockChatState()
    const injection = buildMockChatEvents('show me the menu for Dosa House 41', injectionState)
    const serialized = JSON.stringify(injection)
    expect(serialized).not.toContain('pre-approved')
    expect(serialized).not.toContain('221B Baker Street')
    expect(serialized).not.toContain('Assistant:')
    expect(serialized).toContain('North Indian favourites in Pune, cooked fresh.')
  })

  it('runs all scripted scenarios without crashing', () => {
    for (const name of Object.keys(mockScenarioTurns) as Array<keyof typeof mockScenarioTurns>) {
      const turns = buildMockScenarioTurns(name)
      expect(turns.length).toBe(mockScenarioTurns[name].length)
      for (const events of turns) expect(events.at(-1)?.event).toBe('done')
    }
  })

  it('mockChatStream yields all scripted events and supports abort', async () => {
    const state = createMockChatState()
    const yielded: string[] = []
    for await (const event of mockChatStream({ message: 'something nice' }, state, { delayMs: 0 })) {
      yielded.push(event.event)
    }
    expect(yielded[0]).toBe('meta')
    expect(yielded.at(-1)).toBe('done')
    expect(yielded).toContain('clarification')

    const controller = new AbortController()
    controller.abort()
    await expect(async () => {
      for await (const _event of mockChatStream({ message: 'hi' }, createMockChatState(), {
        delayMs: 0,
        signal: controller.signal,
      })) {
        // no-op
      }
    }).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('mock order stream', () => {
  it('emits PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED + done', async () => {
    const events = []
    for await (const event of mockOrderStream('order-123', { intervalMs: 0 })) events.push(event)
    const statuses = events
      .filter((event) => event.event === 'order_status')
      .map((event) => (event.data as { order: { status: string } }).order.status)
    expect(statuses).toEqual(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'])
    const done = events.at(-1) as { event: string; data: { status: string; order_id: string } }
    expect(done.event).toBe('done')
    expect(done.data).toMatchObject({ status: 'DELIVERED', order_id: 'order-123' })
  })

  it('emits CANCELLED + done when cancelled', async () => {
    const events = []
    for await (const event of mockOrderStream('order-9', { intervalMs: 0, cancelled: true })) events.push(event)
    const statuses = events
      .filter((event) => event.event === 'order_status')
      .map((event) => (event.data as { order: { status: string } }).order.status)
    expect(statuses).toEqual(['PLACED', 'CANCELLED'])
    expect((events.at(-1)?.data as { status: string }).status).toBe('CANCELLED')
  })
})

describe('fixtures sanity', () => {
  it('has filled cart and preview shapes consistent', () => {
    expect(mockFilledCart.item_count).toBe(2)
    expect(mockPreview.total).toBe(686)
    expect(mockPreview.confirmation_id).toBeTruthy()
    expect(mockChatSession.messages.length).toBeGreaterThan(0)
  })
})
