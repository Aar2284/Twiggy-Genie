import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { api } from '../src/api'
import { resetMockClientState } from '../src/api/mockClient'
import {
  mockChatSession,
  mockChatSessionSummary,
  mockFilledCart,
  mockPreview,
} from '../src/mocks/fixtures'

async function renderAuthenticatedChat() {
  window.localStorage.setItem('twiggy_token', 'mock-token')
  window.history.replaceState({}, '', '/chat')
  render(<App />)
  await screen.findByRole('heading', { name: 'Genie' }, { timeout: 4000 })
  await screen.findByText(
    'I found Mysore Masala Dosa from Chaat Hub 1 for Rs 343.',
    {},
    { timeout: 5000 },
  )
}

describe('auth and chat confirmation gate', () => {
  beforeEach(() => {
    resetMockClientState()
  })

  it('logs in with the Veg demo quick-fill and lands on chat', async () => {
    window.history.replaceState({}, '', '/login')
    render(<App />)

    fireEvent.click(screen.getByRole('button', { name: 'Veg demo' }))
    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('demo.veg@twiggy.test')
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('DemoPass123!')

    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
    await screen.findByRole('heading', { name: 'Genie' }, { timeout: 4000 })
    expect(window.localStorage.getItem('twiggy_token')).toBe('mock-token')
    expect(window.location.pathname).toBe('/chat')
  })

  it('validates signup fields client-side before submitting', async () => {
    window.history.replaceState({}, '', '/signup')
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Email is required.')).toBeTruthy()
    expect(screen.getByText('Password must be at least 8 characters.')).toBeTruthy()
    expect(screen.getByText('Delivery address is required.')).toBeTruthy()
    expect(screen.getByText('Name is required.')).toBeTruthy()
  })

  it('over-budget gate: button sends messages through chat, needs second yes, never calls placeOrder REST', async () => {
    const placeOrderSpy = vi.spyOn(api, 'placeOrder')
    await renderAuthenticatedChat()

    const textarea = screen.getByLabelText('Message Genie')
    fireEvent.change(textarea, { target: { value: 'Order 10 paneer biryanis for the office' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    const confirmButton = await screen.findByRole(
      'button',
      { name: 'Yes, place this ₹2,280 order' },
      { timeout: 6000 },
    )
    await waitFor(
      () =>
        expect(
          (screen.getByRole('button', { name: 'Yes, place this ₹2,280 order' }) as HTMLButtonElement)
            .disabled,
        ).toBe(false),
      { timeout: 6000 },
    )
    expect(placeOrderSpy).not.toHaveBeenCalled()
    fireEvent.click(confirmButton)

    await screen.findByText(
      'This total is above Rs 2,000. Please confirm again explicitly to place the order.',
      {},
      { timeout: 6000 },
    )
    await waitFor(
      () =>
        expect(
          (screen.getByRole('button', { name: 'Yes, place this ₹2,280 order' }) as HTMLButtonElement)
            .disabled,
        ).toBe(false),
      { timeout: 6000 },
    )
    expect(placeOrderSpy).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Yes, place this ₹2,280 order' }))
    await screen.findByText('Order placed', {}, { timeout: 6000 })
    expect(screen.getAllByText('Dosa House 41').length).toBeGreaterThan(0)
    expect(placeOrderSpy).not.toHaveBeenCalled()
  })

  it('clarification keeps composer enabled and shows option chips', async () => {
    await renderAuthenticatedChat()
    const textarea = screen.getByLabelText('Message Genie')
    fireEvent.change(textarea, { target: { value: 'something nice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await screen.findByText('Genie needs one detail', {}, { timeout: 6000 })
    expect(screen.getByRole('button', { name: 'Biryani' })).toBeTruthy()
    await waitFor(
      () => expect((screen.getByLabelText('Message Genie') as HTMLTextAreaElement).disabled).toBe(false),
      { timeout: 6000 },
    )
    expect(screen.queryByText('Order placed')).toBeNull()
  })

  it('shows an inline error and Retry when the SSE stream drops, without auto-resending', async () => {
    const streamSpy = vi.spyOn(api, 'streamChat').mockRejectedValue(new Error('network down'))
    await renderAuthenticatedChat()

    fireEvent.change(screen.getByLabelText('Message Genie'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await screen.findByText('network down', {}, { timeout: 6000 })
    expect(streamSpy).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(streamSpy).toHaveBeenCalledTimes(2), { timeout: 6000 })
  })

  it('restores a pending preview card after reloading the latest session', async () => {
    const pendingAction = {
      type: 'preview_confirmation' as const,
      confirmation_id: mockPreview.confirmation_id,
      requires_extra_confirmation: false,
      total: mockPreview.total,
    }
    vi.spyOn(api, 'listChatSessions').mockResolvedValue({
      sessions: [{ ...mockChatSessionSummary, pending_action: pendingAction }],
    })
    vi.spyOn(api, 'getChatSession').mockResolvedValue({
      ...mockChatSession,
      pending_action: pendingAction,
    })
    vi.spyOn(api, 'getCart').mockResolvedValue(mockFilledCart)

    await renderAuthenticatedChat()
    expect(await screen.findByText('Order preview', {}, { timeout: 6000 })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Yes, place order' })).toBeTruthy()
  })

  it('manual cart edit invalidates an active preview and asks Genie to preview again', async () => {
    await renderAuthenticatedChat()
    fireEvent.change(screen.getByLabelText('Message Genie'), {
      target: { value: 'order something spicy under 300' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await screen.findByRole('button', { name: 'Yes, place order' }, { timeout: 6000 })
    await waitFor(
      () => expect((screen.getByLabelText('Message Genie') as HTMLTextAreaElement).disabled).toBe(false),
      { timeout: 6000 },
    )

    fireEvent.click(screen.getByLabelText('Increase Mysore Masala Dosa quantity'))
    await screen.findByText('Cart changed - ask Genie to preview again.', {}, { timeout: 6000 })
    expect(screen.queryByRole('button', { name: 'Yes, place order' })).toBeNull()
  })

  it('opens conversation history, switches sessions, and deletes a session', async () => {
    const secondId = 's0000000-0000-4000-8000-000000000002'
    const secondSummary = {
      ...mockChatSessionSummary,
      session_id: secondId,
      title: 'Paneer dinner',
      updated_at: '2026-12-22T10:00:00.000Z',
    }
    const secondSession = {
      ...mockChatSession,
      session_id: secondId,
      title: secondSummary.title,
      messages: [
        {
          ...mockChatSession.messages[0],
          id: 'm0000000-0000-4000-8000-000000000099',
          content: 'Second conversation hello',
        },
      ],
    }
    vi.spyOn(api, 'listChatSessions').mockResolvedValue({
      sessions: [mockChatSessionSummary, secondSummary],
    })
    const getSessionSpy = vi.spyOn(api, 'getChatSession').mockImplementation(async (sessionId) =>
      sessionId === secondId ? secondSession : mockChatSession,
    )
    const deleteSpy = vi.spyOn(api, 'deleteChatSession').mockResolvedValue({ deleted: true })

    await renderAuthenticatedChat()
    fireEvent.click(screen.getByRole('button', { name: /Conversation history/ }))
    expect(await screen.findByText('Paneer dinner')).toBeTruthy()

    fireEvent.click(screen.getByText('Paneer dinner'))
    await waitFor(() => expect(getSessionSpy).toHaveBeenCalledWith(secondId))
    await screen.findByText('Second conversation hello')

    fireEvent.click(screen.getByRole('button', { name: /Conversation history/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Paneer dinner' }))
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith(secondId))
    await waitFor(() => expect(screen.queryByText('Paneer dinner')).toBeNull())
  })

  it('shows Jump to latest when scrolled up and scrolls back to the newest message', async () => {
    await renderAuthenticatedChat()
    const scroll = document.querySelector('.thread-scroll') as HTMLDivElement
    Object.defineProperty(scroll, 'scrollHeight', { value: 1200, configurable: true })
    Object.defineProperty(scroll, 'clientHeight', { value: 400, configurable: true })
    Object.defineProperty(scroll, 'scrollTo', {
      value: vi.fn((options: ScrollToOptions) => {
        scroll.scrollTop = options.top ?? scroll.scrollHeight
      }),
      configurable: true,
    })

    scroll.scrollTop = 100
    fireEvent.scroll(scroll)
    const jump = await screen.findByRole('button', { name: /Jump to latest/ })

    scroll.scrollTop = 790
    fireEvent.scroll(scroll)
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull(),
    )

    scroll.scrollTop = 100
    fireEvent.scroll(scroll)
    fireEvent.click(await screen.findByRole('button', { name: /Jump to latest/ }))
    await waitFor(() => expect(scroll.scrollTop).toBe(1200))
    expect(jump).toBeTruthy()
  })

  it('provides a skip link, locks scroll for drawers, and returns focus on Escape', async () => {
    await renderAuthenticatedChat()
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toBeTruthy()

    const cartButton = screen.getByRole('button', { name: /^Cart/ })
    fireEvent.click(cartButton)
    await waitFor(() => expect(document.body.style.overflow).toBe('hidden'))

    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(document.body.style.overflow).not.toBe('hidden'))
    await waitFor(() => expect(document.activeElement).toBe(cartButton))
  })
})
