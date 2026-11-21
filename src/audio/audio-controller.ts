import {
  DEFAULT_AUDIO_PREFERENCES,
  normalizeAudioPreferences,
  type AudioPreferences,
  type MusicTrackId,
} from './audio-preferences'

export const MUSIC_SOURCES: Record<MusicTrackId, string> = {
  calm: '/audio/music/calm.mp3',
  joyful: '/audio/music/joyful.mp3',
}

export const SOUND_EFFECT_SOURCES = {
  'drawer-close': '/audio/drawer-close.mp3',
  'drawer-open': '/audio/drawer-open.mp3',
  'notebook-close': '/audio/notebook-close.mp3',
  'notebook-open': '/audio/notebook-open.mp3',
  'page-turn': '/audio/page-turn.mp3',
  'jokebear-jump': '/audio/jokebear-jump.ogg',
} as const

export const NOTEBOOK_CLOSE_SOUND_DURATION_SECONDS = 0.696

export type SoundEffectId = keyof typeof SOUND_EFFECT_SOURCES

interface PlayableAudio {
  currentTime: number
  preload: string
  readyState: number
  src: string
  volume: number
  loop?: boolean
  load(): void
  pause(): void
  play(): Promise<void> | void
  removeAttribute(name: string): void
  addEventListener(type: 'canplaythrough' | 'error' | 'abort', listener: () => void): void
  removeEventListener(type: 'canplaythrough' | 'error' | 'abort', listener: () => void): void
}

export interface SfxPreloadResult {
  failed: number
  timedOut: boolean
}

type AudioFactory = (source: string) => PlayableAudio

export interface AudioController {
  dispose(): void
  unlockMusic(): void
  preloadSfx(): Promise<SfxPreloadResult>
  playSfx(effect: SoundEffectId, delayMs?: number): void
  setPreferences(preferences: AudioPreferences): void
}

const createBrowserAudio: AudioFactory = (source) => new Audio(source)

export const createAudioController = (
  initialPreferences: AudioPreferences = DEFAULT_AUDIO_PREFERENCES,
  createAudio: AudioFactory = createBrowserAudio,
): AudioController => {
  let preferences = normalizeAudioPreferences(initialPreferences)
  let disposed = false
  const audioElements = new Map<SoundEffectId, PlayableAudio>()
  const pendingTimers = new Map<SoundEffectId, number>()
  let musicAudio: PlayableAudio | null = null
  let musicUnlocked = false
  let sfxPreload: Promise<SfxPreloadResult> | null = null
  let cancelSfxPreload: (() => void) | null = null

  const audioFor = (effect: SoundEffectId) => {
    const existing = audioElements.get(effect)
    if (existing) return existing
    const audio = createAudio(SOUND_EFFECT_SOURCES[effect])
    audio.preload = 'auto'
    audioElements.set(effect, audio)
    return audio
  }

  const playNow = (effect: SoundEffectId) => {
    if (disposed || !preferences.sfx.enabled || preferences.sfx.volume <= 0) return
    const audio = audioFor(effect)
    audio.pause()
    audio.currentTime = 0
    audio.volume = preferences.sfx.volume
    try {
      const playback = audio.play()
      if (playback && typeof playback.catch === 'function') {
        void playback.catch(() => undefined)
      }
    } catch {
      // Audio is enhancement-only; playback failures must not block the action.
    }
  }

  const syncMusic = () => {
    if (disposed || !preferences.music.enabled || preferences.music.volume <= 0) {
      musicAudio?.pause()
      return
    }
    if (
      !musicAudio ||
      musicAudio.src !==
        new URL(MUSIC_SOURCES[preferences.music.track], window.location.origin).href
    ) {
      musicAudio?.pause()
      musicAudio = createAudio(MUSIC_SOURCES[preferences.music.track])
      musicAudio.loop = true
      musicAudio.preload = 'auto'
    }
    musicAudio.volume = preferences.music.volume
    if (musicUnlocked) {
      try {
        const playback = musicAudio.play()
        if (playback && typeof playback.catch === 'function') void playback.catch(() => undefined)
      } catch {
        // Music is enhancement-only; playback failures must not block the action.
      }
    }
  }

  return {
    preloadSfx() {
      if (disposed)
        return Promise.resolve({
          failed: Object.keys(SOUND_EFFECT_SOURCES).length,
          timedOut: false,
        })
      if (sfxPreload) return sfxPreload
      const players = (Object.keys(SOUND_EFFECT_SOURCES) as SoundEffectId[]).map(audioFor)
      console.info('[audio] SFX preload initialized', {
        count: players.length,
        effects: [...audioElements.keys()],
        note: 'Waiting for playable media or the startup timeout.',
      })
      sfxPreload = new Promise((resolve) => {
        const pending = new Map<PlayableAudio, () => void>()
        let failed = 0
        let timer: ReturnType<typeof setTimeout> | undefined
        const finish = (timedOut: boolean) => {
          if (timer !== undefined) clearTimeout(timer)
          for (const cleanup of pending.values()) cleanup()
          pending.clear()
          cancelSfxPreload = null
          resolve({ failed, timedOut })
        }
        const settled = (audio: PlayableAudio, success: boolean) => {
          const cleanup = pending.get(audio)
          if (!cleanup) return
          cleanup()
          pending.delete(audio)
          if (!success) failed++
          if (pending.size === 0) finish(false)
        }
        for (const audio of players) {
          if (audio.readyState >= 4) continue
          const ready = () => settled(audio, true)
          const error = () => settled(audio, false)
          audio.addEventListener('canplaythrough', ready)
          audio.addEventListener('error', error)
          audio.addEventListener('abort', error)
          pending.set(audio, () => {
            audio.removeEventListener('canplaythrough', ready)
            audio.removeEventListener('error', error)
            audio.removeEventListener('abort', error)
          })
        }
        cancelSfxPreload = () => finish(true)
        if (pending.size === 0) finish(false)
        else {
          timer = setTimeout(() => finish(true), 5000)
          for (const audio of pending.keys()) {
            try {
              audio.load()
            } catch {
              settled(audio, false)
            }
          }
        }
      })
      return sfxPreload
    },
    setPreferences(nextPreferences) {
      // React StrictMode replays effects after a cleanup-only mount probe.
      disposed = false
      preferences = normalizeAudioPreferences(nextPreferences)
      syncMusic()
      for (const audio of audioElements.values()) {
        audio.volume = preferences.sfx.volume
        if (!preferences.sfx.enabled) audio.pause()
      }
    },
    unlockMusic() {
      if (disposed) return
      musicUnlocked = true
      syncMusic()
    },
    playSfx(effect, delayMs = 0) {
      const pendingTimer = pendingTimers.get(effect)
      if (pendingTimer !== undefined) window.clearTimeout(pendingTimer)
      if (delayMs <= 0) {
        pendingTimers.delete(effect)
        playNow(effect)
        return
      }
      const timer = window.setTimeout(() => {
        pendingTimers.delete(effect)
        playNow(effect)
      }, delayMs)
      pendingTimers.set(effect, timer)
    },
    dispose() {
      disposed = true
      for (const timer of pendingTimers.values()) window.clearTimeout(timer)
      pendingTimers.clear()
      for (const audio of audioElements.values()) {
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
      }
      audioElements.clear()
      cancelSfxPreload?.()
      sfxPreload = null
      musicAudio?.pause()
      musicAudio?.removeAttribute('src')
      musicAudio?.load()
      musicAudio = null
    },
  }
}
