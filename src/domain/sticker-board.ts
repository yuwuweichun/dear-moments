import { normalizeStickerRotation, normalizeStickerScale, STICKER_MAX_EDGE } from './sticker'

export const BOARD_WIDTH = 12
export const BOARD_HEIGHT = 8

export interface BoardTransform {
  position: { x: number; y: number }
  rotation: number
  scale: number
}

export interface BoardPlacement extends BoardTransform {
  id: string
  definitionId: string
  createdAt: string
  updatedAt: string
}

export const defaultBoardTransform = (): BoardTransform => ({
  position: { x: 0.5, y: 0.5 },
  rotation: 0,
  scale: 1,
})

export function boardStickerSize(width: number, height: number, scale: number) {
  const aspect = width / height
  const edge = STICKER_MAX_EDGE * normalizeStickerScale(scale)
  return {
    width: aspect >= 1 ? edge : edge * aspect,
    height: aspect >= 1 ? edge / aspect : edge,
  }
}

export function normalizeBoardTransform(
  transform: BoardTransform,
  width: number,
  height: number,
): BoardTransform {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
    throw new Error('贴纸尺寸无效。')
  const scale = normalizeStickerScale(transform.scale)
  const rotation = normalizeStickerRotation(transform.rotation)
  const size = boardStickerSize(width, height, scale)
  const cos = Math.abs(Math.cos(rotation))
  const sin = Math.abs(Math.sin(rotation))
  const marginX = (size.width * cos + size.height * sin) / (2 * BOARD_WIDTH)
  const marginY = (size.width * sin + size.height * cos) / (2 * BOARD_HEIGHT)
  const clamp = (value: number, margin: number) =>
    Math.min(1 - margin, Math.max(margin, Number.isFinite(value) ? value : 0.5))
  return {
    scale,
    rotation,
    position: {
      x: clamp(transform.position.x, marginX),
      y: clamp(transform.position.y, marginY),
    },
  }
}
