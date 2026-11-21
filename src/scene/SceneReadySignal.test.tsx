import { act, render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({
  gl: { info: { render: { frame: 0 } } },
  before: () => {},
  after: () => {},
  invalidate: vi.fn(),
  unsubscribe: vi.fn(),
}))
vi.mock('@react-three/fiber', () => ({
  useThree: () => runtime,
  useFrame: (callback: () => void) => {
    runtime.before = callback
  },
  addAfterEffect: (callback: () => void) => {
    runtime.after = callback
    return runtime.unsubscribe
  },
}))
import { SceneReadySignal } from './SceneReadySignal'

it('requires this root to participate and submit a frame; cancels stale notifications', () => {
  const onReadyChange = vi.fn()
  const view = render(<SceneReadySignal ready onReadyChange={onReadyChange} />)
  expect(onReadyChange).toHaveBeenLastCalledWith(false)
  act(() => {
    runtime.gl.info.render.frame++
    runtime.after()
  })
  expect(onReadyChange).not.toHaveBeenCalledWith(true)
  act(() => {
    runtime.before()
    runtime.after()
  })
  expect(onReadyChange).not.toHaveBeenCalledWith(true)
  act(() => {
    runtime.before()
    runtime.gl.info.render.frame++
    runtime.after()
  })
  expect(onReadyChange).toHaveBeenLastCalledWith(true)
  expect(runtime.unsubscribe).toHaveBeenCalled()
  view.rerender(<SceneReadySignal ready={false} onReadyChange={onReadyChange} />)
  onReadyChange.mockClear()
  act(() => {
    runtime.before()
    runtime.gl.info.render.frame++
    runtime.after()
  })
  expect(onReadyChange).not.toHaveBeenCalledWith(true)
  view.unmount()
})
