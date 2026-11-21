import 'fake-indexeddb/auto'

import { afterEach, expect, it } from 'vitest'

import type { LocalDate } from '../domain/daily-entry'
import { DearMomentsDatabase } from './database'
import { DexieDailyEntryRepository } from './daily-entry-repository'

let database: DearMomentsDatabase | undefined

afterEach(async () => {
  if (!database) return
  database.close()
  await database.delete()
  database = undefined
})

it('opens the renamed default database and restores data after reopening', async () => {
  database = new DearMomentsDatabase()
  expect(database.name).toBe('dear-moments')
  const date = '2026-11-16' as LocalDate
  const entry = await new DexieDailyEntryRepository(database).save(
    date,
    '留下这一刻',
    'Dear Moments',
  )
  database.close()

  database = new DearMomentsDatabase()
  await expect(new DexieDailyEntryRepository(database).getByDate(date)).resolves.toEqual(entry)
  expect(database.verno).toBe(8)
})
