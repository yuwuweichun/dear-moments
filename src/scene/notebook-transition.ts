import type { NotebookPhase } from '../state/app-store'
import * as THREE from 'three'

export type AnimatedNotebookPhase = Extract<
  NotebookPhase,
  'approaching' | 'opening' | 'closing' | 'retreating'
>

export const NOTEBOOK_PAGE_FLUTTER_COUNT = 5

const PAGE_FLUTTER_FIRST_START = 0.44
const PAGE_FLUTTER_STAGGER = 0.06
const PAGE_FLUTTER_DURATION = 0.29

const standardDurations: Record<AnimatedNotebookPhase, number> = {
  approaching: 1.4,
  opening: 1.6,
  closing: 1.12,
  retreating: 1.02,
}

const compactViewportDurations: Record<AnimatedNotebookPhase, number> = {
  approaching: 0.84,
  opening: 1.04,
  closing: 0.72,
  retreating: 0.62,
}

const reducedMotionDurations: Record<AnimatedNotebookPhase, number> = {
  approaching: 0.06,
  opening: 0.06,
  closing: 0.06,
  retreating: 0.06,
}

export const getNotebookTransitionDuration = (
  phase: AnimatedNotebookPhase,
  reducedMotion: boolean,
  compactViewport = false,
) =>
  (reducedMotion
    ? reducedMotionDurations
    : compactViewport
      ? compactViewportDurations
      : standardDurations)[phase]

export const easeInOutCubic = (progress: number) =>
  progress < 0.5 ? 4 * progress * progress * progress : 1 - Math.pow(-2 * progress + 2, 3) / 2

export const easeInOutQuintic = (progress: number) =>
  progress < 0.5
    ? 16 * progress * progress * progress * progress * progress
    : 1 - Math.pow(-2 * progress + 2, 5) / 2

export const setCubicBezierPoint = (
  out: THREE.Vector3,
  from: THREE.Vector3,
  control1: THREE.Vector3,
  control2: THREE.Vector3,
  to: THREE.Vector3,
  progress: number,
) => {
  const inverse = 1 - progress
  return out.set(
    inverse ** 3 * from.x +
      3 * inverse ** 2 * progress * control1.x +
      3 * inverse * progress ** 2 * control2.x +
      progress ** 3 * to.x,
    inverse ** 3 * from.y +
      3 * inverse ** 2 * progress * control1.y +
      3 * inverse * progress ** 2 * control2.y +
      progress ** 3 * to.y,
    inverse ** 3 * from.z +
      3 * inverse ** 2 * progress * control1.z +
      3 * inverse * progress ** 2 * control2.z +
      progress ** 3 * to.z,
  )
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

const smoothstep = (value: number, start: number, end: number) => {
  const progress = clamp01((value - start) / (end - start))
  return progress * progress * (3 - 2 * progress)
}

export interface NotebookPresentationState {
  settleProgress: number
  spineCenterProgress: number
  spreadProgress: number
  uprightProgress: number
}

export interface NotebookPageFlutterState {
  liftProgress: number
  progress: number
  visible: boolean
}

export const getNotebookPageFlutterState = (
  progress: number,
  pageIndex: number,
): NotebookPageFlutterState => {
  const normalizedIndex = Math.min(
    NOTEBOOK_PAGE_FLUTTER_COUNT - 1,
    Math.max(0, Math.trunc(pageIndex)),
  )
  const start = PAGE_FLUTTER_FIRST_START + normalizedIndex * PAGE_FLUTTER_STAGGER
  const localProgress = clamp01((clamp01(progress) - start) / PAGE_FLUTTER_DURATION)
  const easedProgress = easeInOutCubic(localProgress)

  return {
    liftProgress: Math.sin(localProgress * Math.PI),
    progress: easedProgress,
    visible: localProgress > 0 && localProgress < 1,
  }
}

export const getNotebookPresentationState = (progress: number): NotebookPresentationState => {
  const normalized = clamp01(progress)
  const riseProgress = smoothstep(normalized, 0, 0.3)
  const spreadProgress = smoothstep(normalized, 0.3, 0.9)

  return {
    settleProgress: smoothstep(normalized, 0.82, 1),
    spineCenterProgress: riseProgress,
    spreadProgress,
    uprightProgress: riseProgress * (1 - spreadProgress),
  }
}

export const isNotebookModelVisible = (phase: NotebookPhase) => phase !== 'editing'
