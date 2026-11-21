import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, expect, it } from 'vitest'
import type { StickerDraft } from '../domain/sticker'
import { DearMomentsDatabase } from './database'
import { DexieStickerArtworkRepository } from './sticker-artwork-repository'

const names: string[] = []
afterEach(async () => {
  for (const name of names.splice(0)) await Dexie.delete(name)
})
const draft: StickerDraft = {
  kind: 'text',
  source: {
    text: '新作品',
    color: '#19191d',
    fontFamily: 'Arial',
    fontWeight: 900,
  },
  forge: {
    material: 'original',
    materialIntensity: 0.86,
    outlineColor: '#ffffff',
    outlineWidth: 14,
  },
  preview: {
    blob: new Blob(['png']),
    mimeType: 'image/png',
    width: 50,
    height: 30,
  },
}
const schema = {
  dailyEntries: 'date, updatedAt',
  stickerDefinitions: 'id, kind, createdAt',
  stickerInstances: 'id, surface, [surface+journalDate], definitionId, updatedAt',
  stickerRenderAssets: 'id, upstreamCommit',
  stickerSourceAssets: 'id, createdAt',
  notebookCoverSettings: 'id, updatedAt',
}

async function seedLegacy() {
  const name = `artwork-${crypto.randomUUID()}`
  names.push(name)
  const legacy = new Dexie(name)
  legacy.version(5).stores(schema)
  await legacy.table('dailyEntries').add({ date: '2026-11-15', text: '保留正文' })
  await legacy.table('notebookCoverSettings').add({ id: 'primary', label: '保留铭牌' })
  for (const surface of ['desk', 'journal', 'wall']) {
    await legacy.table('stickerInstances').add({ id: surface, surface })
    for (const table of ['stickerDefinitions', 'stickerSourceAssets', 'stickerRenderAssets']) {
      await legacy.table(table).add({ id: surface })
    }
  }
  legacy.close()
  return name
}

it('clears only legacy stickers once, then preserves independent text and image works across reopen', async () => {
  const name = await seedLegacy()
  let db = new DearMomentsDatabase(name)
  await db.open()
  expect(db.verno).toBe(8)
  for (const table of [
    'stickerInstances',
    'stickerDefinitions',
    'stickerSourceAssets',
    'stickerRenderAssets',
  ]) {
    expect(await db.table(table).count()).toBe(0)
  }
  expect(await db.dailyEntries.get('2026-11-15')).toMatchObject({
    text: '保留正文',
  })
  expect(await db.table('notebookCoverSettings').get('primary')).toMatchObject({
    label: '保留铭牌',
  })
  const repo = new DexieStickerArtworkRepository(db)
  const text = await repo.save(draft)
  const image = await repo.save({
    kind: 'image',
    source: { asset: draft.preview, cutoutMode: 'manual', name: '图片' },
    forge: draft.forge,
    preview: draft.preview,
  })
  expect(await db.stickerInstances.count()).toBe(0)
  db.close()
  db = new DearMomentsDatabase(name)
  const restored = await new DexieStickerArtworkRepository(db).list()
  expect(restored.map((work) => work.definition.id).sort()).toEqual(
    [text.definition.id, image.definition.id].sort(),
  )
  expect(
    restored.find((work) => work.definition.id === text.definition.id)?.definition.source,
  ).toMatchObject({ text: '新作品' })
  expect(await db.stickerSourceAssets.count()).toBe(1)
  expect(await db.stickerRenderAssets.count()).toBe(2)
  expect(await db.dailyEntries.count()).toBe(1)
  db.close()
})

it('rolls back the entire legacy cleanup when the upgrade fails', async () => {
  const name = await seedLegacy()
  const db = new DearMomentsDatabase(name)
  db.version(6).upgrade(() => {
    throw new Error('migration failure')
  })
  await expect(db.open()).rejects.toThrow('migration failure')
  db.close()
  const old = new Dexie(name)
  old.version(5).stores(schema)
  await old.open()
  expect(old.verno).toBe(5)
  for (const table of [
    'stickerInstances',
    'stickerDefinitions',
    'stickerSourceAssets',
    'stickerRenderAssets',
  ]) {
    expect(await old.table(table).count()).toBe(3)
  }
  expect(await old.table('dailyEntries').count()).toBe(1)
  old.close()
})

it('rolls back assets and definitions together when saving fails', async () => {
  const name = `artwork-${crypto.randomUUID()}`
  names.push(name)
  const db = new DearMomentsDatabase(name)
  db.stickerRenderAssets.hook('creating', () => {
    throw new Error('write failure')
  })
  await expect(new DexieStickerArtworkRepository(db).save(draft)).rejects.toThrow('write failure')
  expect(await db.stickerDefinitions.count()).toBe(0)
  expect(await db.stickerRenderAssets.count()).toBe(0)
  db.close()
})
