import type { AudioChannelPreference } from './audio-preferences'

// Cue timing is adapted from CatsJuice/sticker-forge commit
// 068caa49eef69745564a5debbc01bab3fcd31042 (MIT). Dear Moments does not copy
// the upstream ElevenLabs MP3/WAV: every audible grain is synthesized here.
export type StickerPeelAudioCueKind = 'lift' | 'texture' | 'accent' | 'finish' | 'reattach'
export interface StickerPeelAudioCue {
  kind: StickerPeelAudioCueKind
  intensity: number
  pan: number
}
export interface StickerPeelAudioState {
  progress: number
  timestamp: number
  velocity: number
  forwardTravel: number
  backwardTravel: number
  liftArmed: boolean
  finishArmed: boolean
}

const clamp = (value: number, minimum = 0, maximum = 1) =>
  Math.min(maximum, Math.max(minimum, value))

export const initialStickerPeelAudioState = (
  progress = 0,
  timestamp = 0,
): StickerPeelAudioState => ({
  progress: clamp(progress),
  timestamp,
  velocity: 0,
  forwardTravel: 0,
  backwardTravel: 0,
  liftArmed: progress <= 0.004,
  finishArmed: progress < 0.94,
})

export function advanceStickerPeelAudio(
  state: StickerPeelAudioState,
  progress: number,
  timestamp: number,
  horizontalDirection = 0,
): { state: StickerPeelAudioState; cues: StickerPeelAudioCue[] } {
  const nextProgress = clamp(progress)
  const elapsed = clamp((timestamp - state.timestamp) / 1000 || 1 / 60, 1 / 240, 0.25)
  const delta = nextProgress - state.progress
  const rawVelocity = delta / elapsed
  const velocityBlend = 1 - Math.exp(-elapsed / 0.045)
  const velocity = state.velocity + (rawVelocity - state.velocity) * velocityBlend
  const speed = Math.abs(rawVelocity) * 0.52 + Math.abs(velocity) * 0.48
  const intensity = clamp(Math.log1p(8 * speed) / Math.log(13))
  const pan = clamp(horizontalDirection * 0.08, -0.12, 0.12)
  const cues: StickerPeelAudioCue[] = []
  let forwardTravel = delta > 0 ? state.forwardTravel + delta : 0
  let backwardTravel = delta < 0 ? state.backwardTravel - delta : 0
  let liftArmed = nextProgress <= 0.004 ? true : state.liftArmed
  let finishArmed = nextProgress < 0.94 ? true : state.finishArmed

  if (delta > 0.00008 && speed >= 0.012) {
    if (liftArmed && state.progress <= 0.012 && nextProgress >= 0.012) {
      cues.push({ kind: 'lift', intensity, pan })
      liftArmed = false
    }
    if (finishArmed && state.progress < 0.985 && nextProgress >= 0.985) {
      cues.push({ kind: 'finish', intensity, pan })
      finishArmed = false
      forwardTravel = 0
    } else {
      const spacing = clamp(speed / (6 + 44 * intensity ** 0.75), 0.004, 0.035)
      for (let emitted = 0; forwardTravel >= spacing && emitted < 2; emitted += 1) {
        cues.push({ kind: 'texture', intensity, pan })
        forwardTravel -= spacing
      }
      if (
        Math.abs(velocity - state.velocity) / elapsed > 7.5 &&
        intensity > 0.24 &&
        nextProgress < 0.985
      ) {
        cues.push({ kind: 'accent', intensity, pan })
      }
    }
  } else if (delta < -0.00008 && speed >= 0.012) {
    const spacing = clamp(speed / (2 + 12 * intensity ** 0.8), 0.012, 0.07)
    if (backwardTravel >= spacing) {
      cues.push({ kind: 'reattach', intensity, pan: pan * 0.6 })
      backwardTravel -= spacing
    }
  }

  return {
    state: {
      progress: nextProgress,
      timestamp,
      velocity,
      forwardTravel,
      backwardTravel,
      liftArmed,
      finishArmed,
    },
    cues,
  }
}

export interface StickerPeelAudio {
  configure(preference: AudioChannelPreference): void
  unlock(): void
  begin(progress?: number, timestamp?: number): void
  update(progress: number, timestamp?: number, horizontalDirection?: number): void
  end(progress: number): void
  playReappear(): void
  stop(): void
  destroy(): void
}

type AudioContextConstructor = new () => AudioContext
type Voice = { source: AudioScheduledSourceNode; nodes: AudioNode[] }
const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now())

export function createStickerPeelAudio(
  initialPreference: AudioChannelPreference,
): StickerPeelAudio {
  let preference = { ...initialPreference }
  let context: AudioContext | null = null
  let master: GainNode | null = null
  let planner = initialStickerPeelAudioState()
  let active = false
  let destroyed = false
  const voices = new Set<Voice>()

  const stopVoice = (voice: Voice) => {
    try {
      voice.source.stop()
    } catch {
      /* The source may already have ended. */
    }
    for (const node of voice.nodes) {
      try {
        node.disconnect()
      } catch {
        /* Already disconnected. */
      }
    }
    voices.delete(voice)
  }
  const stop = () => {
    for (const voice of [...voices]) stopVoice(voice)
    active = false
  }
  const ensureContext = () => {
    if (destroyed || !preference.enabled || preference.volume <= 0 || typeof window === 'undefined')
      return null
    try {
      if (!context) {
        const browser = window as typeof window & {
          webkitAudioContext?: AudioContextConstructor
        }
        const Constructor = window.AudioContext ?? browser.webkitAudioContext
        if (!Constructor) return null
        context = new Constructor()
        master = context.createGain()
        master.connect(context.destination)
      }
      master?.gain.setTargetAtTime(clamp(preference.volume), context.currentTime, 0.012)
      return context
    } catch {
      return null
    }
  }
  const register = (source: AudioScheduledSourceNode, nodes: AudioNode[]) => {
    if (voices.size >= 5) stopVoice(voices.values().next().value as Voice)
    const voice = { source, nodes }
    voices.add(voice)
    source.addEventListener(
      'ended',
      () => {
        voices.delete(voice)
        for (const node of nodes) {
          try {
            node.disconnect()
          } catch {
            /* Already disconnected. */
          }
        }
      },
      { once: true },
    )
    return voice
  }
  const playNoise = (cue: StickerPeelAudioCue) => {
    const audio = ensureContext()
    if (!audio || !master) return
    try {
      const settings = {
        lift: { duration: 0.075, gain: 0.08, highpass: 240, lowpass: 4200 },
        texture: { duration: 0.045, gain: 0.055, highpass: 320, lowpass: 6800 },
        accent: { duration: 0.062, gain: 0.11, highpass: 260, lowpass: 9200 },
        finish: { duration: 0.09, gain: 0.16, highpass: 180, lowpass: 7600 },
        reattach: { duration: 0.05, gain: 0.04, highpass: 120, lowpass: 2400 },
      }[cue.kind]
      const frames = Math.max(64, Math.round(audio.sampleRate * settings.duration))
      const buffer = audio.createBuffer(1, frames, audio.sampleRate)
      const samples = buffer.getChannelData(0)
      let previous = 0
      for (let index = 0; index < frames; index += 1) {
        const white = Math.random() * 2 - 1
        previous = previous * 0.42 + white * 0.58
        const envelope = Math.sin((Math.PI * index) / Math.max(frames - 1, 1))
        samples[index] = previous * envelope
      }
      const source = audio.createBufferSource()
      const highpass = audio.createBiquadFilter()
      highpass.type = 'highpass'
      highpass.frequency.value = settings.highpass
      const lowpass = audio.createBiquadFilter()
      lowpass.type = 'lowpass'
      lowpass.frequency.value = settings.lowpass * (0.72 + cue.intensity * 0.45)
      const gain = audio.createGain()
      gain.gain.value = settings.gain * (0.65 + cue.intensity * 0.55)
      const panner =
        typeof audio.createStereoPanner === 'function' ? audio.createStereoPanner() : null
      if (panner) panner.pan.value = cue.pan
      source.buffer = buffer
      source.connect(highpass)
      highpass.connect(lowpass)
      if (panner) {
        lowpass.connect(panner)
        panner.connect(gain)
      } else lowpass.connect(gain)
      gain.connect(master)
      const nodes: AudioNode[] = [source, highpass, lowpass, gain]
      if (panner) nodes.push(panner)
      register(source, nodes)
      source.start()
    } catch {
      // Sound is progressive enhancement and never blocks the gesture.
    }
  }

  return {
    configure(next) {
      // React StrictMode can replay effects after a cleanup-only mount probe.
      destroyed = false
      preference = { enabled: next.enabled, volume: clamp(next.volume) }
      if (!preference.enabled || preference.volume <= 0) stop()
      else if (context && master)
        master.gain.setTargetAtTime(preference.volume, context.currentTime, 0.012)
    },
    unlock() {
      const audio = ensureContext()
      if (audio?.state === 'suspended') void audio.resume().catch(() => undefined)
    },
    begin(progress = 0, timestamp = now()) {
      active = true
      planner = initialStickerPeelAudioState(progress, timestamp)
    },
    update(progress, timestamp = now(), horizontalDirection = 0) {
      if (!active) planner = initialStickerPeelAudioState(progress, timestamp)
      active = true
      const next = advanceStickerPeelAudio(planner, progress, timestamp, horizontalDirection)
      planner = next.state
      for (const cue of next.cues) playNoise(cue)
    },
    end(progress) {
      planner = {
        ...planner,
        progress: clamp(progress),
        velocity: 0,
        forwardTravel: 0,
        backwardTravel: 0,
      }
      active = false
    },
    playReappear() {
      const audio = ensureContext()
      if (!audio || !master) return
      try {
        const oscillator = audio.createOscillator()
        oscillator.type = 'sine'
        const gain = audio.createGain()
        const start = audio.currentTime
        oscillator.frequency.setValueAtTime(520, start)
        oscillator.frequency.exponentialRampToValueAtTime(1040, start + 0.12)
        gain.gain.setValueAtTime(0, start)
        gain.gain.linearRampToValueAtTime(0.09, start + 0.008)
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16)
        oscillator.connect(gain)
        gain.connect(master)
        register(oscillator, [oscillator, gain])
        oscillator.start(start)
        oscillator.stop(start + 0.17)
      } catch {
        // Sound is progressive enhancement and never blocks the animation.
      }
    },
    stop,
    destroy() {
      if (destroyed) return
      destroyed = true
      stop()
      master?.disconnect()
      master = null
      void context?.close().catch(() => undefined)
      context = null
    },
  }
}
