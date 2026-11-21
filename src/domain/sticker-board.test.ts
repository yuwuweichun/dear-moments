import { describe, expect, it } from 'vitest'
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  boardStickerSize,
  defaultBoardTransform,
  normalizeBoardTransform,
} from './sticker-board'

describe('board bounds', () => {
  it('keeps all rotated corners inside the board for wide, tall and square stickers at every rotation and scale', () => {
    for (const [width, height] of [
      [800, 80],
      [80, 800],
      [200, 200],
    ]) {
      for (let degrees = 0; degrees < 360; degrees += 15) {
        for (const scale of [0.5, 1, 2]) {
          for (const position of [
            { x: -5, y: -3 },
            { x: 7, y: 4 },
            { x: 0, y: 1 },
          ]) {
            const transform = normalizeBoardTransform(
              { position, rotation: (degrees * Math.PI) / 180, scale },
              width!,
              height!,
            )
            const size = boardStickerSize(width!, height!, scale)
            for (const x of [-size.width / 2, size.width / 2])
              for (const y of [-size.height / 2, size.height / 2]) {
                const rotatedX = x * Math.cos(transform.rotation) - y * Math.sin(transform.rotation)
                const rotatedY = x * Math.sin(transform.rotation) + y * Math.cos(transform.rotation)
                expect(
                  Math.abs((transform.position.x - 0.5) * BOARD_WIDTH + rotatedX),
                ).toBeLessThanOrEqual(BOARD_WIDTH / 2 + 1e-10)
                expect(
                  Math.abs((transform.position.y - 0.5) * BOARD_HEIGHT + rotatedY),
                ).toBeLessThanOrEqual(BOARD_HEIGHT / 2 + 1e-10)
              }
          }
        }
      }
    }
  })
  it('normalizes invalid numeric input and rejects invalid asset dimensions', () => {
    expect(
      normalizeBoardTransform(
        { position: { x: NaN, y: Infinity }, rotation: NaN, scale: NaN },
        100,
        100,
      ),
    ).toEqual(defaultBoardTransform())
    expect(
      normalizeBoardTransform(
        { ...defaultBoardTransform(), scale: 8, rotation: -Math.PI / 2 },
        100,
        100,
      ),
    ).toMatchObject({ scale: 2, rotation: Math.PI * 1.5 })
    expect(() => normalizeBoardTransform(defaultBoardTransform(), 0, 100)).toThrow('尺寸无效')
  })
})
