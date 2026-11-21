import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { LoadingOverlay } from './LoadingOverlay'
import { holdLoadingWork, loadingWorkAllowed } from '../loading-work'

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const props = () => ({
  ready: false,
  brand: true,
  onExited: vi.fn(),
  onVisibilityChange: vi.fn(),
})
const overlay = () => screen.getByRole('status', { name: '正在加载桌面' })
const animationEnd = (element: Element, animationName: string) => {
  const event = new Event('webkitAnimationEnd', { bubbles: true })
  Object.defineProperty(event, 'animationName', { value: animationName })
  fireEvent(element, event)
}
const transitionEnd = (element: Element) => {
  const event = new Event('webkitTransitionEnd', { bubbles: true })
  Object.defineProperty(event, 'propertyName', { value: 'opacity' })
  fireEvent(element, event)
}
const complete = (container: HTMLElement) =>
  animationEnd(
    container.querySelector('.loading-logo-current [data-loading-final]')!,
    container.querySelector('.loading-logo-current #loading-solid-dear')
      ? 'loading-unveil'
      : 'unOdLvHr_draw',
  )

it('can start solid once, preserves its SVG through updates, then alternates to outline', () => {
  const random = vi.mocked(Math.random).mockReturnValue(0.9)
  const config = props()
  const { container, rerender } = render(<LoadingOverlay {...config} />)
  const svg = container.querySelector('.loading-logo-current svg')!
  expect(container.querySelector('.loading-logo-current #loading-solid-dear')).toBeInTheDocument()
  expect(container.querySelector('.loading-logo-previous')).not.toBeInTheDocument()
  random.mockClear()
  random.mockReturnValue(0)
  rerender(<LoadingOverlay {...config} ready />)
  rerender(<LoadingOverlay {...config} />)
  expect(random).not.toHaveBeenCalled()
  expect(container.querySelector('.loading-logo-current svg')).toBe(svg)
  complete(container)
  act(() => vi.advanceTimersByTime(3000))
  expect(container.querySelector('.loading-logo-current #loading-outline-dear')).toBeInTheDocument()
  expect(container.querySelector('.loading-logo-previous #loading-solid-dear')).toBeInTheDocument()
  expect(random).not.toHaveBeenCalled()
})

it('preserves the same SVG through parent updates and the completed hold', () => {
  const config = props()
  const { container, rerender } = render(<LoadingOverlay {...config} />)
  const svg = container.querySelector('.loading-logo-current svg')!
  const lastPath = svg.querySelector('[data-loading-final]')!
  rerender(<LoadingOverlay {...config} ready />)
  expect(container.querySelector('.loading-logo-current svg')).toBe(svg)
  rerender(<LoadingOverlay {...config} />)
  expect(container.querySelector('.loading-logo-current svg')).toBe(svg)
  complete(container)
  expect(container.querySelector('.loading-logo-current svg')).toBe(svg)
  expect(container.querySelector('.loading-logo-current [data-loading-final]')).toBe(lastPath)
})

it('does not render loading progress text', () => {
  const { container } = render(<LoadingOverlay {...props()} />)

  expect(container.querySelector('.scene-loading-log')).not.toBeInTheDocument()
  expect(container.querySelector('.sr-only')).not.toBeInTheDocument()
})

it('uses real completion, retains the previous complete shape, and scopes SVG IDs', () => {
  const { container } = render(<LoadingOverlay {...props()} />)
  animationEnd(container.querySelector('path')!, 'unOdLvHr_draw')
  expect(overlay()).toHaveAttribute('data-phase', 'playing')
  complete(container)
  act(() => vi.advanceTimersByTime(2999))
  expect(overlay()).toHaveAttribute('data-phase', 'holding')
  act(() => vi.advanceTimersByTime(1))
  expect(container.querySelector('.loading-logo-previous')).toHaveClass('loading-logo-static')
  expect(container.querySelector('.loading-logo-current #loading-solid-dear')).toBeInTheDocument()
  const ids = [...container.querySelectorAll('[id]')].map((element) => element.id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(container.querySelector('#loading-solid-background')).not.toBeInTheDocument()
})

it('opens work only in the three-second static gap and waits for an active import before replay', () => {
  const onWorkWindow = vi.fn()
  const { container } = render(<LoadingOverlay {...props()} onWorkWindow={onWorkWindow} />)
  expect(loadingWorkAllowed()).toBe(false)
  complete(container)
  expect(loadingWorkAllowed()).toBe(false)
  act(() => vi.advanceTimersByTime(32))
  expect(onWorkWindow).toHaveBeenCalledTimes(1)
  expect(loadingWorkAllowed()).toBe(true)
  const release = holdLoadingWork()
  act(() => vi.advanceTimersByTime(2968))
  expect(overlay()).toHaveAttribute('data-phase', 'holding')
  expect(loadingWorkAllowed()).toBe(false)
  release()
  act(() => vi.advanceTimersByTime(200))
  expect(overlay()).toHaveAttribute('data-phase', 'playing')
  expect(overlay()).toHaveAttribute('data-cycle', '1')
  expect(loadingWorkAllowed()).toBe(false)
})

it('uses the same visible clock for the work deadline and cycle after a hidden gap', () => {
  const { container } = render(<LoadingOverlay {...props()} />)
  complete(container)
  act(() => vi.advanceTimersByTime(1000))
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  fireEvent(document, new Event('visibilitychange'))
  expect(loadingWorkAllowed()).toBe(false)
  act(() => vi.advanceTimersByTime(6000))
  expect(overlay()).toHaveAttribute('data-phase', 'holding')
  visibility.mockReturnValue('visible')
  fireEvent(document, new Event('visibilitychange'))
  act(() => vi.advanceTimersByTime(32))
  expect(loadingWorkAllowed()).toBe(true)
  act(() => vi.advanceTimersByTime(1967))
  expect(overlay()).toHaveAttribute('data-phase', 'holding')
  expect(loadingWorkAllowed()).toBe(true)
  act(() => vi.advanceTimersByTime(1))
  expect(overlay()).toHaveAttribute('data-phase', 'playing')
  expect(loadingWorkAllowed()).toBe(false)
  visibility.mockRestore()
})

it('keeps the short completed hold when readiness arrives partway through a work gap', () => {
  const config = props()
  const { container, rerender } = render(<LoadingOverlay {...config} />)
  complete(container)
  act(() => vi.advanceTimersByTime(1000))
  rerender(<LoadingOverlay {...config} ready />)
  act(() => vi.advanceTimersByTime(199))
  expect(overlay()).toHaveAttribute('data-phase', 'holding')
  act(() => vi.advanceTimersByTime(1))
  expect(overlay()).toHaveAttribute('data-phase', 'exiting')
})

it('finishes only once, after the current shape and hold, and ignores nested transitions', () => {
  const config = props()
  const { container, rerender } = render(<LoadingOverlay {...config} />)
  rerender(<LoadingOverlay {...config} ready />)
  complete(container)
  act(() => vi.advanceTimersByTime(200))
  expect(overlay()).toHaveAttribute('data-phase', 'exiting')
  transitionEnd(container.querySelector('.loading-logo-current')!)
  expect(config.onExited).not.toHaveBeenCalled()
  transitionEnd(overlay())
  act(() => vi.advanceTimersByTime(1000))
  expect(config.onExited).toHaveBeenCalledTimes(1)
  expect(config.onVisibilityChange).toHaveBeenLastCalledWith(false)
})

it('uses bounded completion and exit fallbacks and cancels on unmount', () => {
  const config = { ...props(), ready: true }
  const view = render(<LoadingOverlay {...config} />)
  act(() => vi.advanceTimersByTime(1800))
  act(() => vi.advanceTimersByTime(200))
  act(() => vi.advanceTimersByTime(350))
  expect(config.onExited).toHaveBeenCalledTimes(1)
  view.unmount()
  const pending = props()
  const second = render(<LoadingOverlay {...pending} />)
  second.unmount()
  act(() => vi.advanceTimersByTime(5000))
  expect(pending.onExited).not.toHaveBeenCalled()
})

it('does not truncate active animation at the watchdog and bounds abnormal visible waiting', () => {
  const { container } = render(<LoadingOverlay {...props()} />)
  const final = container.querySelector('.loading-logo-current [data-loading-final]')!
  Object.defineProperty(final, 'getAnimations', {
    value: () => [{ playState: 'running' }],
  })
  act(() => vi.advanceTimersByTime(4800))
  expect(overlay()).toHaveAttribute('data-phase', 'playing')
  act(() => vi.advanceTimersByTime(200))
  expect(overlay()).toHaveAttribute('data-phase', 'holding')
  expect(container.querySelector('.loading-logo-current')).toHaveClass('loading-logo-static')
})

it('does not advance the watchdog in a hidden page', () => {
  const { container } = render(<LoadingOverlay {...props()} />)
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  fireEvent(document, new Event('visibilitychange'))
  act(() => vi.advanceTimersByTime(6000))
  expect(overlay()).toHaveAttribute('data-phase', 'playing')
  visibility.mockReturnValue('visible')
  fireEvent(document, new Event('visibilitychange'))
  act(() => vi.advanceTimersByTime(1800))
  expect(overlay()).toHaveAttribute('data-phase', 'holding')
  expect(container.querySelector('.loading-logo-current')).toHaveClass('loading-logo-static')
  visibility.mockRestore()
})

it('handles initial and changing reduced motion without waiting for another cycle', () => {
  let matches = false
  let update = () => {}
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return matches
    },
    addEventListener: (_: string, listener: () => void) => {
      update = listener
    },
    removeEventListener: vi.fn(),
  }))
  const config = props()
  const { unmount } = render(<LoadingOverlay {...config} ready />)
  act(() => {
    matches = true
    update()
  })
  act(() => vi.advanceTimersByTime(0))
  expect(config.onExited).toHaveBeenCalledTimes(1)
  unmount()
  const initial = props()
  render(<LoadingOverlay {...initial} ready />)
  act(() => vi.advanceTimersByTime(0))
  expect(initial.onExited).toHaveBeenCalledTimes(1)
})

it('reveals ready content after returning to the foreground and pauses exit if readiness drops', () => {
  const config = props()
  const { rerender } = render(<LoadingOverlay {...config} ready />)
  complete(screen.getByRole('status', { name: '正在加载桌面' }))
  fireEvent(document, new Event('visibilitychange'))
  expect(overlay()).toHaveAttribute('data-phase', 'exiting')
  rerender(<LoadingOverlay {...config} />)
  expect(overlay()).toHaveAttribute('data-phase', 'holding')
  act(() => vi.advanceTimersByTime(350))
  expect(config.onExited).not.toHaveBeenCalled()
})

it('waits in a static return overlay and never plays the brand sequence again', () => {
  const config = { ...props(), brand: false }
  const { container, rerender } = render(<LoadingOverlay {...config} />)
  act(() => vi.advanceTimersByTime(1000))
  expect(container.querySelector('.loading-logo-current')).toHaveClass('loading-logo-static')
  rerender(<LoadingOverlay {...config} ready />)
  act(() => vi.advanceTimersByTime(0))
  expect(overlay()).toHaveAttribute('data-phase', 'exiting')
  act(() => vi.advanceTimersByTime(200))
  expect(config.onExited).toHaveBeenCalledTimes(1)
})

it.each([0, 0.9])(
  'renders the renamed vector wordmark and preserves its completion marker (%s)',
  (random) => {
    vi.mocked(Math.random).mockReturnValue(random)
    const { container } = render(<LoadingOverlay {...props()} />)
    const svg = container.querySelector('.loading-logo-current svg')!
    expect(svg.querySelector('[id$="-moments"]')?.children).toHaveLength(7)
    expect(svg.querySelector('[id$="-desk"]')).toBeNull()
    expect(svg.querySelector('[data-loading-final]')).toBeInTheDocument()
    complete(container)
    expect(overlay()).toHaveAttribute('data-phase', 'holding')
  },
)
