import { act, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'

const fixtures = vi.hoisted(() => ({
  camera: null as THREE.PerspectiveCamera | null,
  canvas: null as HTMLCanvasElement | null,
  frame: null as ((state: { camera: THREE.PerspectiveCamera }) => void) | null,
  size: { width: 1200, height: 800 },
}))

vi.mock('@react-three/fiber', () => ({
  createRoot: vi.fn(),
  events: {},
  extend: vi.fn(),
  unmountComponentAtNode: vi.fn(),
  useFrame: (frame: (state: { camera: THREE.PerspectiveCamera }) => void) => {
    fixtures.frame = frame
  },
  useThree: () => ({
    camera: fixtures.camera,
    gl: { domElement: fixtures.canvas },
    size: fixtures.size,
  }),
}))

vi.mock('three/addons/controls/OrbitControls.js', () => ({
  OrbitControls: class {
    target = new THREE.Vector3()
    enablePan = true
    enableZoom = true
    maxPolarAngle = Math.PI
    addEventListener = vi.fn()
    connect = vi.fn()
    dispose = vi.fn()
    removeEventListener = vi.fn()
    update = vi.fn()
  },
}))

import { CameraRig } from './DeskScene'

describe('CameraRig', () => {
  beforeEach(() => {
    fixtures.camera = new THREE.PerspectiveCamera()
    fixtures.canvas = document.createElement('canvas')
    fixtures.frame = null
    fixtures.size = { width: 1200, height: 800 }
  })

  it('smoothly restores the default camera pose when orbit is disabled', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    const props = {
      notebookPhase: 'desk' as const,
      onAdvance: vi.fn(),
      reducedMotion: false,
    }
    const view = render(<CameraRig {...props} allowOrbit />)

    act(() => {
      fixtures.camera!.position.set(-4, 3, 2)
      fixtures.camera!.lookAt(8, 1, -6)
      fixtures.camera!.fov = 55
    })
    view.rerender(<CameraRig {...props} allowOrbit={false} />)

    expect(fixtures.camera!.position.toArray()).toEqual([-4, 3, 2])
    expect(fixtures.camera!.fov).toBe(55)

    now.mockReturnValue(1350)
    act(() => fixtures.frame!({ camera: fixtures.camera! }))
    expect(fixtures.camera!.position.x).toBeGreaterThan(-4)
    expect(fixtures.camera!.position.x).toBeLessThan(9.29)
    expect(fixtures.camera!.fov).toBeGreaterThan(15)
    expect(fixtures.camera!.fov).toBeLessThan(55)

    now.mockReturnValue(1700)
    act(() => fixtures.frame!({ camera: fixtures.camera! }))
    expect(fixtures.camera!.position.toArray()).toEqual([9.29, 17.3, 42.29])
    expect(fixtures.camera!.fov).toBeCloseTo(15, 3)
    const direction = fixtures.camera!.getWorldDirection(new THREE.Vector3())
    const expectedDirection = new THREE.Vector3(0, -1.85, 0)
      .sub(fixtures.camera!.position)
      .normalize()
    expect(direction.distanceTo(expectedDirection)).toBeLessThan(0.000001)
  })

  it('retargets an active reset when the viewport size changes', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    const props = {
      notebookPhase: 'desk' as const,
      onAdvance: vi.fn(),
      reducedMotion: false,
    }
    const view = render(<CameraRig {...props} allowOrbit />)

    fixtures.camera!.position.set(-4, 3, 2)
    view.rerender(<CameraRig {...props} allowOrbit={false} />)
    now.mockReturnValue(1200)
    act(() => fixtures.frame!({ camera: fixtures.camera! }))
    const positionBeforeResize = fixtures.camera!.position.clone()

    fixtures.size = { width: 600, height: 800 }
    view.rerender(<CameraRig {...props} allowOrbit={false} />)
    expect(fixtures.camera!.position.toArray()).toEqual(positionBeforeResize.toArray())

    now.mockReturnValue(1900)
    act(() => fixtures.frame!({ camera: fixtures.camera! }))
    expect(fixtures.camera!.position.x).toBeCloseTo(2.9, 6)
    expect(fixtures.camera!.position.y).toBeCloseTo(11.8, 6)
    expect(fixtures.camera!.position.z).toBeCloseTo(13.9, 6)
    expect(fixtures.camera!.fov).toBeCloseTo(44, 3)
  })

  it('cancels an active reset after leaving the desk phase', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    const props = { onAdvance: vi.fn(), reducedMotion: false }
    const view = render(<CameraRig {...props} notebookPhase="desk" allowOrbit />)

    fixtures.camera!.position.set(-4, 3, 2)
    view.rerender(<CameraRig {...props} notebookPhase="desk" allowOrbit={false} />)
    view.rerender(<CameraRig {...props} notebookPhase="opening" allowOrbit={false} />)
    const positionAfterPhaseChange = fixtures.camera!.position.clone()

    now.mockReturnValue(1700)
    act(() => fixtures.frame!({ camera: fixtures.camera! }))
    expect(fixtures.camera!.position.toArray()).toEqual(positionAfterPhaseChange.toArray())
  })
})
