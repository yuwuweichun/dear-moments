import { act, render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import * as THREE from 'three'

const fixtures = vi.hoisted(() => ({ create: vi.fn() }))
vi.mock('./models/create-wood-floor-model', () => ({
  createWoodFloorModelAsync: fixtures.create,
}))
import { WoodFloor } from './WoodFloor'

it('reports readiness after publishing, then aborts and releases the owned model on leaving', async () => {
  const model = new THREE.Group()
  model.userData.dispose = vi.fn()
  fixtures.create.mockResolvedValueOnce(model)
  const ready = vi.fn()
  const error = vi.fn()
  const view = render(<WoodFloor floorY={-5.025} onReadyChange={ready} onUnavailable={error} />)
  await act(async () => {})
  expect(fixtures.create.mock.calls.at(-1)![0]).toBe(-5.025)
  expect(ready).toHaveBeenLastCalledWith(true)
  view.unmount()
  expect(fixtures.create.mock.calls.at(-1)![1].aborted).toBe(true)
  expect(model.userData.dispose).toHaveBeenCalledOnce()
  expect(ready).toHaveBeenLastCalledWith(false)
  expect(error).not.toHaveBeenCalled()
})

it('releases a late result without reporting readiness', async () => {
  let resolve!: (model: THREE.Group) => void
  fixtures.create.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const ready = vi.fn()
  const error = vi.fn()
  const view = render(<WoodFloor floorY={0} onReadyChange={ready} onUnavailable={error} />)
  view.unmount()
  const model = new THREE.Group()
  model.userData.dispose = vi.fn()
  await act(async () => resolve(model))
  expect(model.userData.dispose).toHaveBeenCalledOnce()
  expect(ready).not.toHaveBeenCalledWith(true)
  expect(error).not.toHaveBeenCalled()
})

it('reports an active loading failure without reporting readiness', async () => {
  const cause = new Error('floor loading failed')
  const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {})
  fixtures.create.mockRejectedValueOnce(cause)
  const ready = vi.fn()
  const error = vi.fn()
  render(<WoodFloor floorY={0} onReadyChange={ready} onUnavailable={error} />)
  await act(async () => {})
  expect(error).toHaveBeenCalledOnce()
  expect(diagnostic).toHaveBeenCalledWith('Failed to create wood floor', cause)
  expect(ready).not.toHaveBeenCalledWith(true)
  diagnostic.mockRestore()
})
