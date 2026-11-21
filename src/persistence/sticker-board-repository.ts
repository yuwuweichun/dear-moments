import {
  normalizeBoardTransform,
  type BoardPlacement,
  type BoardTransform,
} from '../domain/sticker-board'
import { database, type DearMomentsDatabase } from './database'

export interface StickerBoardRepository {
  list(): Promise<BoardPlacement[]>
  save(definitionId: string, transform: BoardTransform): Promise<BoardPlacement>
}

export class DexieStickerBoardRepository implements StickerBoardRepository {
  constructor(private readonly db: DearMomentsDatabase = database) {}

  list() {
    return this.db.boardPlacements.orderBy('createdAt').toArray()
  }

  async save(definitionId: string, transform: BoardTransform): Promise<BoardPlacement> {
    return this.db.transaction(
      'rw',
      this.db.boardPlacements,
      this.db.stickerDefinitions,
      this.db.stickerRenderAssets,
      async () => {
        const definition = await this.db.stickerDefinitions.get(definitionId)
        const asset =
          definition && (await this.db.stickerRenderAssets.get(definition.previewAssetId))
        if (!asset) throw new Error('贴纸暂时无法读取，请重试。')
        const previous = await this.db.boardPlacements
          .where('definitionId')
          .equals(definitionId)
          .first()
        const now = new Date().toISOString()
        const placement: BoardPlacement = {
          id: previous?.id ?? crypto.randomUUID(),
          definitionId,
          createdAt: previous?.createdAt ?? now,
          updatedAt: now,
          ...normalizeBoardTransform(transform, asset.width, asset.height),
        }
        await this.db.boardPlacements.put(placement)
        return placement
      },
    )
  }
}

export const stickerBoardRepository = new DexieStickerBoardRepository()
