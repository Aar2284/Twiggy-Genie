import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import ThemeToggle from '../src/components/ui/ThemeToggle'
import { ThemeProvider } from '../src/state/ThemeContext'

describe('theme toggle', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  it('toggles between light and dark modes and persists the choice', async () => {
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    )

    const toDark = screen.getByRole('button', { name: 'Switch to dark mode' })
    expect(toDark.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(toDark)
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'), { timeout: 2500 })
    expect(window.localStorage.getItem('twiggy_theme')).toBe('dark')

    const toLight = await screen.findByRole('button', { name: 'Switch to light mode' })
    expect(toLight.getAttribute('aria-pressed')).toBe('true')
    await waitFor(() => expect(document.querySelector('.theme-ink')).toBeNull(), { timeout: 2500 })
    fireEvent.click(toLight)
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'), { timeout: 2500 })
    expect(window.localStorage.getItem('twiggy_theme')).toBe('light')
  })

  it('syncs theme changes from another tab via the storage event', async () => {
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    )

    window.localStorage.setItem('twiggy_theme', 'dark')
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'twiggy_theme', newValue: 'dark' }),
      )
    })
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'))
    expect(screen.getByRole('button', { name: 'Switch to light mode' })).toBeTruthy()
  })
})
