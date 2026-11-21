import { afterEach, describe, expect, it, vi } from 'vitest'

import { createAudioController } from './audio-controller'
import { DEFAULT_AUDIO_PREFERENCES } from './audio-preferences'

class FakeAudio {
  currentTime = 8
  preload = ''
  readyState = 0
  src: string
  volume = 1
  loop = false
  load = vi.fn()
  pause = vi.fn()
  play = vi.fn().mockResolvedValue(undefined)
  removeAttribute = vi.fn()
  private listeners = new Map<string, Set<() => void>>()

  constructor(source: string) {
    this.src = source
  }

  addEventListener(type: 'canplaythrough' | 'error' | 'abort', listener: () => void) {
    const listeners = this.listeners.get(type) ?? new Set()
    listeners.add(listener)
    this.listeners.set(type, listeners)
  }

  removeEventListener(type: 'canplaythrough' | 'error' | 'abort', listener: () => void) {
    this.listeners.get(type)?.delete(listener)
  }

  emit(type: 'canplaythrough' | 'error' | 'abort') {
    for (const listener of this.listeners.get(type) ?? []) listener()
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('audio controller', () => {
  it('waits for every sound effect to become playable without playing it', async () => {
    const players: FakeAudio[] = []
    const controller = createAudioController(DEFAULT_AUDIO_PREFERENCES, (source) => {
      const player = new FakeAudio(source)
      players.push(player)
      return player
    })

    const ready = controller.preloadSfx()

    expect(players).toHaveLength(6)
    players.forEach((player) => {
      expect(player.load).toHaveBeenCalledOnce()
      expect(player.play).not.toHaveBeenCalled()
    })
    players.slice(0, -1).forEach((player) => player.emit('canplaythrough'))
    let settled = false
    void ready.then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)
    players.at(-1)?.emit('canplaythrough')
    await expect(ready).resolves.toEqual({ failed: 0, timedOut: false })
    expect(
      players.find((player) => player.src === '/audio/jokebear-jump.ogg')?.load,
    ).toHaveBeenCalledOnce()
  })

  it('continues after an effect fails and bounds a stalled preload', async () => {
    vi.useFakeTimers()
    const players: FakeAudio[] = []
    const controller = createAudioController(DEFAULT_AUDIO_PREFERENCES, (source) => {
      const player = new FakeAudio(source)
      players.push(player)
      return player
    })
    const ready = controller.preloadSfx()
    players[0]?.emit('error')
    players.slice(1, -1).forEach((player) => player.emit('canplaythrough'))
    await vi.advanceTimersByTimeAsync(5000)
    await expect(ready).resolves.toEqual({ failed: 1, timedOut: true })
  })

  it('plays, rewinds, and reuses one player per semantic effect', () => {
    const players: FakeAudio[] = []
    const controller = createAudioController(DEFAULT_AUDIO_PREFERENCES, (source) => {
      const player = new FakeAudio(source)
      players.push(player)
      return player
    })

    controller.playSfx('page-turn')
    controller.playSfx('page-turn')

    expect(players).toHaveLength(1)
    expect(players[0]?.src).toBe('/audio/page-turn.mp3')
    expect(players[0]?.currentTime).toBe(0)
    expect(players[0]?.volume).toBe(0.6)
    expect(players[0]?.play).toHaveBeenCalledTimes(2)
  })

  it('plays the local JokeBear Ogg effect with the current SFX volume', () => {
    const player = new FakeAudio('/audio/jokebear-jump.ogg')
    const controller = createAudioController(DEFAULT_AUDIO_PREFERENCES, () => player)

    controller.playSfx('jokebear-jump')

    expect(player.src).toBe('/audio/jokebear-jump.ogg')
    expect(player.volume).toBe(0.6)
    expect(player.play).toHaveBeenCalledOnce()
  })

  it('loops and switches the selected background track after a user gesture', () => {
    const players: FakeAudio[] = []
    const controller = createAudioController(
      {
        ...DEFAULT_AUDIO_PREFERENCES,
        music: { ...DEFAULT_AUDIO_PREFERENCES.music, enabled: true },
      },
      (source) => {
        const player = new FakeAudio(source)
        players.push(player)
        return player
      },
    )

    controller.unlockMusic()
    expect(players[0]?.src).toBe('/audio/music/calm.mp3')
    expect(players[0]?.loop).toBe(true)
    expect(players[0]?.play).toHaveBeenCalledOnce()

    controller.setPreferences({
      ...DEFAULT_AUDIO_PREFERENCES,
      music: { enabled: true, volume: 0.3, track: 'joyful' },
    })
    expect(players[0]?.pause).toHaveBeenCalled()
    expect(players[1]?.src).toBe('/audio/music/joyful.mp3')
    expect(players[1]?.play).toHaveBeenCalledOnce()
  })

  it('does not create a player while SFX are disabled', () => {
    const createPlayer = vi.fn((source: string) => new FakeAudio(source))
    const controller = createAudioController(
      {
        ...DEFAULT_AUDIO_PREFERENCES,
        sfx: { enabled: false, volume: 0.6 },
      },
      createPlayer,
    )

    controller.playSfx('drawer-open')
    controller.playSfx('jokebear-jump')

    expect(createPlayer).not.toHaveBeenCalled()
  })

  it('checks the latest preference when a delayed effect becomes due', () => {
    vi.useFakeTimers()
    const player = new FakeAudio('/audio/notebook-close.mp3')
    const controller = createAudioController(DEFAULT_AUDIO_PREFERENCES, () => player)

    controller.playSfx('notebook-close', 900)
    controller.setPreferences({
      ...DEFAULT_AUDIO_PREFERENCES,
      sfx: { enabled: false, volume: 0.6 },
    })
    vi.advanceTimersByTime(900)

    expect(player.play).not.toHaveBeenCalled()
  })

  it('stops players and releases their sources on disposal', () => {
    const player = new FakeAudio('/audio/drawer-close.mp3')
    const controller = createAudioController(DEFAULT_AUDIO_PREFERENCES, () => player)
    controller.playSfx('drawer-close')

    controller.dispose()

    expect(player.pause).toHaveBeenCalled()
    expect(player.removeAttribute).toHaveBeenCalledWith('src')
    expect(player.load).toHaveBeenCalled()
  })

  it('reactivates after a StrictMode cleanup probe replays preferences', () => {
    const players: FakeAudio[] = []
    const controller = createAudioController(DEFAULT_AUDIO_PREFERENCES, (source) => {
      const player = new FakeAudio(source)
      players.push(player)
      return player
    })

    controller.dispose()
    controller.setPreferences(DEFAULT_AUDIO_PREFERENCES)
    controller.playSfx('notebook-open')

    expect(players).toHaveLength(1)
    expect(players[0]?.play).toHaveBeenCalledOnce()
  })
})
