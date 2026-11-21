import { readFile } from 'node:fs/promises'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { describe, expect, it } from 'vitest'
import { createJournalDesk, createJournalNotebook, JOURNAL_NOTEBOOK } from './journal-models'
import { STUDY_ROOM_MODEL_SPEC } from './model-specs'

async function loadDeskAsset() {
  const bytes = await readFile('public/assets/dear-moments-desk.glb')
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
  return scene
}

describe('observatory journal models', () => {
  it('uses the imported desk and seats the notebook on its mat', async () => {
    const imported = await loadDeskAsset()
    const desk = createJournalDesk(imported)
    const book = createJournalNotebook()
    try {
      expect(desk.root).toBe(imported)
      const mat = desk.root.getObjectByName('sage-desk-mat')!
      const envelope = new THREE.Box3().setFromObject(book.root).expandByScalar(0.22)
      book.root.position.set(...JOURNAL_NOTEBOOK.position)
      book.root.rotation.y = JOURNAL_NOTEBOOK.rotationY
      book.root.updateMatrixWorld(true)
      for (const x of [envelope.min.x, envelope.max.x]) {
        for (const z of [envelope.min.z, envelope.max.z]) {
          const origin = book.root.localToWorld(new THREE.Vector3(x, 1, z))
          const ray = new THREE.Raycaster(origin, new THREE.Vector3(0, -1, 0))
          expect(ray.intersectObject(mat)[0]?.point.y).toBeCloseTo(JOURNAL_NOTEBOOK.position[1], 5)
        }
      }
      for (const name of ['fork-support', 'wedge-support']) {
        const support = desk.root.getObjectByName(name)!
        const bounds = new THREE.Box3().setFromObject(support, true)
        expect(bounds.min.y).toBeCloseTo(STUDY_ROOM_MODEL_SPEC.floorTopY, 1)
        expect(support.castShadow).toBe(true)
        expect(support.receiveShadow).toBe(true)
      }
    } finally {
      desk.dispose()
      book.dispose()
    }
  })

  it('fits the click target to the imported drawer face and moves only the drawer', async () => {
    const desk = createJournalDesk(await loadDeskAsset())
    try {
      const drawer = desk.root.getObjectByName('journal-center-drawer')!
      const face = drawer.getObjectByName('drawer-face')!
      const bracket = desk.root.getObjectByName('drawer-side-bracket')!
      const closedPosition = drawer.position.clone()
      const bracketPosition = bracket.getWorldPosition(new THREE.Vector3())
      const faceBounds = new THREE.Box3().setFromObject(face, true)
      const hitBounds = new THREE.Box3().setFromCenterAndSize(
        desk.drawerHitPosition,
        desk.drawerHitSize,
      )
      expect(hitBounds.min.distanceTo(faceBounds.min)).toBeCloseTo(0, 6)
      expect(hitBounds.max.distanceTo(faceBounds.max)).toBeCloseTo(0, 6)
      desk.setDrawerProgress(1)
      expect(drawer.position.toArray()).toEqual([
        closedPosition.x,
        closedPosition.y,
        closedPosition.z + 1.35,
      ])
      expect(bracket.getWorldPosition(new THREE.Vector3())).toEqual(bracketPosition)
      desk.setDrawerProgress(0)
      expect(drawer.position).toEqual(closedPosition)
    } finally {
      desk.dispose()
    }
  })

  it('opens the continuous cover ahead of the paper and reverses to the same closed shape', () => {
    const book = createJournalNotebook()
    try {
      const leather = book.root.getObjectByName('continuous-leather-cover') as THREE.Mesh
      const vertices = leather.geometry.getAttribute('position')
      const closed = vertices.array.slice()
      const upper = book.root.getObjectByName('upper-paper-insert')!
      const lower = book.root.getObjectByName('lower-paper-insert')!
      const closedPaperPosition = upper.getWorldPosition(new THREE.Vector3())
      book.setOpenProgress(0.12)
      expect(vertices.array).not.toEqual(closed)
      expect(upper.getWorldPosition(new THREE.Vector3())).toEqual(closedPaperPosition)
      book.setOpenProgress(1)
      book.root.updateMatrixWorld(true)
      const upperBounds = new THREE.Box3().setFromObject(upper)
      expect(upperBounds.max.x).toBeLessThan(new THREE.Box3().setFromObject(lower).min.x)
      expect(upperBounds.min.y).toBeGreaterThan(0)
      expect(new THREE.Box3().setFromObject(book.root, true).min.y).toBeCloseTo(0)
      book.setOpenProgress(0)
      expect(vertices.array).toEqual(closed)
      expect(upper.getWorldPosition(new THREE.Vector3())).toEqual(closedPaperPosition)
    } finally {
      book.dispose()
    }
  })
})
