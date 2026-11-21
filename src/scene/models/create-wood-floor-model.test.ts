import { expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { createWoodFloorModelAsync } from './create-wood-floor-model'

it.each([-5.025, 0])(
  'restores the original 42 by 33 floor at ground height %s without room resources',
  async (height) => {
    const model = await createWoodFloorModelAsync(height)
    expect(model.children.map((node) => node.name)).toEqual([
      'study-room-floor-underlay',
      'study-room-floor',
    ])
    const floor = model.getObjectByName('study-room-floor') as THREE.InstancedMesh
    const material = floor.material as THREE.MeshPhysicalMaterial
    expect(floor.count).toBe(38)
    expect(material.name).toBe('study-room-floor-wood')
    expect(material.map?.name).toBe('study-room-floor-albedo')
    expect(material.map?.repeat.toArray()).toEqual([1, 2.5])
    expect(material.roughness).toBe(0.82)
    const bounds = new THREE.Box3().setFromObject(model)
    expect(bounds.min.x).toBeCloseTo(-21)
    expect(bounds.max.x).toBeCloseTo(21)
    expect(bounds.min.z).toBeCloseTo(-16.5)
    expect(bounds.max.z).toBeCloseTo(16.5)
    expect(bounds.max.y).toBeCloseTo(height)
    expect(floor.getWorldPosition(new THREE.Vector3()).y).toBeCloseTo(height)
    const releaseGeometry = vi.spyOn(floor.geometry, 'dispose')
    const releaseInstances = vi.spyOn(floor, 'dispose')
    const releaseMaterial = vi.spyOn(material, 'dispose')
    const releaseTexture = vi.spyOn(material.map!, 'dispose')
    model.userData.dispose()
    for (const release of [releaseGeometry, releaseInstances, releaseMaterial, releaseTexture])
      expect(release).toHaveBeenCalledOnce()
  },
)

it('does not publish a floor after cancellation', async () => {
  const controller = new AbortController()
  controller.abort()
  await expect(createWoodFloorModelAsync(0, controller.signal)).rejects.toThrow()
})
