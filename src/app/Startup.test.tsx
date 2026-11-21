import { StrictMode, useEffect } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { StartupState } from './Startup'

const runtime = vi.hoisted(() => ({ imports: 0, mounts: 0 }))
vi.mock('../Application', () => {
  runtime.imports++
  return {
    Application: ({ startup }: { startup: StartupState }) => {
      useEffect(() => {
        runtime.mounts++
      }, [])
      return <button onClick={() => startup.onReadyChange(true)}>fixture ready</button>
    },
  }
})
import { Startup } from './Startup'
import { loadingWorkAllowed, loadingWorkBusy } from '../loading-work'

afterEach(() => {
  vi.useRealTimers()
})

const completeAnimation = (container: HTMLElement) => {
  const event = new Event('webkitAnimationEnd', { bubbles: true })
  Object.defineProperty(event, 'animationName', {
    value: container.querySelector('.loading-logo-current #loading-solid-dear')
      ? 'loading-unveil'
      : 'unOdLvHr_draw',
  })
  fireEvent(container.querySelector('.loading-logo-current [data-loading-final]')!, event)
}

it('imports the application in the first gap, preserves it across cycles, and owns a single startup overlay', async () => {
  vi.useFakeTimers()
  const { container } = render(<Startup />)
  expect(runtime.imports).toBe(0)
  expect(screen.queryByText('fixture ready')).not.toBeInTheDocument()
  completeAnimation(container)
  await act(async () => {
    vi.advanceTimersByTime(32)
  })
  // Dynamic module resolution uses the Vitest loader, not mocked browser timers.
  await act(async () => {
    await vi.waitFor(() => expect(screen.getByText('fixture ready')).toBeInTheDocument())
  })
  expect(runtime.mounts).toBe(1)
  expect(screen.queryByText('正在载入工作台代码…')).not.toBeInTheDocument()
  expect(screen.queryByText('工作台代码已就绪')).not.toBeInTheDocument()
  expect(screen.getAllByRole('status')).toHaveLength(1)
  act(() => vi.advanceTimersByTime(3000))
  expect(container.querySelector('[data-cycle="1"]')).toHaveAttribute('data-phase', 'playing')
  expect(loadingWorkAllowed()).toBe(false)
  expect(runtime.mounts).toBe(1)
  fireEvent.click(screen.getByText('fixture ready'))
  completeAnimation(container)
  act(() => vi.advanceTimersByTime(200))
  act(() => vi.advanceTimersByTime(350))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(loadingWorkAllowed()).toBe(true)
  expect(screen.getByText('fixture ready').parentElement).not.toHaveAttribute('inert')
})

it('releases the import transaction and gate when unmounted during StrictMode startup', async () => {
  vi.useFakeTimers()
  const view = render(
    <StrictMode>
      <Startup />
    </StrictMode>,
  )
  completeAnimation(view.container)
  act(() => vi.advanceTimersByTime(32))
  expect(loadingWorkBusy()).toBe(true)
  view.unmount()
  await act(async () => {})
  expect(loadingWorkBusy()).toBe(false)
  expect(loadingWorkAllowed()).toBe(true)
})
