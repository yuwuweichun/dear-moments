import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { loadingWorkAllowed } from '../loading-work'
import { createStickerPeelAudio, type StickerPeelAudio } from '../audio/sticker-peel-audio'
import type { AudioChannelPreference } from '../audio/audio-preferences'
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  boardStickerSize,
  type BoardTransform,
} from '../domain/sticker-board'
import type { StickerArtwork } from '../persistence/sticker-artwork-repository'
import { SceneReadySignal } from './SceneReadySignal'
import {
  createStickerAlphaMask,
  createStickerPeelMaterials,
  beginStickerPeelExit,
  hitStickerPeelEdge,
  hitsOpaqueStickerPixel,
  idleStickerPeelAnimation,
  resetStickerPeelUniforms,
  solveStickerPeelDepth,
  STICKER_PEEL_DEAD_ZONE,
  STICKER_PEEL_DIRECTION_LIMIT,
  STICKER_SNAP_THRESHOLD,
  stepStickerPeelAnimation,
  stepStickerPeelSpring,
  stickerPeelBaseRadius,
  stickerPeelExtent,
  stickerPeelModel,
  updateStickerPeelUniforms,
  updateStickerEntranceUniforms,
  type StickerAlphaMask,
  type StickerPeelAnimation,
  type StickerPeelSpring,
} from './sticker-board-peel'
import { useStickerTexture } from './useStickerTexture'

export interface BoardStickerView {
  work: StickerArtwork
  transform: BoardTransform
}
export interface BoardHandlePosition {
  x: number
  y: number
}
export interface StickerBoardContentsProps {
  dataReady: boolean
  stickers: BoardStickerView[]
  selectedId: string | null
  interactive: boolean
  placing: boolean
  onSelect: (definitionId: string | null) => void
  onMove: (definitionId: string, position: BoardTransform['position'], commit: boolean) => void
  onTransform: (definitionId: string, transform: BoardTransform, commit: boolean) => void
  onDragChange: (dragging: boolean) => void
  onReadyChange: (ready: boolean) => void
  onFailure: () => void
  onRotateHandlePosition?: (position: BoardHandlePosition | null) => void
  sfx: AudioChannelPreference
}

const surfaceZ = 0.18
const boardPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -surfaceZ)
const normalizedPoint = (point: THREE.Vector3) => ({
  x: point.x / BOARD_WIDTH + 0.5,
  y: 0.5 - point.y / BOARD_HEIGHT,
})

function BoardCamera() {
  const { camera, size } = useThree()
  useLayoutEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return
    const fov = 38
    const tangent = Math.tan((fov * Math.PI) / 360)
    const distance = Math.max(
      4.8 / tangent,
      7.2 / ((tangent * size.width) / Math.max(1, size.height)),
    )
    Object.assign(camera, { fov })
    camera.position.set(0, 0, distance)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }, [camera, size.width, size.height])
  return null
}

function CorkBoard() {
  const texture = useMemo(() => {
    const pixels = new Uint8Array(128 * 128 * 4)
    let seed = 31
    for (let index = 0; index < pixels.length; index += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const grain = ((seed >>> 24) / 255 - 0.5) * 38
      pixels.set([183 + grain, 143 + grain, 94 + grain, 255], index)
    }
    const next = new THREE.DataTexture(pixels, 128, 128)
    next.colorSpace = THREE.SRGBColorSpace
    next.wrapS = next.wrapT = THREE.RepeatWrapping
    next.repeat.set(5, 3)
    next.needsUpdate = true
    return next
  }, [])
  useEffect(() => () => texture.dispose(), [texture])
  return (
    <group>
      <mesh receiveShadow>
        <boxGeometry args={[BOARD_WIDTH, BOARD_HEIGHT, 0.32]} />
        <meshStandardMaterial map={texture} roughness={0.95} />
      </mesh>
      {[
        { key: 'top', position: [0, 4.18, 0], size: [12.72, 0.36, 0.52] },
        { key: 'bottom', position: [0, -4.18, 0], size: [12.72, 0.36, 0.52] },
        { key: 'left', position: [-6.18, 0, 0], size: [0.36, 8, 0.52] },
        { key: 'right', position: [6.18, 0, 0], size: [0.36, 8, 0.52] },
      ].map((edge) => (
        <mesh key={edge.key} castShadow position={edge.position as [number, number, number]}>
          <boxGeometry args={edge.size as [number, number, number]} />
          <meshStandardMaterial color="#805a3c" roughness={0.65} />
        </mesh>
      ))}
    </group>
  )
}

type TransformGesture = {
  kind: 'rotate' | 'scale'
  original: BoardTransform
  startAngle: number
  startDistance: number
}
function SelectionHandles({
  size,
  transform,
  disabled,
  onChange,
  onDragChange,
  onRotateHandlePosition,
}: {
  size: { width: number; height: number }
  transform: BoardTransform
  disabled: boolean
  onChange: (transform: BoardTransform, commit: boolean) => void
  onDragChange: (dragging: boolean) => void
  onRotateHandlePosition?: (position: BoardHandlePosition | null) => void
}) {
  const gesture = useRef<TransformGesture | null>(null)
  const { camera, size: viewportSize } = useThree()
  const center = new THREE.Vector2(
    (transform.position.x - 0.5) * BOARD_WIDTH,
    (0.5 - transform.position.y) * BOARD_HEIGHT,
  )
  const point = (event: ThreeEvent<PointerEvent>) =>
    event.ray.intersectPlane(boardPlane, new THREE.Vector3())
  const begin = (kind: TransformGesture['kind'], event: ThreeEvent<PointerEvent>) => {
    if (disabled) return
    event.stopPropagation()
    const next = point(event)
    if (!next) return
    gesture.current = {
      kind,
      original: transform,
      startAngle: Math.atan2(next.y - center.y, next.x - center.x),
      startDistance: Math.max(0.001, Math.hypot(next.x - center.x, next.y - center.y)),
    }
    onDragChange(true)
    ;(event.target as Element).setPointerCapture?.(event.pointerId)
  }
  const nextTransform = (active: TransformGesture, next: THREE.Vector3): BoardTransform => {
    if (active.kind === 'scale') {
      const distance = Math.hypot(next.x - center.x, next.y - center.y)
      return {
        ...active.original,
        scale: (active.original.scale * distance) / active.startDistance,
      }
    }
    const angle = Math.atan2(next.y - center.y, next.x - center.x)
    return {
      ...active.original,
      rotation: active.original.rotation - (angle - active.startAngle),
    }
  }
  const move = (event: ThreeEvent<PointerEvent>) => {
    const active = gesture.current
    const next = active && point(event)
    if (!active || !next) return
    event.stopPropagation()
    onChange(nextTransform(active, next), false)
  }
  const end = (event: ThreeEvent<PointerEvent>, cancel: boolean) => {
    const active = gesture.current
    if (!active) return
    event.stopPropagation()
    gesture.current = null
    onDragChange(false)
    if (typeof document !== 'undefined') document.body.style.cursor = ''
    ;(event.target as Element).releasePointerCapture?.(event.pointerId)
    const next = point(event)
    onChange(
      cancel || !next ? active.original : nextTransform(active, next),
      !cancel && Boolean(next),
    )
  }
  const setCursor = (cursor: 'nwse-resize' | 'grab' | 'grabbing' | '') => {
    if (typeof document !== 'undefined') document.body.style.cursor = cursor
  }
  const handlers = {
    onPointerMove: move,
    onPointerUp: (event: ThreeEvent<PointerEvent>) => end(event, false),
    onPointerCancel: (event: ThreeEvent<PointerEvent>) => end(event, true),
    onLostPointerCapture: (event: ThreeEvent<PointerEvent>) => end(event, true),
  }
  const shortestSide = Math.min(size.width, size.height)
  const bracketLength = THREE.MathUtils.clamp(shortestSide * 0.13, 0.1, 0.18)
  const bracketThickness = 0.022
  const visibleRadius = THREE.MathUtils.clamp(shortestSide * 0.045, 0.055, 0.082)
  const hitRadius = Math.max(0.14, visibleRadius * 1.9)
  useLayoutEffect(() => {
    if (!onRotateHandlePosition || !(camera instanceof THREE.PerspectiveCamera)) return
    const handleY = size.height / 2 + 0.205
    const world = new THREE.Vector3(
      center.x + Math.sin(transform.rotation) * handleY,
      center.y + Math.cos(transform.rotation) * handleY,
      surfaceZ,
    )
    world.project(camera)
    onRotateHandlePosition({
      x: ((world.x + 1) * viewportSize.width) / 2,
      y: ((1 - world.y) * viewportSize.height) / 2,
    })
    return () => onRotateHandlePosition(null)
  }, [
    camera,
    center.x,
    center.y,
    onRotateHandlePosition,
    size.height,
    transform.rotation,
    viewportSize.height,
    viewportSize.width,
  ])
  const cornerOffset = 0.035
  const corners = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const
  return (
    <group position={[0, 0, 0.035]}>
      {corners.map(([x, y]) => {
        const cornerX = x * (size.width / 2 + cornerOffset)
        const cornerY = y * (size.height / 2 + cornerOffset)
        return (
          <group key={`${x}-${y}`}>
            <mesh position={[cornerX - (x * bracketLength) / 2, cornerY, 0]}>
              <planeGeometry args={[bracketLength, bracketThickness]} />
              <meshBasicMaterial
                color="#fff6e8"
                transparent
                opacity={0.84}
                depthTest={false}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[cornerX, cornerY - (y * bracketLength) / 2, 0]}>
              <planeGeometry args={[bracketThickness, bracketLength]} />
              <meshBasicMaterial
                color="#fff6e8"
                transparent
                opacity={0.84}
                depthTest={false}
                toneMapped={false}
              />
            </mesh>
          </group>
        )
      })}
      <mesh position={[size.width / 2 + cornerOffset, -size.height / 2 - cornerOffset, 0.01]}>
        <circleGeometry args={[visibleRadius, 32]} />
        <meshBasicMaterial color="#ffffff" depthTest={false} toneMapped={false} />
      </mesh>
      <mesh
        name="sticker-scale-handle"
        position={[size.width / 2 + cornerOffset, -size.height / 2 - cornerOffset, 0.02]}
        onPointerOver={() => setCursor(gesture.current ? 'grabbing' : 'nwse-resize')}
        onPointerOut={() => setCursor(gesture.current ? 'grabbing' : '')}
        onPointerDown={(event) => {
          setCursor('grabbing')
          begin('scale', event)
        }}
        {...handlers}
      >
        <circleGeometry args={[hitRadius, 24]} />
        <meshBasicMaterial colorWrite={false} depthWrite={false} depthTest={false} />
      </mesh>
      <mesh position={[0, size.height / 2 + 0.095, 0]}>
        <planeGeometry args={[bracketThickness * 0.72, 0.12]} />
        <meshBasicMaterial
          color="#fff6e8"
          transparent
          opacity={0.56}
          depthTest={false}
          toneMapped={false}
        />
      </mesh>
      <mesh
        name="sticker-rotate-handle"
        position={[0, size.height / 2 + 0.205, 0.02]}
        onPointerOver={() => setCursor(gesture.current ? 'grabbing' : 'grab')}
        onPointerOut={() => setCursor(gesture.current ? 'grabbing' : '')}
        onPointerDown={(event) => {
          setCursor('grabbing')
          begin('rotate', event)
        }}
        {...handlers}
      >
        <circleGeometry args={[hitRadius, 24]} />
        <meshBasicMaterial colorWrite={false} depthWrite={false} depthTest={false} />
      </mesh>
    </group>
  )
}

function createAlphaMask(texture: THREE.Texture): StickerAlphaMask | null {
  const image = texture.image as
    { width?: number; height?: number; data?: ArrayLike<number> } | undefined
  const width = image?.width ?? 0
  const height = image?.height ?? 0
  if (!width || !height) return null
  if (image?.data) return createStickerAlphaMask(image.data, width, height)
  if (typeof document === 'undefined') return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return null
    context.drawImage(texture.image as CanvasImageSource, 0, 0, width, height)
    return createStickerAlphaMask(context.getImageData(0, 0, width, height).data, width, height)
  } catch {
    return null
  }
}

type PeelGesture = {
  origin: THREE.Vector2
  start: THREE.Vector2
  inward: THREE.Vector2
  direction: THREE.Vector2
  extent: number
  baseRadius: number
}

function BoardSticker({
  item,
  index,
  selected,
  interactive,
  placing,
  peelActive,
  peelAvailable,
  peelAudio,
  onPeelActive,
  onSelect,
  onMove,
  onTransform,
  onDragChange,
  onLoaded,
  onFailure,
  onRotateHandlePosition,
}: {
  item: BoardStickerView
  index: number
  selected: boolean
  interactive: boolean
  placing: boolean
  peelActive: boolean
  peelAvailable: boolean
  onPeelActive: (id: string | null) => void
  peelAudio: StickerPeelAudio
  onSelect: StickerBoardContentsProps['onSelect']
  onMove: StickerBoardContentsProps['onMove']
  onTransform: StickerBoardContentsProps['onTransform']
  onDragChange: StickerBoardContentsProps['onDragChange']
  onLoaded: (id: string, loaded: boolean) => void
  onFailure: () => void
  onRotateHandlePosition?: StickerBoardContentsProps['onRotateHandlePosition']
}) {
  const { work, transform } = item
  const id = work.definition.id
  const texture = useStickerTexture(work.asset.blob, onFailure)
  const { camera, size: viewportSize, setFrameloop } = useThree()
  const moving = useRef<{
    offset: { x: number; y: number }
    original: BoardTransform['position']
  } | null>(null)
  const visual = useRef<THREE.Group>(null)
  const peeling = useRef<PeelGesture | null>(null)
  const peelDragging = useRef(false)
  const spring = useRef<StickerPeelSpring>({
    depth: 0,
    velocity: 0,
    target: 0,
    active: false,
  })
  const animation = useRef<StickerPeelAnimation>(idleStickerPeelAnimation())
  const [peelPhase, setPeelPhase] = useState<'idle' | 'exiting' | 'entering'>('idle')
  const size = boardStickerSize(work.asset.width, work.asset.height, transform.scale)
  const { width: stickerWidth, height: stickerHeight } = size
  const dynamic = selected || peelActive
  const geometry = useMemo(
    () =>
      new THREE.PlaneGeometry(
        stickerWidth,
        stickerHeight,
        dynamic ? 160 : 1,
        dynamic
          ? Math.min(
              192,
              Math.max(56, Math.round(160 / Math.max(stickerWidth / stickerHeight, 0.35))),
            )
          : 1,
      ),
    [dynamic, stickerHeight, stickerWidth],
  )
  const peel = useMemo(
    () =>
      texture
        ? createStickerPeelMaterials(texture, {
            width: stickerWidth,
            height: stickerHeight,
          })
        : null,
    [stickerHeight, stickerWidth, texture],
  )
  const alphaMask = useMemo(() => (texture ? createAlphaMask(texture) : null), [texture])
  useEffect(
    () => () => {
      geometry.dispose()
      peel?.material.dispose()
      peel?.residue.dispose()
      peel?.depth.dispose()
    },
    [geometry, peel],
  )
  useEffect(() => {
    onLoaded(id, Boolean(texture))
    return () => onLoaded(id, false)
  }, [id, onLoaded, texture])
  useEffect(
    () => () => {
      if (!peelActive) return
      onPeelActive(null)
      setFrameloop(loadingWorkAllowed() ? 'always' : 'never')
    },
    [onPeelActive, peelActive, setFrameloop],
  )
  const boardPoint = (event: ThreeEvent<PointerEvent>) =>
    event.ray.intersectPlane(boardPlane, new THREE.Vector3())
  const localPoint = (event: ThreeEvent<PointerEvent>) => {
    const next = boardPoint(event)
    if (!next) return null
    const x = next.x - (transform.position.x - 0.5) * BOARD_WIDTH
    const y = next.y - (0.5 - transform.position.y) * BOARD_HEIGHT
    const cosine = Math.cos(transform.rotation)
    const sine = Math.sin(transform.rotation)
    return new THREE.Vector2(cosine * x - sine * y, sine * x + cosine * y)
  }
  const positionFromEvent = (event: ThreeEvent<PointerEvent>) => {
    const next = boardPoint(event)
    const offset = moving.current?.offset
    return next && offset
      ? {
          x: next.x / BOARD_WIDTH + 0.5 + offset.x,
          y: 0.5 - next.y / BOARD_HEIGHT + offset.y,
        }
      : null
  }
  const pixelsPerWorld =
    camera instanceof THREE.PerspectiveCamera
      ? viewportSize.height /
        (2 *
          Math.tan((camera.fov * Math.PI) / 360) *
          Math.max(0.001, Math.abs(camera.position.z - surfaceZ)))
      : viewportSize.height / BOARD_HEIGHT
  const applyDepth = (depth: number, active: PeelGesture, tension = 0) => {
    if (!peel) return
    const model = stickerPeelModel(depth, active.extent, active.baseRadius)
    updateStickerPeelUniforms(peel.uniforms, model, active.extent, tension)
  }
  const resetVisual = useCallback(() => {
    if (visual.current) {
      visual.current.position.set(0, 0, 0)
      visual.current.rotation.z = 0
    }
    if (peel) resetStickerPeelUniforms(peel.uniforms)
  }, [peel])
  const releasePeel = useCallback(() => {
    peelDragging.current = false
    peeling.current = null
    spring.current = { depth: 0, velocity: 0, target: 0, active: false }
    animation.current = idleStickerPeelAnimation()
    setPeelPhase('idle')
    resetVisual()
    onPeelActive(null)
    setFrameloop(loadingWorkAllowed() ? 'always' : 'never')
  }, [onPeelActive, resetVisual, setFrameloop])
  useEffect(() => {
    const cancel = () => {
      if (moving.current) {
        const original = moving.current.original
        moving.current = null
        onMove(id, original, false)
        onDragChange(false)
      }
      if (peeling.current || animation.current.phase !== 'idle') {
        peelAudio.stop()
        releasePeel()
        onDragChange(false)
      }
    }
    const visibility = () => {
      if (document.visibilityState === 'hidden') cancel()
    }
    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('blur', cancel)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [id, onDragChange, onMove, peelAudio, releasePeel])
  useFrame((_, delta) => {
    const active = peeling.current
    if (!peel || !active) return
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
    if (animation.current.phase !== 'idle') {
      const previousPhase = animation.current.phase
      animation.current = stepStickerPeelAnimation(
        animation.current,
        delta,
        Math.max(BOARD_WIDTH, BOARD_HEIGHT),
        reducedMotion,
      )
      if (visual.current) {
        visual.current.position.set(animation.current.offset.x, animation.current.offset.y, 0)
        visual.current.rotation.z = animation.current.rotation
      }
      updateStickerEntranceUniforms(
        peel.uniforms,
        animation.current.entranceScale,
        animation.current.entranceSweep,
      )
      if (previousPhase === 'exiting' && animation.current.phase === 'entering') {
        applyDepth(0, active)
        peelAudio.playReappear()
        setPeelPhase('entering')
      }
      if (animation.current.phase === 'idle') releasePeel()
      return
    }
    if (!spring.current.active) return
    spring.current = stepStickerPeelSpring(spring.current, delta, active.extent, reducedMotion)
    applyDepth(spring.current.depth, active)
    peelAudio.update(
      spring.current.depth / Math.max(active.extent, 0.001),
      performance.now(),
      active.direction.x,
    )
    if (!spring.current.active && spring.current.depth === 0) {
      peelAudio.end(0)
      releasePeel()
    }
  })
  const begin = (event: ThreeEvent<PointerEvent>) => {
    if (!interactive || animation.current.phase !== 'idle') return
    const local = localPoint(event)
    const board = boardPoint(event)
    if (!local || !board) return
    const hit =
      selected && !placing && peelAvailable
        ? hitStickerPeelEdge(local, size, alphaMask, pixelsPerWorld)
        : null
    if (!hit && !hitsOpaqueStickerPixel(local, size, alphaMask)) return
    event.stopPropagation()
    onSelect(id)
    if (hit && peel) {
      const baseRadius = stickerPeelBaseRadius(size)
      const direction = hit.inward.clone()
      const extent = stickerPeelExtent(hit.local, direction, size, alphaMask)
      peeling.current = {
        origin: hit.local.clone(),
        start: hit.local.clone(),
        inward: hit.inward.clone(),
        direction,
        extent,
        baseRadius,
      }
      peelDragging.current = true
      spring.current = { depth: 0, velocity: 0, target: 0, active: false }
      peel.uniforms.uOrigin.value.copy(hit.local)
      peel.uniforms.uPeelDir.value.copy(direction)
      applyDepth(0, peeling.current)
      resetVisual()
      peelAudio.unlock()
      peelAudio.begin(0, performance.now())
      onPeelActive(id)
      setFrameloop('always')
    } else {
      const point = normalizedPoint(board)
      moving.current = {
        offset: {
          x: transform.position.x - point.x,
          y: transform.position.y - point.y,
        },
        original: { ...transform.position },
      }
    }
    onDragChange(true)
    ;(event.target as Element).setPointerCapture?.(event.pointerId)
  }
  const move = (event: ThreeEvent<PointerEvent>) => {
    if (!interactive) return
    if (peelDragging.current && peeling.current) {
      event.stopPropagation()
      const local = localPoint(event)
      if (!local) return
      const active = peeling.current
      const drag = local.clone().sub(active.start)
      const distance = drag.length()
      if (distance > STICKER_PEEL_DEAD_ZONE) {
        const candidate = drag.clone().normalize()
        if (candidate.dot(active.inward) < STICKER_PEEL_DIRECTION_LIMIT) {
          spring.current = {
            depth: spring.current.depth,
            velocity: 0,
            target: 0,
            active: true,
          }
          return
        }
        active.direction.copy(candidate)
      } else active.direction.copy(active.inward)
      active.extent = stickerPeelExtent(active.origin, active.direction, size, alphaMask)
      const targetDepth = solveStickerPeelDepth(distance, active.extent, active.baseRadius)
      if (spring.current.depth - targetDepth > active.extent * 0.035)
        spring.current = {
          ...spring.current,
          target: targetDepth,
          active: true,
        }
      else {
        spring.current = {
          depth: targetDepth,
          velocity: 0,
          target: targetDepth,
          active: false,
        }
        const full = stickerPeelModel(active.extent, active.extent, active.baseRadius)
        const detachedDistance = Math.max(0, distance - full.projection)
        const ratio = Math.min(1, detachedDistance / Math.max(active.extent * 0.45, 0.12))
        const tension = ratio * ratio * (3 - 2 * ratio)
        applyDepth(targetDepth, active, tension)
        if (visual.current) {
          const compensation = full.projection - active.extent * 2
          const offset = detachedDistance + compensation * tension
          visual.current.position.set(active.direction.x * offset, active.direction.y * offset, 0)
        }
      }
      peel?.uniforms.uPeelDir.value.copy(active.direction)
      peelAudio.update(
        targetDepth / Math.max(active.extent, 0.001),
        performance.now(),
        active.direction.x,
      )
    } else if (moving.current) {
      event.stopPropagation()
      const position = positionFromEvent(event)
      if (position) onMove(id, position, false)
    }
  }
  const end = (event: ThreeEvent<PointerEvent>, cancel: boolean) => {
    if (!moving.current && !peelDragging.current) return
    event.stopPropagation()
    ;(event.target as Element).releasePointerCapture?.(event.pointerId)
    if (peelDragging.current && peeling.current) {
      peelDragging.current = false
      const active = peeling.current
      const progress = spring.current.depth / Math.max(active.extent, 0.001)
      if (!cancel && progress >= STICKER_SNAP_THRESHOLD) {
        applyDepth(active.extent, active, peel?.uniforms.uDetachedTension.value ?? 0)
        peelAudio.update(1, performance.now(), active.direction.x)
        peelAudio.end(1)
        const reducedMotion =
          typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
        if (reducedMotion) releasePeel()
        else {
          animation.current = beginStickerPeelExit(
            active.direction,
            visual.current
              ? { x: visual.current.position.x, y: visual.current.position.y }
              : undefined,
          )
          setPeelPhase('exiting')
        }
      } else {
        peelAudio.end(progress)
        spring.current = {
          depth: spring.current.depth,
          velocity: 0,
          target: 0,
          active: true,
        }
      }
    } else if (moving.current) {
      const original = moving.current.original
      const position = cancel ? original : (positionFromEvent(event) ?? original)
      moving.current = null
      onMove(id, position, !cancel)
    }
    onDragChange(false)
  }
  if (!texture || !peel) return null
  return (
    <group
      position={[
        (transform.position.x - 0.5) * BOARD_WIDTH,
        (0.5 - transform.position.y) * BOARD_HEIGHT,
        surfaceZ + index * 0.00001,
      ]}
      rotation={[0, 0, -transform.rotation]}
    >
      <mesh name="sticker-residue" position={[0, 0, -0.002]} renderOrder={index * 3}>
        <primitive object={geometry} attach="geometry" />
        <primitive object={peel.residue} attach="material" />
      </mesh>
      <group ref={visual}>
        <mesh
          name="sticker-body"
          castShadow
          receiveShadow
          renderOrder={index * 3 + 2}
          onClick={(event) => {
            event.stopPropagation()
            if (interactive && peelPhase === 'idle') onSelect(id)
          }}
          onPointerDown={begin}
          onPointerMove={move}
          onPointerUp={(event) => end(event, false)}
          onPointerCancel={(event) => end(event, true)}
          onLostPointerCapture={(event) => end(event, true)}
        >
          <primitive object={geometry} attach="geometry" />
          <primitive object={peel.material} attach="material" />
          <primitive object={peel.depth} attach="customDepthMaterial" />
        </mesh>
      </group>
      {selected && peelPhase === 'idle' ? (
        <SelectionHandles
          size={size}
          transform={transform}
          disabled={!interactive}
          onChange={(next, commit) => onTransform(id, next, commit)}
          onDragChange={onDragChange}
          onRotateHandlePosition={onRotateHandlePosition}
        />
      ) : null}
    </group>
  )
}

export function StickerBoardContents(props: StickerBoardContentsProps) {
  const [loaded, setLoaded] = useState<Set<string>>(() => new Set())
  const [peelingId, setPeelingId] = useState<string | null>(null)
  const [peelAudio] = useState(() => createStickerPeelAudio(props.sfx))
  useEffect(() => peelAudio.configure(props.sfx), [peelAudio, props.sfx])
  useEffect(() => () => peelAudio.destroy(), [peelAudio])
  const markLoaded = useCallback((id: string, ready: boolean) => {
    setLoaded((current) => {
      if (current.has(id) === ready) return current
      const next = new Set(current)
      if (ready) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])
  return (
    <>
      <BoardCamera />
      <color attach="background" args={['#bcc2b3']} />
      <hemisphereLight args={['#fff4df', '#817260', 1.8]} />
      <directionalLight castShadow intensity={2.2} position={[-5, 8, 12]} />
      <CorkBoard />
      <mesh
        name="sticker-board-hit"
        position={[0, 0, surfaceZ - 0.005]}
        onClick={(event) => {
          if (!props.interactive) return
          event.stopPropagation()
          if (props.placing && props.selectedId)
            props.onMove(props.selectedId, normalizedPoint(event.point), false)
          else props.onSelect(null)
        }}
      >
        <planeGeometry args={[BOARD_WIDTH, BOARD_HEIGHT]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      {props.stickers.map((item, index) => (
        <BoardSticker
          key={item.work.definition.id}
          item={item}
          index={index}
          selected={props.selectedId === item.work.definition.id}
          interactive={props.interactive}
          placing={props.placing}
          peelActive={peelingId === item.work.definition.id}
          peelAvailable={peelingId === null || peelingId === item.work.definition.id}
          onPeelActive={setPeelingId}
          peelAudio={peelAudio}
          onSelect={props.onSelect}
          onMove={props.onMove}
          onTransform={props.onTransform}
          onDragChange={props.onDragChange}
          onLoaded={markLoaded}
          onFailure={props.onFailure}
          onRotateHandlePosition={props.onRotateHandlePosition}
        />
      ))}
      <SceneReadySignal
        ready={
          props.dataReady && props.stickers.every(({ work }) => loaded.has(work.definition.id))
        }
        onReadyChange={props.onReadyChange}
      />
    </>
  )
}
