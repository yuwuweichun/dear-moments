import {
  STICKER_FORGE_COMMIT,
  normalizeStickerText,
  type StickerDefinition,
  type StickerDraft,
  type StickerRenderAsset,
} from '../domain/sticker'
import { database, type DearMomentsDatabase } from './database'

export interface StickerArtwork {
  definition: StickerDefinition
  asset: StickerRenderAsset
}

export interface StickerArtworkRepository {
  list(): Promise<StickerArtwork[]>
  save(draft: StickerDraft): Promise<StickerArtwork>
}

export class DexieStickerArtworkRepository implements StickerArtworkRepository {
  constructor(private readonly db: DearMomentsDatabase = database) {}

  async list(): Promise<StickerArtwork[]> {
    return this.db.transaction(
      'r',
      this.db.stickerDefinitions,
      this.db.stickerRenderAssets,
      async () => {
        const definitions = await this.db.stickerDefinitions
          .orderBy('createdAt')
          .reverse()
          .toArray()
        const works = await Promise.all(
          definitions.map(async (definition) => {
            if (typeof definition.previewAssetId !== 'string' || !definition.previewAssetId)
              return null
            const asset = await this.db.stickerRenderAssets.get(definition.previewAssetId)
            return asset ? { definition, asset } : null
          }),
        )
        return works.filter((work): work is StickerArtwork => work !== null)
      },
    )
  }

  async save(draft: StickerDraft): Promise<StickerArtwork> {
    const id = crypto.randomUUID()
    const previewAssetId = crypto.randomUUID()
    const sourceAssetId = crypto.randomUUID()
    const createdAt = new Date().toISOString()
    const base = { id, previewAssetId, createdAt, forge: draft.forge }
    const definition: StickerDefinition =
      draft.kind === 'text'
        ? {
            ...base,
            kind: 'text',
            source: {
              ...draft.source,
              text: normalizeStickerText(draft.source.text),
            },
          }
        : {
            ...base,
            kind: 'image',
            source: {
              assetId: sourceAssetId,
              name: draft.source.name,
              cutoutMode: draft.source.cutoutMode,
            },
          }
    const asset: StickerRenderAsset = {
      id: previewAssetId,
      ...draft.preview,
      upstreamCommit: STICKER_FORGE_COMMIT,
    }
    await this.db.transaction(
      'rw',
      this.db.stickerDefinitions,
      this.db.stickerRenderAssets,
      this.db.stickerSourceAssets,
      async () => {
        if (draft.kind === 'image')
          await this.db.stickerSourceAssets.add({
            id: sourceAssetId,
            ...draft.source.asset,
            createdAt,
          })
        await this.db.stickerDefinitions.add(definition)
        await this.db.stickerRenderAssets.add(asset)
      },
    )
    return { definition, asset }
  }
}

export const stickerArtworkRepository = new DexieStickerArtworkRepository()
