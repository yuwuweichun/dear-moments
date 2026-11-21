import { act, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import * as THREE from 'three'

const fixtures = vi.hoisted(() => ({
  load: vi.fn(),
  frame: vi.fn(),
  lake: vi.fn(),
  sky: vi.fn(),
  ready: vi.fn(),
  floor: vi.fn(),
}))
vi.mock('@react-three/fiber', () => ({
  useFrame: (fn: unknown) => fixtures.frame(fn),
  useThree: vi.fn(),
}))
vi.mock('three/addons/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {
    loadAsync = fixtures.load
  },
}))
vi.mock('./models/procedural-lake', () => ({
  createProceduralLake: fixtures.lake,
}))
vi.mock('./models/procedural-sky', () => ({
  createProceduralSkyMaterial: fixtures.sky,
  advanceProceduralSky: vi.fn(),
}))
vi.mock('./SceneReadySignal', () => ({
  SceneReadySignal: ({
    ready,
    onReadyChange,
  }: {
    ready: boolean
    onReadyChange?: (ready: boolean) => void
  }) => {
    fixtures.ready(ready, onReadyChange)
    return null
  },
}))
vi.mock('./WoodFloor', () => ({
  WoodFloor: (props: { floorY: number; onReadyChange: (ready: boolean) => void }) => {
    fixtures.floor(props)
    return null
  },
}))
import { useThree } from '@react-three/fiber'
import { ToySpaceContents, WindowSpaceContents } from './FeatureSpaceContents'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})
function prepare() {
  vi.mocked(useThree).mockReturnValue({
    camera: new THREE.PerspectiveCamera(),
    scene: new THREE.Scene(),
    size: { width: 900, height: 600 },
  } as never)
}

it('loads only the sofa and doll, centers the sofa and releases late models after leaving', async () => {
  prepare()
  const sofa = new THREE.Group()
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(4, 2, 2), new THREE.MeshStandardMaterial())
  sofa.add(mesh)
  const dispose = vi.spyOn(mesh.geometry, 'dispose')
  let resolveBear!: (value: { scene: THREE.Group }) => void
  fixtures.load.mockResolvedValueOnce({ scene: sofa }).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveBear = resolve
      }),
  )
  const error = vi.fn()
  const view = render(
    <ToySpaceContents reducedMotion={false} onPlay={vi.fn()} onUnavailable={error} />,
  )
  await act(async () => {})
  expect(fixtures.load.mock.calls.map(([url]) => url)).toEqual([
    '/assets/reference-sofa.glb',
    '/assets/jokebear.glb',
  ])
  view.unmount()
  expect(dispose).toHaveBeenCalledOnce()
  const bear = new THREE.Group()
  const bearMesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
  bear.add(bearMesh)
  const disposeBear = vi.spyOn(bearMesh.geometry, 'dispose')
  await act(async () => resolveBear({ scene: bear }))
  expect(disposeBear).toHaveBeenCalledOnce()
  expect(error).not.toHaveBeenCalled()
})

it('uses only the selected window runtime, freezes motion and releases it on unmount', async () => {
  prepare()
  const runtime = {
    material: new THREE.ShaderMaterial(),
    update: vi.fn(),
    dispose: vi.fn(),
  }
  fixtures.lake.mockReturnValue(runtime)
  const view = render(<WindowSpaceContents view="lake" reducedMotion onUnavailable={vi.fn()} />)
  await act(async () => {})
  expect(fixtures.floor).not.toHaveBeenCalled()
  expect(fixtures.sky).not.toHaveBeenCalled()
  expect(fixtures.load).not.toHaveBeenCalled()
  const frame = fixtures.frame.mock.calls.at(-1)![0] as (
    state: { gl: object },
    delta: number,
  ) => void
  const gl = {}
  frame({ gl }, 0.1)
  expect(runtime.update).toHaveBeenCalledWith(gl, 0.1, true)
  view.unmount()
  expect(runtime.dispose).toHaveBeenCalledOnce()
})

it('waits for the restored floor before declaring the toy space ready', async () => {
  prepare()
  const sofa = new THREE.Group()
  sofa.add(new THREE.Mesh(new THREE.BoxGeometry(4, 2, 2), new THREE.MeshStandardMaterial()))
  const bear = new THREE.Group()
  bear.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshStandardMaterial()))
  fixtures.load.mockResolvedValueOnce({ scene: sofa }).mockResolvedValueOnce({ scene: bear })
  const view = render(
    <ToySpaceContents reducedMotion={false} onPlay={vi.fn()} onUnavailable={vi.fn()} />,
  )
  await act(async () => {})
  expect(new THREE.Box3().setFromObject(sofa).min.y).toBeCloseTo(0)
  const floorProps = fixtures.floor.mock.calls.at(-1)![0]
  expect(floorProps.floorY).toBe(0)
  expect(fixtures.ready.mock.calls.at(-1)![0]).toBe(false)
  act(() => floorProps.onReadyChange(true))
  expect(fixtures.ready.mock.calls.at(-1)![0]).toBe(true)
  act(() => floorProps.onReadyChange(false))
  expect(fixtures.ready.mock.calls.at(-1)![0]).toBe(false)
  view.unmount()
})

it('reports a window render failure once and rejects a late ready signal', async () => {
  prepare()
  const cause = new Error('Lake needs floating-point color buffers')
  const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {})
  const runtime = {
    material: new THREE.ShaderMaterial(),
    update: vi.fn(() => {
      throw cause
    }),
    dispose: vi.fn(),
  }
  fixtures.lake.mockReturnValue(runtime)
  const failure = vi.fn()
  const ready = vi.fn()
  const view = render(
    <WindowSpaceContents
      view="lake"
      reducedMotion={false}
      onUnavailable={failure}
      onReadyChange={ready}
    />,
  )
  await act(async () => {})
  const frame = fixtures.frame.mock.calls.at(-1)![0]
  act(() => {
    frame({ gl: {} }, 0.1)
    frame({ gl: {} }, 0.1)
  })
  expect(failure).toHaveBeenCalledOnce()
  expect(
    diagnostic.mock.calls.filter(([message]) => message === 'Failed to render window view'),
  ).toEqual([['Failed to render window view', 'lake', cause]])
  act(() => fixtures.ready.mock.calls.at(-1)![1](true))
  expect(ready).not.toHaveBeenCalledWith(true)
  view.unmount()
  expect(runtime.dispose).toHaveBeenCalledOnce()
})

it('preserves the original toy model error', async () => {
  prepare()
  const cause = new Error('GLB request failed')
  const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {})
  fixtures.load.mockRejectedValueOnce(cause)
  const failure = vi.fn()
  const view = render(
    <ToySpaceContents reducedMotion={false} onPlay={vi.fn()} onUnavailable={failure} />,
  )
  await act(async () => {})
  expect(failure).toHaveBeenCalledOnce()
  expect(
    diagnostic.mock.calls.filter(([message]) => message === 'Failed to load toy space models'),
  ).toEqual([['Failed to load toy space models', cause]])
  view.unmount()
})
