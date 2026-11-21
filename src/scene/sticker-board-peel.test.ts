import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  createStickerAlphaMask,
  createStickerPeelMaterials,
  beginStickerPeelExit,
  hitStickerPeelEdge,
  solveStickerPeelDepth,
  STICKER_ENTRANCE_DURATION,
  STICKER_EXIT_DURATION,
  STICKER_SNAP_THRESHOLD,
  stepStickerPeelAnimation,
  stepStickerPeelSpring,
  stickerPeelBaseRadius,
  stickerPeelExtent,
  stickerPeelModel,
} from './sticker-board-peel'

function mask(width: number, height: number, opaque: (x: number, y: number) => boolean) {
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) rgba[(y * width + x) * 4 + 3] = opaque(x, y) ? 255 : 0
  return createStickerAlphaMask(rgba, width, height)
}

describe('sticker board peel', () => {
  it('hits the real exterior silhouette but not a transparent hole', () => {
    const alpha = mask(
      16,
      16,
      (x, y) => x >= 2 && x <= 13 && y >= 2 && y <= 13 && !(x >= 6 && x <= 9 && y >= 6 && y <= 9),
    )
    const outer = hitStickerPeelEdge({ x: -0.88, y: 0 }, { width: 2, height: 2 }, alpha, 100)
    expect(outer?.local.x).toBeCloseTo(-0.73, 1)
    expect(outer?.inward.x).toBeGreaterThan(0.8)
    expect(hitStickerPeelEdge({ x: -0.125, y: 0 }, { width: 2, height: 2 }, alpha, 100)).toBeNull()
  })

  it('uses silhouette support points for the peel extent and inverts pointer projection', () => {
    const alpha = mask(20, 10, (x, y) => x >= 2 && x <= 17 && y >= 1 && y <= 8)
    const origin = new THREE.Vector2(-0.8, 0)
    const direction = new THREE.Vector2(1, 0)
    const size = { width: 2, height: 1 }
    const extent = stickerPeelExtent(origin, direction, size, alpha)
    const radius = stickerPeelBaseRadius(size)
    const wanted = extent * 0.63
    const model = stickerPeelModel(wanted, extent, radius)
    expect(extent).toBeGreaterThan(1.5)
    expect(solveStickerPeelDepth(model.projection, extent, radius)).toBeCloseTo(wanted, 3)
  })

  it('returns to the board with the upstream fixed-step spring', () => {
    let spring = { depth: 1.2, velocity: 0, target: 0, active: true }
    for (let frame = 0; frame < 240 && spring.active; frame += 1)
      spring = stepStickerPeelSpring(spring, 1 / 60, 1.6, false)
    expect(spring).toEqual({ depth: 0, velocity: 0, target: 0, active: false })
    expect(
      stepStickerPeelSpring({ depth: 1, velocity: 3, target: 0, active: true }, 1 / 60, 1.6, true)
        .depth,
    ).toBe(0)
  })

  it('uses the upstream snap threshold, exit timing, and entrance timing', () => {
    expect(STICKER_SNAP_THRESHOLD).toBe(0.74)
    let animation = beginStickerPeelExit({ x: -1, y: 0 })
    for (let elapsed = 0; elapsed < STICKER_EXIT_DURATION - 1 / 60; elapsed += 1 / 60) {
      animation = stepStickerPeelAnimation(animation, 1 / 60, 12, false)
    }
    expect(animation.phase).toBe('exiting')
    animation = stepStickerPeelAnimation(animation, 1 / 60, 12, false)
    expect(animation.phase).toBe('entering')
    expect(animation.offset).toEqual({ x: 0, y: 0 })
    for (let elapsed = 0; elapsed < STICKER_ENTRANCE_DURATION + 1 / 60; elapsed += 1 / 60) {
      animation = stepStickerPeelAnimation(animation, 1 / 60, 12, false)
    }
    expect(animation.phase).toBe('idle')
    expect(
      stepStickerPeelAnimation(beginStickerPeelExit({ x: 1, y: 0 }), 1 / 60, 12, true).phase,
    ).toBe('idle')
  })

  it('creates one double-sided peel material plus residue and alpha depth paths', () => {
    const resources = createStickerPeelMaterials(new THREE.Texture(), {
      width: 2,
      height: 1,
    })
    expect(resources.material.side).toBe(THREE.DoubleSide)
    expect(resources.material.vertexShader).toContain('deformSticker')
    expect(resources.material.vertexShader).toContain('uDetachedTension')
    expect(resources.material.vertexShader).toContain('scaleEntranceSlice')
    expect(resources.material.fragmentShader).toContain('uEntranceSweep')
    expect(resources.residue.fragmentShader).toContain('vReveal')
    expect(resources.depth.fragmentShader).toContain('packDepthToRGBA')
    for (const material of [resources.material, resources.residue, resources.depth]) {
      for (const shader of [material.vertexShader, material.fragmentShader]) {
        // Match Three.js include preprocessing: directives must start their own line.
        const expanded = shader.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, name: string) => {
          expect(THREE.ShaderChunk).toHaveProperty(name)
          return ''
        })
        expect(expanded).not.toContain('#include')
      }
    }
    resources.material.dispose()
    resources.residue.dispose()
    resources.depth.dispose()
  })
})
