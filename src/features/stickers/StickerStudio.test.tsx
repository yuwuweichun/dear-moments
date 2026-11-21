import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ProcessedImage } from '../../integrations/image-processing'

const forge = vi.hoisted(() => ({
  destroy: vi.fn(),
  capture: vi.fn(),
  setSource: vi.fn(),
  setAppearance: vi.fn(),
}))
vi.mock('../../integrations/image-processing', () => ({
  createBackgroundRemovalSession: () => ({ destroy: vi.fn() }),
  normalizeStickerImage: async () => ({
    blob: new Blob(['source']),
    mimeType: 'image/png',
    width: 100,
    height: 80,
  }),
}))
vi.mock('../../integrations/sticker-forge', () => ({
  createStickerForgeSession: vi.fn(async () => forge),
}))
import { StickerStudio } from './StickerStudio'
import {
  createStickerForgeSession,
  type StickerForgeSession,
} from '../../integrations/sticker-forge'
vi.mock('./ManualCutoutEditor', () => ({
  ManualCutoutEditor: ({
    initial,
    onConfirm,
  }: {
    initial: ProcessedImage
    onConfirm: (image: ProcessedImage) => void
  }) => <button onClick={() => onConfirm(initial)}>完成手动修整</button>,
}))
afterEach(() => vi.unstubAllGlobals())

it('reports release only after a late Forge initialization has been destroyed', async () => {
  let complete!: (session: StickerForgeSession) => void
  vi.mocked(createStickerForgeSession).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = resolve
      }),
  )
  const release = vi.fn()
  const view = render(<StickerStudio onSave={vi.fn()} onCancel={vi.fn()} onReleased={release} />)
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
  view.unmount()
  expect(release).not.toHaveBeenCalled()
  await act(async () => complete(forge))
  expect(forge.destroy).toHaveBeenCalledOnce()
  expect(release).toHaveBeenCalledOnce()
})

it('saves only to the sticker space and retains the draft and renderer after a failed save', async () => {
  forge.destroy.mockClear()
  forge.capture.mockResolvedValue({
    blob: new Blob(['png']),
    mimeType: 'image/png',
    width: 20,
    height: 10,
  })
  const save = vi.fn().mockRejectedValueOnce(new Error('保存失败')).mockResolvedValueOnce(undefined)
  const blocked = vi.fn()
  const release = vi.fn()
  const view = render(
    <StickerStudio
      onSave={save}
      onCancel={vi.fn()}
      onLeaveBlockedChange={blocked}
      onReleased={release}
    />,
  )
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
  expect(screen.queryByRole('button', { name: /放到/ })).not.toBeInTheDocument()
  fireEvent.change(screen.getByPlaceholderText('写一句贴纸文字'), {
    target: { value: '新作品' },
  })
  await waitFor(() => expect(screen.getByRole('button', { name: '保存到贴纸空间' })).toBeEnabled())
  expect(blocked).toHaveBeenLastCalledWith(true)
  fireEvent.click(screen.getByRole('button', { name: '保存到贴纸空间' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('保存失败')
  expect(screen.getByPlaceholderText('写一句贴纸文字')).toHaveValue('新作品')
  expect(forge.destroy).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '保存到贴纸空间' }))
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
  expect(save).toHaveBeenLastCalledWith(
    expect.objectContaining({
      kind: 'text',
      source: expect.objectContaining({ text: '新作品' }),
    }),
  )
  view.unmount()
  expect(forge.destroy).toHaveBeenCalledOnce()
  expect(release).toHaveBeenCalledOnce()
})

it('keeps the same Forge mount through manual cutout and saves the resulting image', async () => {
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = vi.fn(() => 'blob:image')
      static revokeObjectURL = vi.fn()
    },
  )
  forge.capture.mockResolvedValue({
    blob: new Blob(['png']),
    mimeType: 'image/png',
    width: 20,
    height: 10,
  })
  const save = vi.fn().mockResolvedValue(undefined)
  const view = render(<StickerStudio onSave={save} onCancel={vi.fn()} />)
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
  const mount = view.container.querySelector('.sticker-forge-mount')
  fireEvent.click(screen.getByRole('button', { name: '图片' }))
  fireEvent.change(view.container.querySelector('input[type="file"]')!, {
    target: { files: [new File(['png'], '照片.png', { type: 'image/png' })] },
  })
  fireEvent.click(await screen.findByRole('button', { name: '手动修整' }))
  expect(view.container.querySelector('.sticker-forge-mount')).toBe(mount)
  expect(mount).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '完成手动修整' }))
  expect(view.container.querySelector('.sticker-forge-mount')).toBe(mount)
  await waitFor(() => expect(screen.getByRole('button', { name: '保存到贴纸空间' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: '保存到贴纸空间' }))
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'image',
        source: expect.objectContaining({ cutoutMode: 'manual' }),
      }),
    ),
  )
})
