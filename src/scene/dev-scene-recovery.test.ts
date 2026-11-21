import { afterEach, expect, it, vi } from 'vitest'
import { clearSceneReloadAttempt, reloadSceneOnceInDevelopment } from './dev-scene-recovery'

afterEach(() => window.sessionStorage.clear())

it('reloads once in development and clears the guard after recovery', () => {
  const reload = vi.fn()
  expect(reloadSceneOnceInDevelopment(true, window.sessionStorage, reload)).toBe(true)
  expect(reloadSceneOnceInDevelopment(true, window.sessionStorage, reload)).toBe(false)
  expect(reload).toHaveBeenCalledOnce()
  clearSceneReloadAttempt(window.sessionStorage)
  expect(reloadSceneOnceInDevelopment(true, window.sessionStorage, reload)).toBe(true)
})

it('does not reload in production or when session storage is unavailable', () => {
  const reload = vi.fn()
  expect(reloadSceneOnceInDevelopment(false, window.sessionStorage, reload)).toBe(false)
  expect(
    reloadSceneOnceInDevelopment(
      true,
      {
        getItem: () => null,
        setItem: () => {
          throw new Error('storage blocked')
        },
      },
      reload,
    ),
  ).toBe(false)
  expect(reload).not.toHaveBeenCalled()
})
