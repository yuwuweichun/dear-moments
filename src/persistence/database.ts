import Dexie, { type EntityTable } from 'dexie'

import type { DailyEntry } from '../domain/daily-entry'
import type { BoardPlacement } from '../domain/sticker-board'
import type {
  StickerDefinition,
  StickerInstance,
  StickerRenderAsset,
  StickerSourceAsset,
} from '../domain/sticker'

interface LegacyStickerInstance {
  id: string
  definitionId: string
  position: { x: number; z: number }
  rotationY: number
  createdAt: string
  updatedAt: string
  surface?: 'desk'
}

export class DearMomentsDatabase extends Dexie {
  dailyEntries!: EntityTable<DailyEntry, 'date'>
  stickerDefinitions!: EntityTable<StickerDefinition, 'id'>
  stickerInstances!: EntityTable<StickerInstance, 'id'>
  stickerRenderAssets!: EntityTable<StickerRenderAsset, 'id'>
  stickerSourceAssets!: EntityTable<StickerSourceAsset, 'id'>
  boardPlacements!: EntityTable<BoardPlacement, 'id'>

  constructor(name = 'dear-moments') {
    super(name)

    this.version(1).stores({
      dailyEntries: 'date, updatedAt',
    })

    this.version(2).stores({
      dailyEntries: 'date, updatedAt',
      stickerDefinitions: 'id, kind, sourceEntryDate, createdAt',
      stickerInstances: 'id, definitionId, updatedAt',
      stickerRenderAssets: 'id, upstreamCommit',
    })

    this.version(3)
      .stores({
        dailyEntries: 'date, updatedAt',
        stickerDefinitions: 'id, kind, createdAt',
        stickerInstances: 'id, surface, [surface+journalDate], definitionId, updatedAt',
        stickerRenderAssets: 'id, upstreamCommit',
        stickerSourceAssets: 'id, createdAt',
      })
      .upgrade(async (transaction) => {
        await transaction
          .table<LegacyStickerInstance>('stickerInstances')
          .toCollection()
          .modify((instance) => {
            if (!instance.surface) instance.surface = 'desk'
          })
      })

    this.version(4).stores({
      dailyEntries: 'date, updatedAt',
      stickerDefinitions: 'id, kind, createdAt',
      stickerInstances: 'id, surface, [surface+journalDate], definitionId, updatedAt',
      stickerRenderAssets: 'id, upstreamCommit',
      stickerSourceAssets: 'id, createdAt',
      notebookCoverSettings: 'id, updatedAt',
    })

    this.version(5).stores({
      dailyEntries: 'date, updatedAt',
      stickerDefinitions: 'id, kind, createdAt',
      stickerInstances: 'id, surface, [surface+journalDate], definitionId, updatedAt',
      stickerRenderAssets: 'id, upstreamCommit',
      stickerSourceAssets: 'id, createdAt',
      notebookCoverSettings: 'id, updatedAt',
      sceneColorPresets: 'id, &name, createdAt',
    })

    this.version(6)
      .stores({
        dailyEntries: 'date, updatedAt',
        stickerDefinitions: 'id, kind, createdAt',
        stickerInstances: 'id, surface, [surface+journalDate], definitionId, updatedAt',
        stickerRenderAssets: 'id, upstreamCommit',
        stickerSourceAssets: 'id, createdAt',
        notebookCoverSettings: 'id, updatedAt',
        sceneColorPresets: 'id, &name, createdAt',
      })
      .upgrade(async (transaction) => {
        // The approved reset runs only during upgrade, never on normal startup.
        for (const table of [
          'stickerInstances',
          'stickerDefinitions',
          'stickerSourceAssets',
          'stickerRenderAssets',
        ]) {
          await transaction.table(table).clear()
        }
      })
    this.version(7).stores({
      boardPlacements: 'id, &definitionId, createdAt, updatedAt',
    })
    this.version(8).stores({
      dailyEntries: 'date, updatedAt',
      stickerDefinitions: 'id, kind, createdAt',
      stickerInstances: 'id, surface, [surface+journalDate], definitionId, updatedAt',
      stickerRenderAssets: 'id, upstreamCommit',
      stickerSourceAssets: 'id, createdAt',
      // Retain saved labels after removing the editor.
      notebookCoverSettings: 'id, updatedAt',
      boardPlacements: 'id, &definitionId, createdAt, updatedAt',
    })
  }
}

export const database = new DearMomentsDatabase()
