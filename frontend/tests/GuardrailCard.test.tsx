import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import GuardrailCard from '../src/components/chat/GuardrailCard'

describe('GuardrailCard', () => {
  it('renders unavailable cuisine alternatives as actionable chips', () => {
    const onAction = vi.fn()
    render(
      <GuardrailCard
        item={{
          kind: 'guardrail',
          id: 'g1',
          code: 'CUISINE_NOT_AVAILABLE',
          message: '',
          details: {
            requested_cuisine: 'Western',
            supported_cuisines: ['Chinese', 'Healthy', 'Street Food'],
            closest_alternatives: ['Chinese', 'Healthy'],
          },
        }}
        onAction={onAction}
      />,
    )

    expect(screen.getByRole('heading', { name: 'Cuisine not available' })).toBeTruthy()
    expect(screen.getByText(/Western cuisine isn't available/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try Chinese' }))
    expect(onAction).toHaveBeenCalledWith('Show me Chinese options')
  })

  it('renders exclusion, ETA, and cart-switch guardrails with context', () => {
    const { rerender } = render(
      <GuardrailCard
        item={{
          kind: 'guardrail',
          id: 'g2',
          code: 'EXCLUSION_VIOLATION',
          message: '',
          details: { dish_name: 'Mysore Masala Dosa', excluded_terms: ['dosa', 'biryani'] },
        }}
        onAction={vi.fn()}
      />,
    )
    expect(screen.getByText(/Mysore Masala Dosa matches something you asked to avoid/)).toBeTruthy()
    expect(screen.getByText('dosa')).toBeTruthy()

    rerender(
      <GuardrailCard
        item={{
          kind: 'guardrail',
          id: 'g3',
          code: 'ETA_CONSTRAINT_EXCEEDED',
          message: '',
          details: {
            dish_name: 'Mysore Masala Dosa',
            eta_minutes: 36,
            requested_max_eta_minutes: 15,
          },
        }}
        onAction={vi.fn()}
      />,
    )
    expect(screen.getByText(/arrives in 36 min, over your 15-minute limit/)).toBeTruthy()

    rerender(
      <GuardrailCard
        item={{
          kind: 'guardrail',
          id: 'g4',
          code: 'CART_REPLACE_REQUIRES_CONFIRMATION',
          message: '',
          details: {
            item_count: 1,
            current_restaurant_name: 'Chaat Hub 1',
          },
        }}
        onAction={vi.fn()}
      />,
    )
    expect(screen.getByRole('heading', { name: 'Keep your current cart?' })).toBeTruthy()
    expect(screen.getByText(/1 item from Chaat Hub 1/)).toBeTruthy()
  })
})
