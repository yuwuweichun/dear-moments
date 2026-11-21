import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useFeatureSpaces } from './use-feature-spaces'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const tick = (ms = 180) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

it('clears a failure when the current space subsequently becomes ready', () => {
  vi.useFakeTimers()
  const { result } = renderHook(() => useFeatureSpaces())
  act(() => result.current.fail())
  expect(result.current.phase).toBe('error')
  act(() => result.current.ready())
  tick()
  expect(result.current.phase).toBe('idle')
  expect(result.current.message).toBe('')
  act(() => result.current.request('toy', false))
  tick()
  tick(15000)
  expect(result.current.phase).toBe('error')
  act(() => result.current.ready())
  tick()
  expect(result.current.phase).toBe('idle')
  expect(result.current.message).toBe('')
})

it('blocks drafts, ignores repeated requests, and switches 3D spaces within the same owner', () => {
  vi.useFakeTimers()
  const { result } = renderHook(() => useFeatureSpaces())
  act(() => result.current.request('toy', true))
  expect(result.current.space).toBe('journal')
  act(() => {
    result.current.request('toy', false)
    result.current.request('window', false)
  })
  tick()
  expect(result.current.space).toBe('toy')
  expect(result.current.phase).toBe('loading')
  act(() => result.current.ready())
  tick()
  expect(result.current.phase).toBe('idle')
  act(() => result.current.request('window', false))
  tick()
  expect(result.current.space).toBe('window')
})

it('waits for renderer destruction in both directions and never bypasses a stalled release', () => {
  vi.useFakeTimers()
  const { result } = renderHook(() => useFeatureSpaces())
  act(() => result.current.request('sticker', false))
  tick()
  expect(result.current.space).toBeNull()
  tick(15000)
  expect(result.current.phase).toBe('releasing')
  act(() => result.current.request('toy', false))
  expect(result.current.space).toBeNull()
  act(() => result.current.released())
  expect(result.current.space).toBe('sticker')
  act(() => result.current.ready())
  tick()
  act(() => result.current.request('journal', false))
  tick()
  expect(result.current.space).toBeNull()
  act(() => result.current.released())
  expect(result.current.space).toBe('journal')
})

it('allows return after loading failure and supports reduced motion', () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  vi.useFakeTimers()
  const { result } = renderHook(() => useFeatureSpaces())
  act(() => result.current.request('window', false))
  tick(0)
  tick(15000)
  expect(result.current.phase).toBe('error')
  act(() => result.current.request('journal', false))
  tick(0)
  expect(result.current.space).toBe('journal')
  act(() => result.current.ready())
  tick(0)
  expect(result.current.phase).toBe('idle')
})
