import 'fake-indexeddb/auto'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode, useEffect, useLayoutEffect, useRef, type ReactElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { StickerBoardContentsProps } from '../../scene/StickerBoardContents'
import type { StickerDraft } from '../../domain/sticker'
import { defaultBoardTransform } from '../../domain/sticker-board'
import { DearMomentsDatabase } from '../../persistence/database'
import { DexieStickerArtworkRepository } from '../../persistence/sticker-artwork-repository'
import { DexieStickerBoardRepository } from '../../persistence/sticker-board-repository'
import { StickerSpace } from './StickerSpace'

const mocks = vi.hoisted(() => ({
  board: null as StickerBoardContentsProps | null,
  holdRelease: false,
  releases: [] as (() => void)[],
  forgeCreate: vi.fn(),
  destroy: vi.fn(),
}))
vi.mock('../../scene/DeskScene', () => ({
  DeskScene: ({
    contents,
    onReleased,
  }: {
    contents: ReactElement<StickerBoardContentsProps>
    onReleased: () => void
  }) => {
    mocks.board = contents.props
    const release = useRef(onReleased)
    const reportReady = contents.props.onReadyChange
    useLayoutEffect(() => {
      release.current = onReleased
    }, [onReleased])
    useEffect(() => {
      reportReady(true)
    }, [reportReady])
    useEffect(
      () => () => {
        if (mocks.holdRelease) mocks.releases.push(() => release.current())
        else release.current()
      },
      [],
    )
    return <div data-testid="board-canvas" />
  },
}))
vi.mock('../../integrations/image-processing', () => ({
  createBackgroundRemovalSession: () => ({ destroy: vi.fn() }),
}))
vi.mock('../../integrations/sticker-forge', () => ({
  createStickerForgeSession: mocks.forgeCreate,
}))

const draft: StickerDraft = {
  kind: 'text',
  source: {
    text: '旧作品',
    color: '#19191d',
    fontFamily: 'Arial',
    fontWeight: 900,
  },
  forge: {
    material: 'original',
    materialIntensity: 0.86,
    outlineColor: '#ffffff',
    outlineWidth: 14,
  },
  preview: {
    blob: new Blob(['png']),
    mimeType: 'image/png',
    width: 80,
    height: 50,
  },
}
const databases: DearMomentsDatabase[] = []
afterEach(async () => {
  for (const db of databases.splice(0)) {
    db.close()
    await db.delete()
  }
  mocks.holdRelease = false
  mocks.releases = []
  vi.restoreAllMocks()
})
function prepare() {
  const db = new DearMomentsDatabase(`space-board-${crypto.randomUUID()}`)
  databases.push(db)
  mocks.forgeCreate.mockReset().mockResolvedValue({
    setSource: vi.fn(),
    destroy: mocks.destroy,
    capture: async () => draft.preview,
  })
  mocks.destroy.mockClear()
  const repository = new DexieStickerArtworkRepository(db)
  const boardRepository = new DexieStickerBoardRepository(db)
  const callbacks = {
    onReady: vi.fn(),
    onReleased: vi.fn(),
    onLeaveBlockedChange: vi.fn(),
  }
  return {
    db,
    props: { repository, boardRepository, ...callbacks },
    callbacks,
  }
}
async function openStickerBox() {
  const trigger = await screen.findByRole('button', { name: '打开贴纸盒' })
  await waitFor(() => expect(trigger).toBeEnabled())
  fireEvent.click(trigger)
}

it('saves a new work, places and adjusts it, then restores all transforms after a full reopen', async () => {
  const { db, props, callbacks } = prepare()
  let view = render(<StickerSpace {...props} />)
  await openStickerBox()
  await waitFor(() => expect(screen.getByRole('button', { name: '制作新贴纸' })).toBeEnabled())
  expect(mocks.forgeCreate).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '制作新贴纸' }))
  fireEvent.change(await screen.findByPlaceholderText('写一句贴纸文字'), {
    target: { value: '留下作品' },
  })
  await waitFor(() => expect(screen.getByRole('button', { name: '保存到贴纸空间' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: '保存到贴纸空间' }))
  await screen.findByRole('button', { name: '确认放置' })
  expect(mocks.destroy).toHaveBeenCalledOnce()
  expect(await db.boardPlacements.count()).toBe(0)
  expect(callbacks.onLeaveBlockedChange).toHaveBeenLastCalledWith(true)
  const id = mocks.board!.selectedId!
  act(() => mocks.board!.onMove(id, { x: 0.3, y: 0.4 }, false))
  act(() =>
    mocks.board!.onTransform(
      id,
      { position: { x: 0.3, y: 0.4 }, scale: 1.25, rotation: Math.PI / 12 },
      false,
    ),
  )
  fireEvent.click(screen.getByRole('button', { name: '确认放置' }))
  await waitFor(() => expect(screen.getByRole('button', { name: '打开贴纸盒' })).toBeEnabled())
  act(() =>
    mocks.board!.onTransform(
      id,
      { position: { x: 0.325, y: 0.4 }, scale: 1.25, rotation: Math.PI / 12 },
      true,
    ),
  )
  await waitFor(async () => expect((await props.boardRepository.list())[0]!.position.x).toBe(0.325))
  const saved = (await props.boardRepository.list())[0]!
  expect(saved).toMatchObject({
    definitionId: id,
    position: { x: 0.325, y: 0.4 },
    scale: 1.25,
  })
  expect(saved.rotation).toBeCloseTo(Math.PI / 12)
  view.unmount()
  await act(async () => {})
  expect(callbacks.onReleased).toHaveBeenCalledOnce()
  db.close()
  const reopened = new DearMomentsDatabase(db.name)
  databases[0] = reopened
  view = render(
    <StickerSpace
      {...props}
      repository={new DexieStickerArtworkRepository(reopened)}
      boardRepository={new DexieStickerBoardRepository(reopened)}
    />,
  )
  await waitFor(() => expect(mocks.board!.stickers).toHaveLength(1))
  expect(mocks.board!.stickers[0]!.transform).toEqual(saved)
  expect(screen.queryByLabelText('贴纸工具')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '向右移动' })).not.toBeInTheDocument()
  view.unmount()
})

it('keeps existing works unplaced when cancelled and recovers from failed first placement and failed adjustments', async () => {
  const { db, props } = prepare()
  const work = await props.repository.save(draft)
  const view = render(<StickerSpace {...props} />)
  await openStickerBox()
  fireEvent.click(await screen.findByRole('button', { name: '放置旧作品' }))
  fireEvent.click(screen.getByRole('button', { name: '取消放置' }))
  expect(await db.boardPlacements.count()).toBe(0)
  expect(await props.repository.list()).toHaveLength(1)
  await openStickerBox()
  fireEvent.click(await screen.findByRole('button', { name: '放置旧作品' }))
  const save = vi.spyOn(props.boardRepository, 'save').mockRejectedValueOnce(new Error('disk full'))
  fireEvent.click(screen.getByRole('button', { name: '确认放置' }))
  await screen.findByRole('alert')
  expect(await db.stickerDefinitions.count()).toBe(1)
  expect(await db.boardPlacements.count()).toBe(0)
  fireEvent.click(screen.getByRole('button', { name: '确认放置' }))
  await screen.findByRole('button', { name: '打开贴纸盒' })
  save.mockRejectedValueOnce(new Error('disk full'))
  act(() =>
    mocks.board!.onTransform(work.definition.id, { ...defaultBoardTransform(), scale: 1.25 }, true),
  )
  await screen.findByRole('alert')
  expect(mocks.board!.stickers[0]!.transform.scale).toBe(1)
  expect((await props.boardRepository.list())[0]!.scale).toBe(1)
  act(() =>
    mocks.board!.onTransform(work.definition.id, { ...defaultBoardTransform(), scale: 1.25 }, true),
  )
  await waitFor(() => expect(mocks.board!.stickers[0]!.transform.scale).toBe(1.25))
  await waitFor(async () => expect((await props.boardRepository.list())[0]!.scale).toBe(1.25))
  expect((await props.boardRepository.list())[0]!.definitionId).toBe(work.definition.id)
  view.unmount()
})

it('waits for actual board release before creating Forge and ignores late handoffs after leaving', async () => {
  const { props, callbacks } = prepare()
  mocks.holdRelease = true
  const view = render(<StickerSpace {...props} />)
  await openStickerBox()
  await waitFor(() => expect(screen.getByRole('button', { name: '制作新贴纸' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: '制作新贴纸' }))
  expect(mocks.forgeCreate).not.toHaveBeenCalled()
  expect(screen.queryByTestId('board-canvas')).not.toBeInTheDocument()
  expect(callbacks.onReleased).not.toHaveBeenCalled()
  view.unmount()
  await act(async () => mocks.releases[0]!())
  expect(callbacks.onReleased).toHaveBeenCalledOnce()
  expect(mocks.forgeCreate).not.toHaveBeenCalled()
})

it('waits for a late Forge session to be destroyed before returning to the board', async () => {
  const { props, callbacks } = prepare()
  let resolve!: (session: object) => void
  mocks.forgeCreate.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const view = render(<StickerSpace {...props} />)
  await openStickerBox()
  await waitFor(() => expect(screen.getByRole('button', { name: '制作新贴纸' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: '制作新贴纸' }))
  await waitFor(() => expect(mocks.forgeCreate).toHaveBeenCalledOnce())
  view.unmount()
  expect(mocks.destroy).not.toHaveBeenCalled()
  await act(async () => resolve({ destroy: mocks.destroy }))
  expect(mocks.destroy).toHaveBeenCalledOnce()
  expect(callbacks.onReleased).toHaveBeenCalledOnce()
  expect(screen.queryByTestId('board-canvas')).not.toBeInTheDocument()
})

it('cancels an initialized empty studio back to the board after Forge destruction', async () => {
  const { props, callbacks } = prepare()
  const view = render(<StickerSpace {...props} />)
  await openStickerBox()
  await waitFor(() => expect(screen.getByRole('button', { name: '制作新贴纸' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: '制作新贴纸' }))
  await waitFor(() => expect(screen.getByRole('button', { name: '取消制作' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: '取消制作' }))
  await screen.findByTestId('board-canvas')
  expect(mocks.destroy).toHaveBeenCalledOnce()
  expect(callbacks.onReleased).not.toHaveBeenCalled()
  expect(await props.repository.list()).toHaveLength(0)
  view.unmount()
})

it('retries artwork reads and board failures without losing saved works', async () => {
  const { props } = prepare()
  await props.repository.save(draft)
  vi.spyOn(props.repository, 'list').mockRejectedValueOnce(new Error('temporary read failure'))
  const view = render(<StickerSpace {...props} />)
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: '重试读取' }))
  await openStickerBox()
  await waitFor(() => expect(screen.getByRole('button', { name: '放置旧作品' })).toBeEnabled())
  act(() => mocks.board!.onFailure())
  fireEvent.click(screen.getByRole('button', { name: '重新加载' }))
  await waitFor(() => expect(screen.getByRole('button', { name: '放置旧作品' })).toBeEnabled())
  expect(await props.repository.list()).toHaveLength(1)
  view.unmount()
})

it('survives StrictMode replay and keeps external navigation blocked during writes', async () => {
  const { props, callbacks } = prepare()
  await props.repository.save(draft)
  const view = render(
    <StrictMode>
      <StickerSpace {...props} />
    </StrictMode>,
  )
  await openStickerBox()
  fireEvent.click(await screen.findByRole('button', { name: '放置旧作品' }))
  let done!: Awaited<ReturnType<typeof props.boardRepository.save>>
  const initial = props.boardRepository.save.bind(props.boardRepository)
  let finish!: () => void
  vi.spyOn(props.boardRepository, 'save').mockImplementation(async (...args) => {
    done = await initial(...args)
    await new Promise<void>((resolve) => {
      finish = resolve
    })
    return done
  })
  fireEvent.click(screen.getByRole('button', { name: '确认放置' }))
  await waitFor(() => expect(finish).toBeDefined())
  expect(screen.getByRole('button', { name: '确认放置' })).toBeDisabled()
  expect(callbacks.onLeaveBlockedChange).toHaveBeenLastCalledWith(true)
  await act(async () => finish())
  expect(callbacks.onLeaveBlockedChange).toHaveBeenLastCalledWith(false)
  expect(callbacks.onReleased).not.toHaveBeenCalled()
  expect(done).toMatchObject(defaultBoardTransform())
  view.unmount()
})

it('keeps keyboard transforms and Escape as non-persistent UI equivalents', async () => {
  const { props } = prepare()
  const work = await props.repository.save(draft)
  await props.boardRepository.save(work.definition.id, defaultBoardTransform())
  const view = render(<StickerSpace {...props} />)
  await waitFor(() => expect(mocks.board?.stickers).toHaveLength(1))
  act(() => mocks.board!.onSelect(work.definition.id))
  await waitFor(() => expect(mocks.board!.selectedId).toBe(work.definition.id))
  const space = screen.getByLabelText('贴纸空间')
  fireEvent.keyDown(space, { key: 'ArrowRight' })
  await waitFor(async () => expect((await props.boardRepository.list())[0]!.position.x).toBe(0.525))
  fireEvent.keyDown(space, { key: ']' })
  await waitFor(async () =>
    expect((await props.boardRepository.list())[0]!.rotation).toBeCloseTo(Math.PI / 12),
  )
  await openStickerBox()
  expect(screen.getByRole('complementary', { name: '贴纸盒' })).toBeInTheDocument()
  fireEvent.keyDown(space, { key: 'Escape' })
  expect(screen.queryByRole('complementary', { name: '贴纸盒' })).not.toBeInTheDocument()
  expect(mocks.board!.selectedId).toBeNull()
  view.unmount()
})
