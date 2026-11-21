import { act, render } from '@testing-library/react'
import * as THREE from 'three'
import { afterEach, expect, it, vi } from 'vitest'
import {
  advanceJokeBearBounce,
  createJokeBearBounce,
  getJokeBearHit,
  playJokeBearSoundOnHit,
} from './jokebear-interaction'

const runtime = vi.hoisted(() => ({
  createRoom: vi.fn(),
  pending: [] as {
    resolve: (value: { scene: THREE.Group }) => void
    reject: (error: Error) => void
  }[],
}))
vi.mock('@react-three/fiber', () => ({ extend: vi.fn(), useFrame: vi.fn() }))
vi.mock('./models/create-study-room-shell-model', () => ({
  createStudyRoomShellModelAsync: async () => runtime.createRoom(),
}))
vi.mock('three/addons/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {
    loadAsync() {
      return new Promise((resolve, reject) => runtime.pending.push({ resolve, reject }))
    }
  },
}))
import { StudyRoomShell } from './DeskScene'

afterEach(() => {
  vi.useRealTimers()
  runtime.pending.length = 0
})

it('opens the space by default while retaining the floor and leaving the saved lake dormant', async () => {
  vi.useFakeTimers()
  const room = new THREE.Group()
  const hiddenNames = [
    'study-room-walls',
    'study-room-ceiling-background-blocker',
    'study-room-ceiling-tray',
    'study-room-baseboards',
    'study-room-north-window',
  ]
  for (const name of [...hiddenNames, 'study-room-floor']) {
    const node = new THREE.Group()
    node.name = name
    room.add(node)
  }
  const sky = new THREE.ShaderMaterial()
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(15, 10.5), sky)
  backdrop.name = 'study-room-window-outdoor-backdrop'
  room.getObjectByName('study-room-north-window')!.add(backdrop)
  room.userData.dispose = vi.fn()
  runtime.createRoom.mockReset().mockReturnValue(room)
  const view = render(
    <StudyRoomShell
      onReadyChange={vi.fn()}
      onPlayJokeBearSfx={vi.fn()}
      wallpaperThemeId="plain"
      windowViewId="lake"
      reducedMotion={false}
    />,
  )
  await act(async () => {})
  act(() => vi.advanceTimersByTime(8000))
  await act(async () => {})
  for (const name of hiddenNames) expect(room.getObjectByName(name)!.visible).toBe(false)
  expect(room.getObjectByName('study-room-floor')!.visible).toBe(true)
  expect(backdrop.material).toBe(sky)
  view.unmount()
  expect(room.userData.dispose).toHaveBeenCalledOnce()
  sky.dispose()
  backdrop.geometry.dispose()
})

it('switches only the window material and restores sky without reloading the room', async () => {
  vi.useFakeTimers()
  const room = new THREE.Group()
  const sky = new THREE.ShaderMaterial()
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(15, 10.5), sky)
  backdrop.name = 'study-room-window-outdoor-backdrop'
  room.add(backdrop)
  room.userData.dispose = vi.fn()
  runtime.createRoom.mockReset().mockReturnValue(room)
  const props = {
    onReadyChange: vi.fn(),
    onPlayJokeBearSfx: vi.fn(),
    wallpaperThemeId: 'plain' as const,
    reducedMotion: false,
  }
  const view = render(<StudyRoomShell openSpace={false} {...props} windowViewId="sky" />)
  await act(async () => {})
  act(() => vi.advanceTimersByTime(8000))
  await act(async () => {})
  expect(backdrop.material).toBe(sky)
  view.rerender(<StudyRoomShell openSpace={false} {...props} windowViewId="lake" />)
  expect(backdrop.material.name).toBe('study-room-window-lake')
  const releaseLake = vi.spyOn(backdrop.material, 'dispose')
  view.rerender(<StudyRoomShell openSpace={false} {...props} windowViewId="sky" />)
  expect(backdrop.material).toBe(sky)
  expect(releaseLake).toHaveBeenCalledTimes(1)
  expect(runtime.createRoom).toHaveBeenCalledTimes(1)
  view.unmount()
  sky.dispose()
  backdrop.geometry.dispose()
})

it('retains the old room until replacement, rejects late results, and releases resources once', async () => {
  const rooms: THREE.Group[] = []
  runtime.createRoom.mockImplementation(() => {
    const room = new THREE.Group()
    room.userData.dispose = vi.fn()
    room.userData.originalDispose = room.userData.dispose
    rooms.push(room)
    return room
  })
  const onReadyChange = vi.fn()
  const view = render(
    <StudyRoomShell
      openSpace={false}
      onReadyChange={onReadyChange}
      onPlayJokeBearSfx={vi.fn()}
      wallpaperThemeId="plain"
      reducedMotion={false}
    />,
  )
  await act(async () => {})
  const sofa = new THREE.Group()
  const sofaBody = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1, 1.8), new THREE.MeshBasicMaterial())
  sofaBody.position.y = 0.5
  sofa.add(sofaBody)
  const leftCushion = new THREE.Mesh(
    new THREE.BoxGeometry(1.51, 0.6, 1.8),
    new THREE.MeshBasicMaterial(),
  )
  leftCushion.name = 'Seat cushion 1'
  leftCushion.position.set(-0.755, 0.91, 0.235)
  sofa.add(leftCushion)
  await act(async () => runtime.pending[0]!.resolve({ scene: sofa }))
  const firstBear = new THREE.Group()
  firstBear.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial()))
  await act(async () => runtime.pending[1]!.resolve({ scene: firstBear }))
  expect(rooms[0]!.getObjectByName('study-room-sofa-jokebear')).toBe(firstBear)
  expect(firstBear.rotation.y).toBeCloseTo(Math.PI * 1.5)
  expect((firstBear.children[0] as THREE.Mesh).raycast).toBe(THREE.Mesh.prototype.raycast)
  expect(firstBear.position.x).toBeCloseTo(leftCushion.getWorldPosition(new THREE.Vector3()).x)
  expect(firstBear.position.z).toBeCloseTo(leftCushion.getWorldPosition(new THREE.Vector3()).z)
  const bearBounds = new THREE.Box3().setFromObject(firstBear)
  const cushionBounds = new THREE.Box3().setFromObject(leftCushion)
  expect(bearBounds.max.y - bearBounds.min.y).toBeCloseTo(1.8)
  expect(bearBounds.min.y).toBeCloseTo(cushionBounds.max.y + 0.08)
  const release = vi.spyOn(rooms[0]!.userData, 'dispose')
  view.unmount()
  expect(release).toHaveBeenCalledTimes(1)
})

it('bounds sofa waiting and disposes late assets after degraded rendering', async () => {
  vi.useFakeTimers()
  const room = new THREE.Group()
  room.userData.dispose = vi.fn()
  runtime.createRoom.mockReturnValue(room)
  const onReadyChange = vi.fn()
  render(
    <StudyRoomShell
      openSpace={false}
      onReadyChange={onReadyChange}
      onPlayJokeBearSfx={vi.fn()}
      wallpaperThemeId="plain"
      reducedMotion={false}
    />,
  )
  await act(async () => {})
  act(() => vi.advanceTimersByTime(8000))
  expect(onReadyChange).toHaveBeenLastCalledWith(true)
  const geometry = new THREE.BoxGeometry()
  const dispose = vi.spyOn(geometry, 'dispose')
  const late = new THREE.Group()
  late.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()))
  await act(async () => runtime.pending[0]!.resolve({ scene: late }))
  expect(dispose).toHaveBeenCalledTimes(1)
  expect(room.children).toHaveLength(0)
})

it('keeps the sofa when the toy is late and disposes the late toy', async () => {
  vi.useFakeTimers()
  const room = new THREE.Group()
  room.userData.dispose = vi.fn()
  runtime.createRoom.mockReturnValue(room)
  const view = render(
    <StudyRoomShell
      openSpace={false}
      onReadyChange={vi.fn()}
      onPlayJokeBearSfx={vi.fn()}
      wallpaperThemeId="plain"
      reducedMotion={false}
    />,
  )
  await act(async () => {})
  const sofa = new THREE.Group()
  const cushion = new THREE.Mesh(new THREE.BoxGeometry(1, 0.5, 1), new THREE.MeshBasicMaterial())
  cushion.name = 'Seat cushion 1'
  sofa.add(cushion)
  await act(async () => runtime.pending[0]!.resolve({ scene: sofa }))
  act(() => vi.advanceTimersByTime(8000))
  expect(room.children).toContain(sofa)
  const geometry = new THREE.BoxGeometry()
  const dispose = vi.spyOn(geometry, 'dispose')
  const lateToy = new THREE.Group()
  lateToy.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()))
  await act(async () => runtime.pending[1]!.resolve({ scene: lateToy }))
  expect(dispose).toHaveBeenCalledTimes(1)
  expect(room.children).not.toContain(lateToy)
  view.unmount()
})

it('loads the toy at the sofa anchor if its seat cushion cannot be found', async () => {
  const room = new THREE.Group()
  room.userData.dispose = vi.fn()
  runtime.createRoom.mockReturnValue(room)
  const ready = vi.fn()
  const view = render(
    <StudyRoomShell
      openSpace={false}
      onReadyChange={ready}
      onPlayJokeBearSfx={vi.fn()}
      wallpaperThemeId="plain"
      reducedMotion={false}
    />,
  )
  await act(async () => {})
  const sofa = new THREE.Group()
  sofa.add(new THREE.Mesh(new THREE.BoxGeometry(3, 2, 2), new THREE.MeshBasicMaterial()))
  await act(async () => runtime.pending[0]!.resolve({ scene: sofa }))
  const bear = new THREE.Group()
  bear.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial()))
  await act(async () => runtime.pending[1]!.resolve({ scene: bear }))
  expect(room.children).toContain(sofa)
  expect(room.children).toContain(bear)
  expect(ready).toHaveBeenLastCalledWith(true)
  expect(bear.position.x).toBeCloseTo(sofa.position.x - 0.755 * 2.5)
  expect(bear.position.z).toBeCloseTo(sofa.position.z + 0.235 * 2.5)
  view.unmount()
})

it('targets only the doll and restores its original transform after the bounce', () => {
  const room = new THREE.Group()
  const bear = new THREE.Group()
  bear.name = 'study-room-sofa-jokebear'
  bear.position.y = 2
  bear.scale.setScalar(1.8)
  bear.rotation.y = Math.PI * 1.5
  const face = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
  bear.add(face)
  const sofa = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
  room.add(bear, sofa)
  expect(getJokeBearHit(room, face)).toBe(bear)
  expect(getJokeBearHit(room, sofa)).toBeNull()
  const play = vi.fn()
  expect(playJokeBearSoundOnHit(room, face, play)).toBe(bear)
  expect(playJokeBearSoundOnHit(room, sofa, play)).toBeNull()
  expect(play).toHaveBeenCalledOnce()
  expect(() =>
    playJokeBearSoundOnHit(room, face, () => {
      throw new Error('audio unavailable')
    }),
  ).not.toThrow()

  const spinAnimation = createJokeBearBounce(bear, () => 0.25)
  const noSpinAnimation = createJokeBearBounce(bear, () => 0.75)
  expect(spinAnimation.spin).toBe(true)
  expect(noSpinAnimation.spin).toBe(false)
  expect(spinAnimation.rotationY).toBeCloseTo(Math.PI * 1.5)

  const animation = spinAnimation
  expect(advanceJokeBearBounce(animation, 0.044, false)).toBe(false)
  expect(bear.position.y).toBeLessThan(2)
  expect(bear.scale.x).toBeCloseTo(2.0304)
  expect(bear.scale.y).toBeCloseTo(1.5696)
  expect(advanceJokeBearBounce(animation, 0.143, false)).toBe(false)
  expect(bear.position.y).toBeCloseTo(2.48)
  expect(bear.scale.x).toBeCloseTo(1.6448)
  expect(bear.scale.y).toBeCloseTo(2.084)
  expect(bear.rotation.y).toBeCloseTo(Math.PI * 1.5 + Math.PI * 2 * ((0.34 - 0.08) / (0.52 - 0.08)))
  expect(advanceJokeBearBounce(animation, 0.099, false)).toBe(false)
  expect(bear.position.y).toBeGreaterThan(2)
  expect(bear.rotation.y).toBeCloseTo(Math.PI * 1.5 + Math.PI * 2)
  expect(advanceJokeBearBounce(animation, 0.055, false)).toBe(false)
  expect(bear.position.y).toBeCloseTo(2.03)
  expect(bear.rotation.y).toBeCloseTo(Math.PI * 1.5 + Math.PI * 2)
  expect(advanceJokeBearBounce(animation, 0.077, false)).toBe(false)
  expect(bear.position.y).toBeCloseTo(2.12)
  expect(bear.scale.x).toBeCloseTo(1.7872)
  expect(bear.scale.y).toBeCloseTo(1.8192)
  expect(bear.rotation.y).toBeCloseTo(Math.PI * 1.5 + Math.PI * 2)
  expect(advanceJokeBearBounce(animation, 0.132, false)).toBe(true)
  expect(bear.position.y).toBe(2)
  expect(bear.scale.toArray()).toEqual([1.8, 1.8, 1.8])
  expect(bear.rotation.y).toBeCloseTo(Math.PI * 1.5)

  expect(advanceJokeBearBounce(noSpinAnimation, 0.275, false)).toBe(false)
  expect(bear.scale.x).toBeCloseTo(1.44)
  expect(bear.scale.y).toBeCloseTo(2.34)
  expect(bear.scale.z).toBeCloseTo(1.44)
  expect(bear.rotation.y).toBeCloseTo(Math.PI * 1.5)
  expect(advanceJokeBearBounce(noSpinAnimation, 0.275, false)).toBe(true)
  expect(bear.rotation.y).toBeCloseTo(Math.PI * 1.5)

  bear.position.y = 3
  bear.scale.setScalar(2)
  bear.rotation.y = 4
  expect(
    advanceJokeBearBounce(
      {
        bear,
        y: 2,
        scale: new THREE.Vector3(1.8, 1.8, 1.8),
        rotationY: Math.PI * 1.5,
        spin: true,
        elapsed: 0.2,
      },
      0,
      true,
    ),
  ).toBe(true)
  expect(bear.position.y).toBe(2)
  expect(bear.scale.toArray()).toEqual([1.8, 1.8, 1.8])
  expect(bear.rotation.y).toBeCloseTo(Math.PI * 1.5)
})
