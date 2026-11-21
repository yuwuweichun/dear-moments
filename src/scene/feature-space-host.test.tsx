import { act, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { StrictMode, type ReactElement } from 'react'
import { createAppStore } from '../state/app-store'
import { AppStoreProvider } from '../state/app-store-context'
import type { DailyEntryRepository, LocalDate } from '../domain/daily-entry'
import { CircleGeometry, RingGeometry } from 'three'

const fiber = vi.hoisted(() => ({
  create: vi.fn(),
  configure: vi.fn(),
  render: vi.fn(),
  unmount: vi.fn(),
  registrations: [] as unknown[],
}))
vi.mock('@react-three/fiber', async (original) => ({
  ...(await original<typeof import('@react-three/fiber')>()),
  createRoot: fiber.create,
  unmountComponentAtNode: fiber.unmount,
  extend: (objects: unknown) => {
    fiber.registrations.push(objects)
  },
}))
import { DeskScene } from './DeskScene'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('registers the circular sticker selection controls for the custom R3F root', () => {
  expect(fiber.registrations).toContainEqual(
    expect.objectContaining({ CircleGeometry, RingGeometry }),
  )
})

it('does not report cancelled initialization during StrictMode replay', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 900,
    height: 600,
    top: 0,
    left: 0,
  } as DOMRect)
  fiber.create.mockReturnValue({
    configure: fiber.configure.mockResolvedValue(undefined),
    render: fiber.render,
  })
  const store = createAppStore(
    {
      getByDate: vi.fn(),
      listDates: vi.fn(),
      listEntries: vi.fn(),
      save: vi.fn(),
    },
    '2026-11-16' as LocalDate,
  )
  const failure = vi.fn()
  const view = render(
    <StrictMode>
      <AppStoreProvider store={store}>
        <DeskScene
          fallback={null}
          onFailure={failure}
          onPlayJokeBearSfx={vi.fn()}
          showRoomBackground={false}
        />
      </AppStoreProvider>
    </StrictMode>,
  )
  await act(async () => {})
  expect(failure).not.toHaveBeenCalled()
  expect(fiber.create).toHaveBeenCalledOnce()
  expect(fiber.render).toHaveBeenCalled()
  view.unmount()
  act(() => vi.advanceTimersByTime(0))
  act(() => fiber.unmount.mock.calls[0]![1]())
})

it('reuses one renderer across 3D spaces and reports release only after the R3F callback', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 900,
    height: 600,
    top: 0,
    left: 0,
  } as DOMRect)
  fiber.create.mockReturnValue({
    configure: fiber.configure.mockResolvedValue(undefined),
    render: fiber.render,
  })
  const repository: DailyEntryRepository = {
    getByDate: vi.fn(),
    listDates: vi.fn(),
    listEntries: vi.fn(),
    save: vi.fn(),
  }
  const store = createAppStore(repository, '2026-11-16' as LocalDate)
  const released = vi.fn()
  const props = {
    fallback: null,
    onReleased: released,
    onPlayJokeBearSfx: vi.fn(),
    showRoomBackground: false,
  }
  const view = render(
    <AppStoreProvider store={store}>
      <DeskScene {...props} space="journal" />
    </AppStoreProvider>,
  )
  await act(async () => {})
  expect(fiber.create).toHaveBeenCalledOnce()
  view.rerender(
    <AppStoreProvider store={store}>
      <DeskScene {...props} space="toy" revision={1} />
    </AppStoreProvider>,
  )
  await act(async () => {
    vi.advanceTimersByTime(50)
  })
  expect(fiber.create).toHaveBeenCalledOnce()
  expect((fiber.render.mock.calls.at(-1)![0] as ReactElement).type).toHaveProperty(
    'name',
    'ToySpaceContents',
  )
  const boardContents = <group name="isolated-board" />
  view.rerender(
    <AppStoreProvider store={store}>
      <DeskScene {...props} contents={boardContents} canvasLabel="实体软木贴纸板" />
    </AppStoreProvider>,
  )
  await act(async () => {
    vi.advanceTimersByTime(50)
  })
  expect(fiber.render.mock.calls.at(-1)![0]).toBe(boardContents)
  expect(fiber.create).toHaveBeenCalledOnce()
  view.unmount()
  act(() => vi.advanceTimersByTime(0))
  expect(released).not.toHaveBeenCalled()
  expect(fiber.unmount).toHaveBeenCalledOnce()
  act(() => fiber.unmount.mock.calls[0]![1]())
  expect(released).toHaveBeenCalledOnce()
})

it('retries configuration after initialization failure without starting another renderer', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 900,
    height: 600,
    top: 0,
    left: 0,
  } as DOMRect)
  const cause = new Error('temporary renderer failure')
  const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {})
  fiber.configure.mockRejectedValueOnce(cause).mockResolvedValue(undefined)
  fiber.create.mockReturnValue({
    configure: fiber.configure,
    render: fiber.render,
  })
  const store = createAppStore(
    {
      getByDate: vi.fn(),
      listDates: vi.fn(),
      listEntries: vi.fn(),
      save: vi.fn(),
    },
    '2026-11-16' as LocalDate,
  )
  const failure = vi.fn()
  const props = {
    fallback: null,
    onFailure: failure,
    onPlayJokeBearSfx: vi.fn(),
    showRoomBackground: false,
  }
  const view = render(
    <AppStoreProvider store={store}>
      <DeskScene {...props} />
    </AppStoreProvider>,
  )
  await act(async () => {})
  expect(failure).toHaveBeenCalledOnce()
  expect(diagnostic).toHaveBeenCalledExactlyOnceWith('Failed to configure scene', cause)
  expect(fiber.render).not.toHaveBeenCalled()
  view.rerender(
    <AppStoreProvider store={store}>
      <DeskScene {...props} revision={1} />
    </AppStoreProvider>,
  )
  await act(async () => {
    vi.advanceTimersByTime(50)
  })
  expect(fiber.configure).toHaveBeenCalledTimes(2)
  expect(fiber.create).toHaveBeenCalledOnce()
  expect(fiber.render).toHaveBeenCalled()
  view.unmount()
  act(() => vi.advanceTimersByTime(0))
  act(() => fiber.unmount.mock.calls[0]![1]())
})

it('ignores initialization that rejects after its scene has unmounted', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 900,
    height: 600,
    top: 0,
    left: 0,
  } as DOMRect)
  let reject!: (error: Error) => void
  fiber.configure.mockImplementationOnce(
    () =>
      new Promise<void>((_, fail) => {
        reject = fail
      }),
  )
  fiber.create.mockReturnValue({
    configure: fiber.configure,
    render: fiber.render,
  })
  const store = createAppStore(
    {
      getByDate: vi.fn(),
      listDates: vi.fn(),
      listEntries: vi.fn(),
      save: vi.fn(),
    },
    '2026-11-16' as LocalDate,
  )
  const failure = vi.fn()
  const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {})
  const view = render(
    <AppStoreProvider store={store}>
      <DeskScene
        fallback={null}
        onFailure={failure}
        onPlayJokeBearSfx={vi.fn()}
        showRoomBackground={false}
      />
    </AppStoreProvider>,
  )
  await act(async () => {})
  view.unmount()
  await act(async () => reject(new Error('late initialization failure')))
  expect(failure).not.toHaveBeenCalled()
  expect(diagnostic).not.toHaveBeenCalled()
  expect(fiber.render).not.toHaveBeenCalled()
  act(() => vi.advanceTimersByTime(0))
  act(() => fiber.unmount.mock.calls[0]![1]())
})
