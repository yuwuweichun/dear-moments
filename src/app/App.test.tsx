import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { createAppStore } from '../state/app-store'
import { AppStoreProvider } from '../state/app-store-context'
import { App } from './App'

vi.mock('../features/journal/JournalPanel', () => ({
  JournalPanel: () => null,
}))
vi.mock('../features/stickers/StickerSpace', () => ({
  StickerSpace: () => null,
}))
vi.mock('../scene/DeskScene', () => ({
  DeskScene: ({ allowOrbit }: { allowOrbit?: boolean }) => (
    <div data-testid="desk-scene" data-allow-orbit={allowOrbit} />
  ),
}))
vi.mock('../audio/audio-controller', () => ({
  createAudioController: () => ({
    dispose: vi.fn(),
    playSfx: vi.fn(),
    preloadSfx: () => Promise.resolve({ failed: 0, timedOut: false }),
    setPreferences: vi.fn(),
    unlockMusic: vi.fn(),
  }),
}))

describe('App', () => {
  it('keeps desk orbit locked by default and toggles it from the toolbar', async () => {
    const store = createAppStore(
      { getByDate: vi.fn(), listDates: vi.fn(), listEntries: vi.fn(), save: vi.fn() },
      '2026-11-18',
    )
    const user = userEvent.setup()
    await act(async () => {
      render(
        <AppStoreProvider store={store}>
          <App startup={{ complete: true, onReadyChange: vi.fn() }} />
        </AppStoreProvider>,
      )
    })

    const toggle = screen.getByRole('button', { name: '允许视角转动' })
    const scene = screen.getByTestId('desk-scene')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(scene).toHaveAttribute('data-allow-orbit', 'false')

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(scene).toHaveAttribute('data-allow-orbit', 'true')

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(scene).toHaveAttribute('data-allow-orbit', 'false')
  })

  it('does not expose the removed scene appearance editor', () => {
    const repository = {
      getByDate: vi.fn(),
      listDates: vi.fn(),
      listEntries: vi.fn(),
      save: vi.fn(),
    }
    const store = createAppStore(repository, '2026-11-18')

    render(
      <AppStoreProvider store={store}>
        <App />
      </AppStoreProvider>,
    )

    expect(screen.queryByRole('button', { name: '打开场景颜色编辑器' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: '场景颜色编辑器' })).not.toBeInTheDocument()
  })
})
