import { act } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockOverBudgetPreview, mockPreview } from '../src/mocks/fixtures'
import PreviewCard from '../src/components/chat/PreviewCard'

afterEach(() => {
  vi.useRealTimers()
})

describe('PreviewCard', () => {
  it('renders items, badges, totals and sends confirm only through callback', () => {
    const onConfirm = vi.fn()
    const onModify = vi.fn()
    render(
      <PreviewCard preview={mockPreview} onConfirm={onConfirm} onModify={onModify} />,
    )

    expect(screen.getAllByText('Chaat Hub 1').length).toBeGreaterThan(0)
    expect(screen.getByText(/Mysore Masala Dosa/)).toBeTruthy()
    expect(screen.getAllByText('Veg').length).toBeGreaterThan(0)
    expect(screen.getByText('Spice 4/5')).toBeTruthy()
    expect(screen.getAllByText('₹686').length).toBeGreaterThan(0)
    expect(screen.queryByText(/above ₹2,000/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Modify' }))
    expect(onModify).toHaveBeenCalledTimes(1)
  })

  it('confirms once and disables the confirm button until streaming completes', () => {
    const onConfirm = vi.fn()
    render(<PreviewCard preview={mockPreview} onConfirm={onConfirm} />)
    const confirm = screen.getByRole('button', { name: 'Yes, place order' })
    fireEvent.click(confirm)
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect((screen.getByRole('button', { name: 'Yes, place order' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows the ₹2,000 warning and over-budget label for big orders', () => {
    render(<PreviewCard preview={mockOverBudgetPreview} onConfirm={vi.fn()} />)
    expect(screen.getByText(/Total ₹2,280 is above ₹2,000. Confirm again to place this order./)).toBeTruthy()
    expect(screen.getAllByText('Jain').length).toBeGreaterThan(0)
    expect(screen.getByText('dairy')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Yes, place this ₹2,280 order' })).toBeTruthy()
  })

  it('disables actions when a preview is expired', () => {
    const onConfirm = vi.fn()
    const expired = { ...mockPreview, expires_at: '2020-01-01T00:00:00.000Z' }
    render(<PreviewCard preview={expired} onConfirm={onConfirm} />)
    expect(screen.getByText('Preview expired — ask Genie to preview again')).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Yes, place order' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    fireEvent.click(button)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('counts down and disables the button when the timer expires', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-22T10:00:00.000Z'))
    const preview = {
      ...mockPreview,
      expires_at: '2026-12-22T10:00:02.000Z',
    }
    render(<PreviewCard preview={preview} onConfirm={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'Yes, place order' }) as HTMLButtonElement
    expect(button.disabled).toBe(false)
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(screen.getByText('Preview expired — ask Genie to preview again')).toBeTruthy()
    expect(
      (screen.getByRole('button', { name: 'Yes, place order' }) as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  it('disables actions while streaming or superseded', () => {
    const { rerender } = render(
      <PreviewCard preview={mockPreview} onConfirm={vi.fn()} confirmDisabled />,
    )
    expect(
      (screen.getByRole('button', { name: 'Yes, place order' }) as HTMLButtonElement).disabled,
    ).toBe(true)

    rerender(<PreviewCard preview={mockPreview} onConfirm={vi.fn()} superseded />)
    expect(screen.getByText('Superseded')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Yes, place order' })).toBeNull()
  })
})
