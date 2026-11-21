import { afterEach, expect, it, vi } from 'vitest'
import {
  claimLoadingWork,
  holdLoadingWork,
  loadingWorkAllowed,
  loadingWorkBusy,
  scheduleLoadingWork,
  waitForLoadingWork,
} from './loading-work'

afterEach(() => vi.useRealTimers())

it('blocks work while playing, resumes queued work once, and enforces the window deadline', async () => {
  vi.useFakeTimers()
  const gate = claimLoadingWork()
  const work = vi.fn()
  const cancel = scheduleLoadingWork(work)
  const waiting = waitForLoadingWork()
  expect(work).not.toHaveBeenCalled()
  gate.open(performance.now() + 3000)
  await waiting
  expect(work).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(3000)
  expect(loadingWorkAllowed()).toBe(false)
  gate.close()
  gate.open()
  expect(work).toHaveBeenCalledTimes(1)
  cancel()
  gate.release()
})

it('cancels paused work and wakes aborted waiters without executing their callbacks', async () => {
  const gate = claimLoadingWork()
  const work = vi.fn()
  scheduleLoadingWork(work)()
  const controller = new AbortController()
  const pending = waitForLoadingWork(controller.signal)
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  gate.release()
  expect(work).not.toHaveBeenCalled()
})

it('releases only the current owner and bounds the import lock with an idempotent release', () => {
  const previous = claimLoadingWork()
  const current = claimLoadingWork()
  previous.release()
  expect(loadingWorkAllowed()).toBe(false)
  const release = holdLoadingWork()
  expect(loadingWorkBusy()).toBe(true)
  release()
  release()
  expect(loadingWorkBusy()).toBe(false)
  current.release()
  expect(loadingWorkAllowed()).toBe(true)
})
