import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, expect, it } from 'vitest'
import { defaultBoardTransform } from '../domain/sticker-board'
import type { StickerDraft } from '../domain/sticker'
import { DearMomentsDatabase } from './database'
import { DexieStickerArtworkRepository } from './sticker-artwork-repository'
import { DexieStickerBoardRepository } from './sticker-board-repository'

const names: string[] = []
afterEach(async () => {
  for (const name of names.splice(0)) await Dexie.delete(name)
})
const draft: StickerDraft = {
  kind: 'text',
  source: {
    text: '保留作品',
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
    width: 80,
    height: 50,
  },
}

it('upgrades v6 without deleting works or non-sticker data and restores placements after database reopen', async () => {
  const name = `board-${crypto.randomUUID()}`
  names.push(name)
  const old = new Dexie(name)
  old.version(6).stores({
    dailyEntries: 'date, updatedAt',
    stickerDefinitions: 'id, kind, createdAt',
    stickerInstances: 'id, surface, [surface+journalDate], definitionId, updatedAt',
    stickerRenderAssets: 'id, upstreamCommit',
    stickerSourceAssets: 'id, createdAt',
    notebookCoverSettings: 'id, updatedAt',
  })
  await old.table('stickerDefinitions').put({
    id: 'old-work',
    kind: 'text',
    source: draft.source,
    forge: draft.forge,
    previewAssetId: 'old-png',
    createdAt: '2026-11-16',
  })
  await old.table('stickerRenderAssets').put({ id: 'old-png', ...draft.preview })
  await old.table('stickerSourceAssets').put({ id: 'old-source', ...draft.preview })
  await old.table('dailyEntries').put({ date: '2026-11-16', text: '正文' })
  await old.table('notebookCoverSettings').put({ id: 'primary', label: '铭牌' })
  old.close()
  let db = new DearMomentsDatabase(name)
  try {
    let repo = new DexieStickerBoardRepository(db)
    expect(await repo.list()).toEqual([])
    expect(db.verno).toBe(8)
    expect((await new DexieStickerArtworkRepository(db).list())[0]?.definition.id).toBe('old-work')
    const placed = await repo.save('old-work', {
      position: { x: 0.2, y: 0.3 },
      scale: 1.5,
      rotation: Math.PI / 4,
    })
    const updated = await repo.save('old-work', {
      ...placed,
      position: { x: 0.7, y: 0.6 },
    })
    expect(updated.id).toBe(placed.id)
    expect(updated.createdAt).toBe(placed.createdAt)
    expect(await db.boardPlacements.count()).toBe(1)
    db.close()
    db = new DearMomentsDatabase(name)
    repo = new DexieStickerBoardRepository(db)
    expect(await repo.list()).toEqual([updated])
    for (const table of [
      'stickerDefinitions',
      'stickerRenderAssets',
      'stickerSourceAssets',
      'dailyEntries',
      'notebookCoverSettings',
    ])
      expect(await db.table(table).count()).toBe(1)
  } finally {
    db.close()
  }
})

it('rejects missing assets and rolls back failed placement writes without losing the artwork', async () => {
  const name = `board-${crypto.randomUUID()}`
  names.push(name)
  const db = new DearMomentsDatabase(name)
  try {
    const work = await new DexieStickerArtworkRepository(db).save(draft)
    const repo = new DexieStickerBoardRepository(db)
    await expect(repo.save('missing', defaultBoardTransform())).rejects.toThrow('无法读取')
    db.boardPlacements.hook('creating', () => {
      throw new Error('disk full')
    })
    await expect(repo.save(work.definition.id, defaultBoardTransform())).rejects.toThrow(
      'disk full',
    )
    expect(await repo.list()).toEqual([])
    expect(await db.stickerDefinitions.count()).toBe(1)
    expect(await db.stickerRenderAssets.count()).toBe(1)
  } finally {
    db.close()
  }
})
