import * as THREE from 'three'
import { expect, it, vi } from 'vitest'
import { createProceduralLake } from './procedural-lake'

it('renders ordered offscreen passes, restores renderer state, freezes and releases once', () => {
  const lake = createProceduralLake(16 / 9)
  const previous = new THREE.WebGLRenderTarget(10, 10)
  const draws: THREE.Material[] = []
  const renderer = {
    extensions: { has: () => true },
    autoClear: false,
    getRenderTarget: () => previous,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getViewport: (value: THREE.Vector4) => value.set(1, 2, 3, 4),
    getScissor: (value: THREE.Vector4) => value.set(5, 6, 7, 8),
    getScissorTest: () => true,
    setRenderTarget: vi.fn(),
    setViewport: vi.fn(),
    setScissor: vi.fn(),
    setScissorTest: vi.fn(),
    render: vi.fn((scene: THREE.Scene) => {
      draws.push((scene.children[0] as THREE.Mesh).material as THREE.Material)
    }),
  }
  lake.update(renderer as unknown as THREE.WebGLRenderer, 1, false)
  expect(draws).toHaveLength(2)
  expect(draws[0]).not.toBe(draws[1])
  expect(lake.material.uniforms.iTime!.value).toBe(0.05)
  expect(renderer.setRenderTarget).toHaveBeenLastCalledWith(previous, 0, 0)
  expect(renderer.setViewport).toHaveBeenCalledWith(new THREE.Vector4(1, 2, 3, 4))
  expect(renderer.setScissorTest).toHaveBeenLastCalledWith(true)
  expect(renderer.autoClear).toBe(false)
  lake.update(renderer as unknown as THREE.WebGLRenderer, 1, true)
  expect(renderer.render).toHaveBeenCalledTimes(2)
  renderer.render.mockImplementation(() => {
    throw new Error('render failure')
  })
  expect(() => lake.update(renderer as unknown as THREE.WebGLRenderer, 0.02, false)).toThrow(
    'render failure',
  )
  expect(renderer.setRenderTarget).toHaveBeenLastCalledWith(previous, 0, 0)
  expect(renderer.autoClear).toBe(false)
  const dispose = vi.spyOn(lake.material, 'dispose')
  const targetTexture = lake.material.uniforms.iChannel0!.value as THREE.Texture
  expect(targetTexture.type).toBe(THREE.HalfFloatType)
  lake.dispose()
  lake.dispose()
  expect(dispose).toHaveBeenCalledTimes(1)
  previous.dispose()
})
