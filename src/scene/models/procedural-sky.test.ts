import { describe, expect, it } from 'vitest'
import {
  advanceProceduralSky,
  createProceduralSkyMaterial,
  getSkyPlaneScale,
} from './procedural-sky'

describe('procedural sky material', () => {
  it('sizes the sky plane to fill wide and portrait viewports', () => {
    expect(getSkyPlaneScale({ width: 16, height: 9 })).toEqual([8, 4.5, 1])
    expect(getSkyPlaneScale({ width: 9, height: 16 })).toEqual([4.5, 8, 1])
  })

  it('creates independent opaque sky materials without external textures', () => {
    const first = createProceduralSkyMaterial()
    const second = createProceduralSkyMaterial()

    expect(first.uniforms.time?.value).toBe(0)
    expect(first.uniforms.time).not.toBe(second.uniforms.time)
    expect(first.transparent).toBe(false)
    expect(first.toneMapped).toBe(false)
    expect(Object.keys(first.uniforms)).toEqual(['time'])
    advanceProceduralSky(first, 0.02, false)
    expect(second.uniforms.time?.value).toBe(0)
    first.dispose()
    second.dispose()
  })
  it('caps frame jumps and freezes when reduced motion is enabled', () => {
    const material = createProceduralSkyMaterial()

    advanceProceduralSky(material, 1, false)
    expect(material.uniforms.time?.value).toBe(0.05)
    advanceProceduralSky(material, 0.04, true)
    expect(material.uniforms.time?.value).toBe(0.05)
    material.dispose()
  })
})
