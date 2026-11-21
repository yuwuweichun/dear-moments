import { describe, expect, it } from 'vitest'
import {
  advanceStickerPeelAudio,
  createStickerPeelAudio,
  initialStickerPeelAudioState,
} from './sticker-peel-audio'

describe('sticker peel audio', () => {
  it('derives lift, texture, finish, and reattach cues from progress motion', () => {
    let state = initialStickerPeelAudioState(0, 0)
    let result = advanceStickerPeelAudio(state, 0.08, 16, 1)
    expect(result.cues.some(({ kind }) => kind === 'lift')).toBe(true)
    expect(result.cues.some(({ kind }) => kind === 'texture')).toBe(true)
    state = result.state
    result = advanceStickerPeelAudio(state, 1, 32, 1)
    expect(result.cues.some(({ kind }) => kind === 'finish')).toBe(true)
    state = result.state
    result = advanceStickerPeelAudio(state, 0.55, 48, -1)
    expect(result.cues.some(({ kind }) => kind === 'reattach')).toBe(true)
  })

  it('keeps disabled or unavailable Web Audio non-blocking', () => {
    const audio = createStickerPeelAudio({ enabled: false, volume: 0.6 })
    expect(() => {
      audio.unlock()
      audio.begin()
      audio.update(0.5)
      audio.end(0.5)
      audio.playReappear()
      audio.stop()
      audio.destroy()
    }).not.toThrow()
  })

  it('keeps an AudioContext construction failure non-blocking', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'AudioContext')
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      value: class {
        constructor() {
          throw new Error('blocked')
        }
      },
    })
    try {
      const audio = createStickerPeelAudio({ enabled: true, volume: 0.6 })
      expect(() => {
        audio.unlock()
        audio.begin()
        audio.update(1)
        audio.playReappear()
        audio.destroy()
      }).not.toThrow()
    } finally {
      if (original) Object.defineProperty(window, 'AudioContext', original)
      else Reflect.deleteProperty(window, 'AudioContext')
    }
  })
})
