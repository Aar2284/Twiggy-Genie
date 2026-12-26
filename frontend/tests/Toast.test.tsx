import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ToastProvider, useToast } from '../src/state/ToastContext'

function ToastTrigger() {
  const { pushToast } = useToast()
  return (
    <button type="button" onClick={() => pushToast('Cart updated')}>
      Notify
    </button>
  )
}

describe('ToastProvider', () => {
  it('shows and dismisses toast notifications', async () => {
    render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Notify' }))
    expect(await screen.findByText('Cart updated')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
    await waitFor(() => expect(screen.queryByText('Cart updated')).toBeNull())
  })
})
