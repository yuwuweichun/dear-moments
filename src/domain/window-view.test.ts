import { expect, it } from 'vitest'
import {
  readWindowViewPreference,
  writeWindowViewPreference,
  WINDOW_VIEW_STORAGE_KEY,
} from './window-view'

it('restores a saved lake view and falls back to sky for invalid or unavailable storage', () => {
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value)
    },
  }
  expect(readWindowViewPreference(storage)).toBe('sky')
  writeWindowViewPreference(storage, 'lake')
  expect(readWindowViewPreference(storage)).toBe('lake')
  values.set(WINDOW_VIEW_STORAGE_KEY, 'unknown')
  expect(readWindowViewPreference(storage)).toBe('sky')
  expect(
    readWindowViewPreference({
      getItem: () => {
        throw new Error('blocked')
      },
    }),
  ).toBe('sky')
  expect(() =>
    writeWindowViewPreference(
      {
        setItem: () => {
          throw new Error('blocked')
        },
      },
      'lake',
    ),
  ).not.toThrow()
})
