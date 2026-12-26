import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { api } from '../src/api'
import OrdersPage from '../src/components/orders/OrdersPage'
import { buildMockOrder, mockPlacedOrder } from '../src/mocks/fixtures'
import { ToastProvider } from '../src/state/ToastContext'

function makeOrders() {
  const delivered = buildMockOrder('DELIVERED', {
    id: 'order-delivered',
    restaurant: { ...mockPlacedOrder.restaurant, name: 'Dosa House 41' },
    item_count: 2,
    total: 300,
  })
  const cancelled = buildMockOrder('CANCELLED', {
    id: 'order-cancelled',
    restaurant: { ...mockPlacedOrder.restaurant, name: 'Spice Hub' },
    item_count: 1,
    total: 500,
  })
  return { delivered, cancelled }
}

describe('OrdersPage filtering, search, and summary', () => {
  it('filters orders, searches by restaurant or dish, and shows summary totals', async () => {
    const { delivered, cancelled } = makeOrders()
    vi.spyOn(api, 'listOrders').mockResolvedValue({
      orders: [delivered, cancelled],
      total: 2,
    })

    render(
      <ToastProvider>
        <MemoryRouter>
          <OrdersPage />
        </MemoryRouter>
      </ToastProvider>,
    )

    await screen.findAllByText('Dosa House 41')
    const summary = screen.getByLabelText('Order summary')
    expect(within(summary).getByText('2')).toBeTruthy()
    expect(within(summary).getByText('3')).toBeTruthy()
    expect(within(summary).getByText('₹800')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Delivered' }))
    await waitFor(() => expect(screen.queryAllByText('Spice Hub')).toHaveLength(0))
    expect(screen.getAllByText('Dosa House 41').length).toBeGreaterThan(0)
    expect(within(summary).getByText('1')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cancelled' }))
    await waitFor(() => expect(screen.queryAllByText('Dosa House 41')).toHaveLength(0))
    expect(screen.getAllByText('Spice Hub').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    fireEvent.change(screen.getByLabelText('Search orders'), { target: { value: 'dosa house' } })
    await waitFor(() => expect(screen.queryAllByText('Spice Hub')).toHaveLength(0))
    expect(screen.getAllByText('Dosa House 41').length).toBeGreaterThan(0)
  })
})
