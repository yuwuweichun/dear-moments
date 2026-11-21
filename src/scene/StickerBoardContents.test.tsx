import { act, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { defaultBoardTransform } from '../domain/sticker-board'
import type { StickerArtwork } from '../persistence/sticker-artwork-repository'

type Handler = (event: ThreeEvent<PointerEvent>) => void
type Handlers = {
  name?: string
  onPointerDown?: Handler
  onPointerMove?: Handler
  onPointerUp?: Handler
  onPointerCancel?: Handler
  onLostPointerCapture?: Handler
  onPointerOver?: () => void
  onPointerOut?: () => void
  onClick?: Handler
}
const fixtures = vi.hoisted(() => ({
  meshes: [] as Handlers[],
  frames: [] as ((state: unknown, delta: number) => void)[],
  ready: vi.fn(),
  texture: null as THREE.Texture | null,
  camera: null as THREE.PerspectiveCamera | null,
  width: 900,
  height: 600,
  audio: {
    configure: vi.fn(),
    unlock: vi.fn(),
    begin: vi.fn(),
    update: vi.fn(),
    end: vi.fn(),
    playReappear: vi.fn(),
    stop: vi.fn(),
    destroy: vi.fn(),
  },
}))
vi.mock('@react-three/fiber', () => ({
  useThree: () => ({
    camera: fixtures.camera,
    size: { width: fixtures.width, height: fixtures.height },
    setFrameloop: vi.fn(),
  }),
  useFrame: (callback: (state: unknown, delta: number) => void) => {
    fixtures.frames.push(callback)
  },
}))
vi.mock('./useStickerTexture', () => ({
  useStickerTexture: () => fixtures.texture,
}))
vi.mock('./SceneReadySignal', () => ({
  SceneReadySignal: (props: unknown) => {
    fixtures.ready(props)
    return null
  },
}))
vi.mock('../audio/sticker-peel-audio', () => ({
  createStickerPeelAudio: () => fixtures.audio,
}))
// Keep scene event handlers while replacing WebGL primitives with inert DOM test nodes.
vi.mock('react/jsx-dev-runtime', async (original) => {
  const runtime = await original<typeof import('react/jsx-dev-runtime')>()
  const adapt: typeof runtime.jsxDEV = (type, props, key, isStatic, source, self) => {
    if (typeof type !== 'string') return runtime.jsxDEV(type, props, key, isStatic, source, self)
    const values = props as {
      children?: import('react').ReactNode
      onPointerDown?: unknown
      onClick?: unknown
    }
    if (type === 'mesh' && (values.onPointerDown || values.onClick))
      fixtures.meshes.push(props as Handlers)
    return runtime.jsxDEV('div', { children: values.children }, key, isStatic, source, self)
  }
  return { ...runtime, jsxDEV: adapt }
})
import { StickerBoardContents, type StickerBoardContentsProps } from './StickerBoardContents'

afterEach(() => {
  fixtures.meshes = []
  fixtures.frames = []
  document.body.style.cursor = ''
  vi.clearAllMocks()
})
const work = {
  definition: { id: 'work', kind: 'text', source: { text: '贴纸' } },
  asset: { blob: new Blob(['png']), width: 80, height: 50 },
} as StickerArtwork
function prepare(): StickerBoardContentsProps {
  fixtures.camera = new THREE.PerspectiveCamera()
  const pixels = new Uint8Array(80 * 50 * 4).fill(255)
  fixtures.texture = new THREE.DataTexture(pixels, 80, 50)
  return {
    dataReady: true,
    stickers: [{ work, transform: defaultBoardTransform() }],
    selectedId: 'work',
    interactive: true,
    placing: false,
    sfx: { enabled: false, volume: 0 },
    onSelect: vi.fn(),
    onMove: vi.fn(),
    onTransform: vi.fn(),
    onDragChange: vi.fn(),
    onReadyChange: vi.fn(),
    onFailure: vi.fn(),
  }
}
function event(x: number, y: number): ThreeEvent<PointerEvent> {
  return {
    ray: new THREE.Ray(new THREE.Vector3(x, y, 10), new THREE.Vector3(0, 0, -1)),
    point: new THREE.Vector3(x, y, 0.175),
    pointerId: 1,
    stopPropagation: vi.fn(),
    target: { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() },
  } as unknown as ThreeEvent<PointerEvent>
}

it('drags with an offset, commits once on release, and restores the original position on cancellation', () => {
  const props = prepare()
  render(<StickerBoardContents {...props} />)
  const mesh = fixtures.meshes.find((item) => item.name === 'sticker-body')!
  act(() => mesh.onPointerDown!(event(0.3, 0)))
  act(() => mesh.onPointerMove!(event(1.5, -0.8)))
  expect(props.onMove).toHaveBeenLastCalledWith(
    'work',
    { x: expect.closeTo(0.6), y: expect.closeTo(0.6) },
    false,
  )
  act(() => mesh.onPointerUp!(event(1.5, -0.8)))
  expect(props.onMove).toHaveBeenLastCalledWith(
    'work',
    { x: expect.closeTo(0.6), y: expect.closeTo(0.6) },
    true,
  )
  act(() => mesh.onLostPointerCapture!(event(1.5, -0.8)))
  expect(props.onMove).toHaveBeenCalledTimes(2)
  act(() => {
    mesh.onPointerDown!(event(0, 0))
    mesh.onPointerMove!(event(2, 2))
    mesh.onPointerCancel!(event(2, 2))
  })
  expect(props.onMove).toHaveBeenLastCalledWith('work', { x: 0.5, y: 0.5 }, false)
  expect(props.onDragChange).toHaveBeenLastCalledWith(false)
})

it('only accepts board clicks during placement and gates readiness on data and textures', () => {
  const props = prepare()
  const view = render(<StickerBoardContents {...props} placing />)
  expect(fixtures.ready.mock.calls.at(-1)![0].ready).toBe(true)
  const target = fixtures.meshes.find((item) => item.name === 'sticker-board-hit')!
  act(() => target.onClick!(event(-3, 2)))
  expect(props.onMove).toHaveBeenLastCalledWith('work', { x: 0.25, y: 0.25 }, false)
  view.rerender(<StickerBoardContents {...props} interactive={false} dataReady={false} />)
  expect(fixtures.ready.mock.calls.at(-1)![0].ready).toBe(false)
  vi.mocked(props.onSelect).mockClear()
  const disabled = [...fixtures.meshes].reverse().find((item) => item.name === 'sticker-body')!
  act(() => disabled.onPointerDown!(event(0, 0)))
  expect(props.onSelect).not.toHaveBeenCalled()
  fixtures.texture = null
  view.rerender(<StickerBoardContents {...props} />)
  expect(fixtures.ready.mock.calls.at(-1)![0].ready).toBe(false)
})

it.each([
  [900, 600],
  [390, 300],
])('frames the whole board at %sx%s without clipping', (width, height) => {
  const props = prepare()
  fixtures.width = width
  fixtures.height = height
  fixtures.camera!.aspect = width / height
  render(<StickerBoardContents {...props} />)
  const center = new THREE.Vector3(0, 0, 0).project(fixtures.camera!)
  expect(center.x).toBeCloseTo(0)
  expect(center.y).toBeCloseTo(0)
  for (const x of [-6.36, 6.36])
    for (const y of [-4.36, 4.36]) {
      const projected = new THREE.Vector3(x, y, 0.26).project(fixtures.camera!)
      expect(Math.abs(projected.x)).toBeLessThan(1)
      expect(Math.abs(projected.y)).toBeLessThan(1)
    }
})

it('locks direct gestures to peel, scale, or rotate without moving the sticker', () => {
  const props = prepare()
  render(<StickerBoardContents {...props} />)
  const body = fixtures.meshes.find((item) => item.name === 'sticker-body')!
  act(() => {
    body.onPointerDown!(event(-0.84, 0))
    body.onPointerMove!(event(-0.55, 0.1))
    body.onPointerUp!(event(-0.55, 0.1))
  })
  expect(props.onMove).not.toHaveBeenCalled()
  expect(props.onDragChange).toHaveBeenNthCalledWith(1, true)
  expect(props.onDragChange).toHaveBeenNthCalledWith(2, false)

  const scale = fixtures.meshes.find((item) => item.name === 'sticker-scale-handle')!
  act(() => {
    scale.onPointerDown!(event(1, 0.7))
    scale.onPointerMove!(event(1.4, 1))
    scale.onPointerUp!(event(1.4, 1))
  })
  expect(props.onTransform).toHaveBeenLastCalledWith(
    'work',
    expect.objectContaining({ scale: expect.any(Number) }),
    true,
  )

  const rotate = fixtures.meshes.find((item) => item.name === 'sticker-rotate-handle')!
  act(() => {
    rotate.onPointerDown!(event(0, 1))
    rotate.onPointerMove!(event(1, 0))
    rotate.onPointerUp!(event(1, 0))
  })
  expect(props.onTransform).toHaveBeenLastCalledWith(
    'work',
    expect.objectContaining({ rotation: expect.any(Number) }),
    true,
  )
})

it('communicates scale and rotate handles through cursor feedback', () => {
  const props = prepare()
  render(<StickerBoardContents {...props} />)

  const scale = fixtures.meshes.find((item) => item.name === 'sticker-scale-handle')!
  act(() => scale.onPointerOver!())
  expect(document.body.style.cursor).toBe('nwse-resize')
  act(() => scale.onPointerDown!(event(1, 0.7)))
  expect(document.body.style.cursor).toBe('grabbing')
  act(() => scale.onPointerUp!(event(1, 0.7)))
  expect(document.body.style.cursor).toBe('')

  const rotate = fixtures.meshes.find((item) => item.name === 'sticker-rotate-handle')!
  act(() => rotate.onPointerOver!())
  expect(document.body.style.cursor).toBe('grab')
  act(() => rotate.onPointerDown!(event(0, 1)))
  expect(document.body.style.cursor).toBe('grabbing')
  act(() => rotate.onPointerCancel!(event(0, 1)))
  expect(document.body.style.cursor).toBe('')
})

it('snaps a sufficiently peeled sticker out, locks interaction, and reappears it in place', () => {
  const props = prepare()
  render(<StickerBoardContents {...props} />)
  const body = fixtures.meshes.find((item) => item.name === 'sticker-body')!
  act(() => {
    body.onPointerDown!(event(-0.84, 0))
    body.onPointerMove!(event(2.4, 0))
    body.onPointerUp!(event(2.4, 0))
  })
  expect(fixtures.audio.end).toHaveBeenLastCalledWith(1)
  const dragCallCount = vi.mocked(props.onDragChange).mock.calls.length
  act(() => body.onPointerDown!(event(-0.84, 0)))
  expect(props.onDragChange).toHaveBeenCalledTimes(dragCallCount)
  act(() => {
    for (let frame = 0; frame < 11; frame += 1)
      fixtures.frames.forEach((callback) => callback({}, 0.05))
  })
  expect(fixtures.audio.playReappear).toHaveBeenCalledOnce()
  act(() => {
    for (let frame = 0; frame < 16; frame += 1)
      fixtures.frames.forEach((callback) => callback({}, 0.05))
  })
  expect(props.onMove).not.toHaveBeenCalled()
})
