import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
vi.mock('../Application', () => {
  throw new Error('fixture import failure')
})
import { Startup } from './Startup'
import { loadingWorkBusy } from '../loading-work'

it('releases a rejected import transaction and shows a reload action', async () => {
  vi.useFakeTimers()
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const { container } = render(<Startup />)
    const end = new Event('webkitAnimationEnd', { bubbles: true })
    Object.defineProperty(end, 'animationName', {
      value: container.querySelector('.loading-logo-current #loading-solid-dear')
        ? 'loading-unveil'
        : 'unOdLvHr_draw',
    })
    fireEvent(container.querySelector('[data-loading-final]')!, end)
    await act(async () => {
      vi.advanceTimersByTime(32)
    })
    await act(async () => {
      await vi.waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    })
    expect(loadingWorkBusy()).toBe(false)
    expect(screen.getByRole('link', { name: 'reload' })).toHaveAttribute(
      'href',
      window.location.href,
    )
  } finally {
    consoleError.mockRestore()
    vi.useRealTimers()
  }
})
