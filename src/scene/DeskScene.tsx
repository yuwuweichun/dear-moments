import { OPEN_SPACE_TRIAL } from './open-space-trial'
import {
  scheduleLoadingWork,
  loadingWorkAllowed,
  subscribeLoadingWork,
  waitForLoadingWork,
} from '../loading-work'
import {
  createRoot,
  events,
  extend,
  unmountComponentAtNode,
  useFrame,
  useThree,
} from '@react-three/fiber'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { ReconcilerRoot, RootState } from '@react-three/fiber'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

import type { WindowViewId } from '../domain/window-view'
import type { WallpaperThemeId } from '../domain/wallpaper-theme'
import { createProceduralLake } from './models/procedural-lake'
import type { PlacedSticker, StickerPosition, WallStickerPosition } from '../domain/sticker'
import { useAppStore } from '../state/app-store-context'
import { STUDY_ROOM_MODEL_SPEC } from './models/model-specs'
import type { NotebookPhase, PastTracesPhase, StickerWorkflow } from '../state/app-store'
import { NotebookObject } from './NotebookObject'
import { createStudyRoomShellModelAsync } from './models/create-study-room-shell-model'
import { advanceProceduralSky } from './models/procedural-sky'
import { createJournalDesk, JOURNAL_BACKGROUND } from './models/journal-models'
import { PAST_TRACE_DRAWER_DURATION_SECONDS } from '../domain/past-trace'
import { ToySpaceContents, WindowSpaceContents, type RenderedSpace } from './FeatureSpaceContents'
import { disposeGltfScene } from './dispose-gltf-scene'
import { SceneReadySignal } from './SceneReadySignal'
import {
  advanceJokeBearBounce,
  createJokeBearBounce,
  getJokeBearHit,
  playJokeBearSoundOnHit,
  type JokeBearBounce,
} from './jokebear-interaction'
import {
  easeInOutCubic,
  easeInOutQuintic,
  getNotebookTransitionDuration,
  setCubicBezierPoint,
} from './notebook-transition'
import { clearSceneReloadAttempt } from './dev-scene-recovery'

extend({
  AmbientLight: THREE.AmbientLight,
  BoxGeometry: THREE.BoxGeometry,
  CircleGeometry: THREE.CircleGeometry,
  Color: THREE.Color,
  CylinderGeometry: THREE.CylinderGeometry,
  DirectionalLight: THREE.DirectionalLight,
  Group: THREE.Group,
  HemisphereLight: THREE.HemisphereLight,
  Mesh: THREE.Mesh,
  MeshBasicMaterial: THREE.MeshBasicMaterial,
  MeshStandardMaterial: THREE.MeshStandardMaterial,
  PlaneGeometry: THREE.PlaneGeometry,
  RingGeometry: THREE.RingGeometry,
  ShadowMaterial: THREE.ShadowMaterial,
})

interface ManagedRoot {
  disposeTimer: number | null
  root: ReconcilerRoot<HTMLCanvasElement>
  users: number
}

const managedRoots = new WeakMap<HTMLCanvasElement, ManagedRoot>()

const acquireRoot = (canvas: HTMLCanvasElement) => {
  const existing = managedRoots.get(canvas)
  if (existing) {
    if (existing.disposeTimer !== null) window.clearTimeout(existing.disposeTimer)
    existing.disposeTimer = null
    existing.users += 1
    return existing.root
  }

  const managed: ManagedRoot = {
    disposeTimer: null,
    root: createRoot(canvas),
    users: 1,
  }
  managedRoots.set(canvas, managed)
  return managed.root
}

const releaseRoot = (canvas: HTMLCanvasElement, onReleased?: () => void) => {
  const managed = managedRoots.get(canvas)
  if (!managed) {
    onReleased?.()
    return
  }
  managed.users -= 1
  if (managed.users > 0) return
  managed.disposeTimer = window.setTimeout(() => {
    if (managed.users > 0) return
    unmountComponentAtNode(canvas, () => {
      managedRoots.delete(canvas)
      onReleased?.()
    })
  }, 0)
}

interface CameraPose {
  fov: number
  position: THREE.Vector3
  target: THREE.Vector3
}

const quaternionForPose = (pose: CameraPose) => {
  const poseCamera = new THREE.PerspectiveCamera()
  poseCamera.position.copy(pose.position)
  poseCamera.lookAt(pose.target)
  return poseCamera.quaternion.clone()
}

const applyCameraPose = (camera: THREE.PerspectiveCamera, pose: CameraPose) => {
  camera.position.copy(pose.position)
  camera.quaternion.copy(quaternionForPose(pose))
  camera.fov = pose.fov
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld(true)
}

const cameraPose = (
  position: [number, number, number],
  target: [number, number, number],
  fov: number,
) => ({
  position: new THREE.Vector3(...position),
  target: new THREE.Vector3(...target),
  fov,
})

const getCameraPoses = (width: number, height: number) => {
  const mobile = width < 700
  const front = mobile
    ? cameraPose([2.9, 11.8, 13.9], [-0.6, -0.4, 0.55], 44)
    : cameraPose([9.29, 17.3, 42.29], [0, -1.85, 0], 15)
  const framingScale = Math.max(1, (mobile ? 0.46 : 1.2) / (width / height))
  front.fov = THREE.MathUtils.radToDeg(
    2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(front.fov / 2)) * framingScale),
  )
  return {
    front,
    near: mobile
      ? cameraPose([-1.3, 10.6, 5], [-1.3, 0.17, 0.74], 43)
      : cameraPose([-1.3, 8.2, 4.9], [-1.3, 0.17, 0.74], 37),
  }
}

interface CameraTransition {
  control1: THREE.Vector3
  control2: THREE.Vector3
  currentTarget: THREE.Vector3
  fromPosition: THREE.Vector3
  fromTarget: THREE.Vector3
  kind: 'approaching' | 'retreating'
  startedAt: number
  toPosition: THREE.Vector3
  toTarget: THREE.Vector3
}

interface CameraResetTransition {
  fromFov: number
  fromPosition: THREE.Vector3
  fromQuaternion: THREE.Quaternion
  startedAt: number
  toPose: CameraPose
  toQuaternion: THREE.Quaternion
}

const CAMERA_RESET_DURATION_SECONDS = 0.7

interface CameraRigProps {
  allowOrbit: boolean
  notebookPhase: NotebookPhase
  onAdvance: (from: NotebookPhase) => void
  reducedMotion: boolean
}

export function CameraRig({ allowOrbit, notebookPhase, onAdvance, reducedMotion }: CameraRigProps) {
  const { camera, gl, size } = useThree()
  const transition = useRef<CameraTransition | null>(null)
  const resetTransition = useRef<CameraResetTransition | null>(null)
  const previouslyAllowedOrbit = useRef(allowOrbit)

  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return
    const poses = getCameraPoses(size.width, size.height)

    if (notebookPhase === 'desk') {
      transition.current = null
      if (!resetTransition.current) applyCameraPose(camera, poses.front)
      return
    }
    if (notebookPhase === 'editing') {
      transition.current = null
      return
    }
    if (notebookPhase === 'opening' || notebookPhase === 'closing') {
      transition.current = null
      return
    }

    const fromPosition = camera.position.clone()
    const destination = notebookPhase === 'approaching' ? poses.near : poses.front
    const toTarget = destination.target.clone()
    const toPosition = destination.position.clone()
    if (notebookPhase === 'approaching') {
      const framingScale =
        Math.tan(THREE.MathUtils.degToRad(destination.fov / 2)) /
        Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
      toPosition.sub(destination.target).multiplyScalar(framingScale).add(destination.target)
    }
    const fromTarget =
      notebookPhase === 'approaching'
        ? camera.position
            .clone()
            .addScaledVector(
              new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion),
              camera.position.distanceTo(destination.target),
            )
        : poses.near.target.clone()
    const travel = new THREE.Vector3().subVectors(toPosition, fromPosition)
    const arcOffset = new THREE.Vector3(0, Math.min(0.5, travel.length() * 0.04), 0)

    transition.current = {
      control1: fromPosition
        .clone()
        .addScaledVector(travel, 1 / 3)
        .add(arcOffset),
      control2: fromPosition
        .clone()
        .addScaledVector(travel, 2 / 3)
        .add(arcOffset),
      currentTarget: fromTarget.clone(),
      fromPosition,
      fromTarget,
      kind: notebookPhase,
      startedAt: performance.now(),
      toPosition,
      toTarget,
    }
  }, [camera, notebookPhase, size.height, size.width])

  useEffect(() => {
    if (!allowOrbit || notebookPhase !== 'desk') return

    const canvas = gl.domElement
    const controls = new OrbitControls(camera)
    controls.target.copy(getCameraPoses(size.width, size.height).front.target)
    controls.enablePan = false
    controls.enableZoom = false
    controls.maxPolarAngle = Math.PI / 2
    controls.update()
    controls.connect(canvas)

    // A drag that starts on a desk object can still produce a click on it.
    let rotated = false
    const startGesture = () => {
      rotated = false
    }
    const markRotation = () => {
      rotated = true
    }
    const suppressDragClick = (event: MouseEvent) => {
      if (rotated && event.detail > 0) event.stopPropagation()
    }
    canvas.addEventListener('pointerdown', startGesture, true)
    canvas.addEventListener('click', suppressDragClick, true)
    controls.addEventListener('change', markRotation)

    return () => {
      canvas.removeEventListener('pointerdown', startGesture, true)
      canvas.removeEventListener('click', suppressDragClick, true)
      controls.removeEventListener('change', markRotation)
      controls.dispose()
    }
  }, [allowOrbit, camera, gl, notebookPhase, size.height, size.width])

  useEffect(() => {
    const wasAllowed = previouslyAllowedOrbit.current
    previouslyAllowedOrbit.current = allowOrbit
    if (allowOrbit) {
      resetTransition.current = null
      return
    }
    if (notebookPhase !== 'desk') {
      resetTransition.current = null
      return
    }
    if (
      camera instanceof THREE.PerspectiveCamera &&
      (wasAllowed || resetTransition.current)
    ) {
      const toPose = getCameraPoses(size.width, size.height).front
      resetTransition.current = {
        fromFov: camera.fov,
        fromPosition: camera.position.clone(),
        fromQuaternion: camera.quaternion.clone(),
        startedAt: performance.now(),
        toPose,
        toQuaternion: quaternionForPose(toPose),
      }
    }
  }, [allowOrbit, camera, notebookPhase, size.height, size.width])

  useFrame((state) => {
    if (!(state.camera instanceof THREE.PerspectiveCamera)) return
    const frameCamera = state.camera
    const activeReset = resetTransition.current
    if (activeReset) {
      const duration = reducedMotion ? 0 : CAMERA_RESET_DURATION_SECONDS
      const elapsed = (performance.now() - activeReset.startedAt) / 1000
      const progress = duration === 0 ? 1 : easeInOutCubic(Math.min(elapsed / duration, 1))
      frameCamera.position.lerpVectors(
        activeReset.fromPosition,
        activeReset.toPose.position,
        progress,
      )
      frameCamera.quaternion.slerpQuaternions(
        activeReset.fromQuaternion,
        activeReset.toQuaternion,
        progress,
      )
      frameCamera.fov = THREE.MathUtils.lerp(activeReset.fromFov, activeReset.toPose.fov, progress)
      frameCamera.updateProjectionMatrix()
      frameCamera.updateMatrixWorld(true)
      if (progress === 1) resetTransition.current = null
      return
    }
    const active = transition.current
    if (!active) return

    const duration = getNotebookTransitionDuration(active.kind, reducedMotion, size.width < 700)
    const elapsed = Math.min((performance.now() - active.startedAt) / 1000, duration)
    const progress = easeInOutQuintic(elapsed / duration)

    setCubicBezierPoint(
      frameCamera.position,
      active.fromPosition,
      active.control1,
      active.control2,
      active.toPosition,
      progress,
    )
    active.currentTarget.lerpVectors(active.fromTarget, active.toTarget, progress)
    frameCamera.lookAt(active.currentTarget)
    frameCamera.updateMatrixWorld(true)

    if (elapsed >= duration) {
      transition.current = null
      onAdvance(active.kind)
    }
  })

  return null
}

const disposeFactoryModel = (model: THREE.Group) => {
  const dispose = model.userData.dispose
  if (typeof dispose === 'function') dispose()
}

interface DeskBodyProps {
  onReadyChange: (ready: boolean) => void
  onUnavailable: () => void
  onOpenPastTraces: () => void
  onSettlePastTraces: () => void
  pastTracesPhase: PastTracesPhase
  reducedMotion: boolean
}

function DeskBody({
  onReadyChange,
  onUnavailable,
  onOpenPastTraces,
  onSettlePastTraces,
  pastTracesPhase,
  reducedMotion,
}: DeskBodyProps) {
  const [model, setModel] = useState<ReturnType<typeof createJournalDesk> | null>(null)
  const progressRef = useRef(pastTracesPhase === 'open' || pastTracesPhase === 'closing' ? 1 : 0)
  const settledPhaseRef = useRef<PastTracesPhase | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let pendingModel: ReturnType<typeof createJournalDesk> | null = null
    const load = async () => {
      await waitForLoadingWork(signal)
      const assetsPath = `${import.meta.env.BASE_URL}assets/`
      const response = await fetch(`${assetsPath}dear-moments-desk.glb`, { signal })
      if (!response.ok) throw new Error(`Journal desk GLB request failed (${response.status})`)
      const data = await response.arrayBuffer()
      await waitForLoadingWork(signal)
      const { scene } = await new GLTFLoader().parseAsync(data, assetsPath)
      if (signal.aborted) {
        disposeGltfScene(scene)
        return
      }
      pendingModel = createJournalDesk(scene)
      await waitForLoadingWork(signal)
      if (signal.aborted) return
      pendingModel.setDrawerProgress(easeInOutCubic(progressRef.current))
      setModel(pendingModel)
      onReadyChange(true)
    }
    void load().catch((error: unknown) => {
      if (signal.aborted) return
      console.error('Failed to load the journal desk', error)
      onUnavailable()
    })
    return () => {
      controller.abort()
      pendingModel?.dispose()
      onReadyChange(false)
    }
  }, [onReadyChange, onUnavailable])

  useEffect(() => {
    settledPhaseRef.current = null
  }, [pastTracesPhase])

  useEffect(
    () => () => {
      document.body.style.cursor = ''
    },
    [],
  )

  useFrame((_state, delta) => {
    if (!model) return
    const target = pastTracesPhase === 'opening' || pastTracesPhase === 'open' ? 1 : 0
    if (
      progressRef.current === target &&
      (pastTracesPhase === 'open' || pastTracesPhase === 'closed')
    ) {
      return
    }
    const distance = reducedMotion ? 1 : delta / PAST_TRACE_DRAWER_DURATION_SECONDS
    const next =
      progressRef.current < target
        ? Math.min(target, progressRef.current + distance)
        : Math.max(target, progressRef.current - distance)
    const reached = next === target
    progressRef.current = reached ? target : next
    model.setDrawerProgress(easeInOutCubic(progressRef.current))

    if (
      reached &&
      (pastTracesPhase === 'opening' || pastTracesPhase === 'closing') &&
      settledPhaseRef.current !== pastTracesPhase
    ) {
      settledPhaseRef.current = pastTracesPhase
      onSettlePastTraces()
    }
  })

  if (!model) return null

  return (
    <>
      <primitive object={model.root} dispose={null} />
      {pastTracesPhase === 'closed' ? (
        <mesh
          name="past-traces-center-drawer-hit-surface"
          position={model.drawerHitPosition}
          onClick={(event) => {
            event.stopPropagation()
            document.body.style.cursor = ''
            onOpenPastTraces()
          }}
          onPointerOut={() => {
            document.body.style.cursor = ''
          }}
          onPointerOver={(event) => {
            event.stopPropagation()
            document.body.style.cursor = 'pointer'
          }}
        >
          <boxGeometry args={model.drawerHitSize.toArray()} />
          <meshBasicMaterial colorWrite={false} depthWrite={false} opacity={0} transparent />
        </mesh>
      ) : null}
    </>
  )
}

export function StudyRoomShell({
  onReadyChange,
  windowViewId = 'sky',
  reducedMotion,
  onPlayJokeBearSfx,
  onUnavailable,
  openSpace = OPEN_SPACE_TRIAL,
}: {
  onReadyChange: (ready: boolean) => void
  wallpaperThemeId?: WallpaperThemeId
  openSpace?: boolean
  windowViewId?: WindowViewId
  reducedMotion: boolean
  onPlayJokeBearSfx: () => void
  onUnavailable?: () => void
}) {
  const [model, setModel] = useState<THREE.Group | null>(null)
  const displayed = useRef<THREE.Group | null>(null)
  const disposedModels = useRef(new WeakSet<THREE.Group>())
  const bounce = useRef<JokeBearBounce | null>(null)
  const skyMaterial = useRef<THREE.ShaderMaterial | null>(null)
  const lakeRuntime = useRef<ReturnType<typeof createProceduralLake> | null>(null)
  const disposeRoom = useCallback((room: THREE.Group) => {
    if (disposedModels.current.has(room)) return
    disposedModels.current.add(room)
    const backdrop = room.getObjectByName('study-room-window-outdoor-backdrop')
    if (backdrop instanceof THREE.Mesh && backdrop.material === skyMaterial.current)
      skyMaterial.current = null
    disposeFactoryModel(room)
  }, [])
  // Keep the displayed room alive while the replacement is loading.
  useLayoutEffect(() => {
    displayed.current = model
    return () => {
      if (model) disposeRoom(model)
      if (displayed.current === model) displayed.current = null
    }
  }, [disposeRoom, model])

  useEffect(() => {
    if (openSpace) return
    const backdrop = model?.getObjectByName('study-room-window-outdoor-backdrop')
    if (!(backdrop instanceof THREE.Mesh) || !(backdrop.material instanceof THREE.ShaderMaterial))
      return
    const sky = backdrop.material
    skyMaterial.current = sky
    if (windowViewId === 'lake') {
      const plane = backdrop.geometry as THREE.PlaneGeometry
      const lake = createProceduralLake(plane.parameters.width / plane.parameters.height)
      lakeRuntime.current = lake
      backdrop.material = lake.material
    }
    return () => {
      backdrop.material = sky
      lakeRuntime.current?.dispose()
      lakeRuntime.current = null
      if (skyMaterial.current === sky) skyMaterial.current = null
    }
  }, [model, openSpace, windowViewId])

  useFrame((state, delta) => {
    if (lakeRuntime.current) {
      try {
        lakeRuntime.current.update(state.gl, delta, reducedMotion)
      } catch (cause) {
        console.error('Lake rendering failed; restoring sky', cause)
        const backdrop = model?.getObjectByName('study-room-window-outdoor-backdrop')
        if (backdrop instanceof THREE.Mesh && skyMaterial.current)
          backdrop.material = skyMaterial.current
        lakeRuntime.current.dispose()
        lakeRuntime.current = null
      }
    } else if (skyMaterial.current) advanceProceduralSky(skyMaterial.current, delta, reducedMotion)
    const animation = bounce.current
    if (animation && advanceJokeBearBounce(animation, delta, reducedMotion)) bounce.current = null
  })

  useEffect(() => {
    const controller = new AbortController()
    let nextModel: THREE.Group | null = null
    let cancelPublish = () => {}
    let cancelled = false
    let finished = false
    const publish = () => {
      if (cancelled || finished) return
      finished = true
      window.clearTimeout(timer)
      cancelPublish = scheduleLoadingWork(() => {
        if (!cancelled) {
          setModel(nextModel)
          onReadyChange(true)
        }
      })
    }
    let timer = 0
    const initialize = async () => {
      nextModel = await createStudyRoomShellModelAsync(
        { pass: 'optimization-pass', wallpaperThemeId: 'plain' },
        controller.signal,
      )
      if (cancelled) {
        disposeRoom(nextModel)
        return
      }
      if (openSpace) {
        for (const name of [
          'study-room-walls',
          'study-room-ceiling-background-blocker',
          'study-room-ceiling-tray',
          'study-room-baseboards',
          'study-room-north-window',
        ]) {
          const node = nextModel.getObjectByName(name)
          if (node) node.visible = false
        }
      }
      timer = window.setTimeout(() => {
        console.warn('Study room sofa timed out; showing room without sofa')
        publish()
      }, 8000)
      await waitForLoadingWork(controller.signal)
      const { scene } = await new GLTFLoader().loadAsync(
        `${import.meta.env.BASE_URL}assets/reference-sofa.glb`,
      )
      let adoptedSofa = false
      try {
        await waitForLoadingWork(controller.signal)
        if (cancelled || finished) {
          return
        }
        scene.scale.setScalar(2.5)
        const bounds = new THREE.Box3().setFromObject(scene)
        const { sofaWallInset, interior, floorTopY } = STUDY_ROOM_MODEL_SPEC
        const cornerInset = sofaWallInset
        scene.name = 'study-room-northeast-sofa'
        scene.position.set(
          interior.width / 2 - cornerInset - bounds.max.x,
          floorTopY - bounds.min.y,
          -interior.depth / 2 + cornerInset - bounds.min.z,
        )
        scene.updateMatrixWorld(true)
        scene.traverse((object) => {
          object.raycast = () => undefined
          if (object instanceof THREE.Mesh) {
            object.castShadow = true
            object.receiveShadow = true
          }
        })
        nextModel.add(scene)
        const releaseRoom = nextModel.userData.dispose as (() => void) | undefined
        const ownedScenes = [scene]
        nextModel.userData.dispose = () => {
          ownedScenes.forEach(disposeGltfScene)
          releaseRoom?.()
        }
        adoptedSofa = true

        try {
          const cushion = scene.getObjectByName('Seat cushion 1')
          const cushionBounds = cushion ? new THREE.Box3().setFromObject(cushion) : null
          if (!cushionBounds)
            console.warn('Sofa seat node not found; using the model seat anchor for the toy')
          const { scene: bear } = await new GLTFLoader().loadAsync(
            `${import.meta.env.BASE_URL}assets/jokebear.glb`,
          )
          let adoptedBear = false
          try {
            await waitForLoadingWork(controller.signal)
            if (cancelled || finished) return
            bear.rotation.y = Math.PI * 1.5
            bear.scale.setScalar(1)
            const bearBounds = new THREE.Box3().setFromObject(bear)
            bear.scale.multiplyScalar(1.8 / Math.max(bearBounds.max.y - bearBounds.min.y, 0.001))
            bear.updateMatrixWorld(true)
            const scaledBearBounds = new THREE.Box3().setFromObject(bear)
            const cushionCenterX = cushionBounds
              ? (cushionBounds.min.x + cushionBounds.max.x) / 2
              : scene.position.x - 0.755 * 2.5
            const cushionCenterZ = cushionBounds
              ? (cushionBounds.min.z + cushionBounds.max.z) / 2
              : scene.position.z + 0.235 * 2.5
            const cushionTopY = cushionBounds?.max.y ?? scene.position.y + 1.211 * 2.5
            bear.name = 'study-room-sofa-jokebear'
            bear.position.set(
              cushionCenterX - (scaledBearBounds.min.x + scaledBearBounds.max.x) / 2,
              cushionTopY + 0.08 - scaledBearBounds.min.y,
              cushionCenterZ - (scaledBearBounds.min.z + scaledBearBounds.max.z) / 2,
            )
            bear.traverse((object) => {
              if (object instanceof THREE.Mesh) {
                object.castShadow = true
                object.receiveShadow = true
              }
            })
            nextModel.add(bear)
            ownedScenes.push(bear)
            adoptedBear = true
          } finally {
            if (!adoptedBear) disposeGltfScene(bear)
          }
        } catch (error) {
          if (!cancelled && !finished) console.warn('Failed to load study room sofa toy', error)
        }
        publish()
      } finally {
        if (!adoptedSofa) disposeGltfScene(scene)
      }
    }
    void initialize().catch((error: unknown) => {
      if (cancelled || finished) return
      console.error('Failed to load study room sofa', error)
      if (nextModel) publish()
      else onUnavailable?.()
    })
    return () => {
      cancelled = true
      controller.abort()
      cancelPublish()
      window.clearTimeout(timer)
      onReadyChange(false)
      if (nextModel && displayed.current !== nextModel) disposeRoom(nextModel)
    }
  }, [disposeRoom, onReadyChange, onUnavailable, openSpace])
  return model ? (
    <primitive
      object={model}
      dispose={null}
      onClick={(event: { object: THREE.Object3D; stopPropagation: () => void }) => {
        const bear = playJokeBearSoundOnHit(model, event.object, onPlayJokeBearSfx)
        if (!bear) return
        event.stopPropagation()
        if (bounce.current) {
          bounce.current.bear.position.y = bounce.current.y
          bounce.current.bear.scale.copy(bounce.current.scale)
          bounce.current.bear.rotation.y = bounce.current.rotationY
          bounce.current = null
        }
        if (!reducedMotion) bounce.current = createJokeBearBounce(bear)
      }}
      onPointerOver={(event: { object: THREE.Object3D; stopPropagation: () => void }) => {
        if (getJokeBearHit(model, event.object)) {
          event.stopPropagation()
          document.body.style.cursor = 'pointer'
        }
      }}
      onPointerOut={(event: { object: THREE.Object3D; stopPropagation: () => void }) => {
        if (getJokeBearHit(model, event.object)) {
          event.stopPropagation()
          document.body.style.cursor = ''
        }
      }}
    />
  ) : null
}

interface DeskContentsProps {
  allowOrbit: boolean
  advanceNotebookPhase: (from: NotebookPhase) => void
  commitStickerPosition: (instanceId: string, position: StickerPosition) => Promise<boolean>
  commitWallStickerPosition: (instanceId: string, position: WallStickerPosition) => Promise<boolean>
  showRoomBackground: boolean
  windowViewId: WindowViewId
  notebookPhase: NotebookPhase
  onReadyChange?: (ready: boolean) => void
  onPlayJokeBearSfx: () => void
  onUnavailable: () => void
  pastTracesPhase: PastTracesPhase
  placePendingDeskSticker: (position: StickerPosition) => Promise<boolean>
  placePendingWallSticker: (position: WallStickerPosition) => Promise<boolean>
  previewStickerPosition: (instanceId: string, position: StickerPosition) => void
  previewWallStickerPosition: (instanceId: string, position: WallStickerPosition) => void
  reducedMotion: boolean
  requestNotebookOpen: () => void
  requestPastTracesOpen: () => void
  settlePastTracesTransition: () => void
  selectSticker: (instanceId: string | null) => void
  selectedStickerId: string | null
  stickers: PlacedSticker[]
  stickerWorkflow: StickerWorkflow
  wallStickers: PlacedSticker[]
}

function DeskContents({
  allowOrbit,
  advanceNotebookPhase,
  notebookPhase,
  onReadyChange,
  onUnavailable,
  pastTracesPhase,
  reducedMotion,
  requestNotebookOpen,
  requestPastTracesOpen,
  settlePastTracesTransition,
}: DeskContentsProps) {
  const { scene } = useThree()
  const [deskReady, setDeskReady] = useState(false)
  const [notebookReady, setNotebookReady] = useState(false)

  useEffect(() => {
    // The canvas root is reused across scene mounts, so explicitly clear fog
    // left behind by a previous render or a hot-reloaded scene tree.
    Object.assign(scene, { fog: null })
  }, [scene])

  return (
    <>
      <SceneReadySignal onReadyChange={onReadyChange} ready={deskReady && notebookReady} />
      <color attach="background" args={[JOURNAL_BACKGROUND]} />
      <hemisphereLight args={['#fff5e6', '#c49b96', 1.95]} />
      <directionalLight
        castShadow
        color="#fff2df"
        intensity={1.65}
        position={[-6, 9, 4]}
        shadow-mapSize={[1536, 1536]}
        shadow-bias={-0.00016}
        shadow-normalBias={0.025}
        shadow-radius={1}
        shadow-camera-left={-9}
        shadow-camera-right={9}
        shadow-camera-top={9}
        shadow-camera-bottom={-9}
        shadow-camera-near={1}
        shadow-camera-far={24}
      />
      <CameraRig
        allowOrbit={allowOrbit}
        notebookPhase={notebookPhase}
        onAdvance={advanceNotebookPhase}
        reducedMotion={reducedMotion}
      />

      <mesh
        receiveShadow
        position={[0, STUDY_ROOM_MODEL_SPEC.floorTopY, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[100, 100]} />
        <shadowMaterial color="#6b5140" opacity={0.26} depthWrite={false} toneMapped={false} />
      </mesh>
      <DeskBody
        onReadyChange={setDeskReady}
        onUnavailable={onUnavailable}
        onOpenPastTraces={requestPastTracesOpen}
        onSettlePastTraces={settlePastTracesTransition}
        pastTracesPhase={pastTracesPhase}
        reducedMotion={reducedMotion}
      />
      <NotebookObject
        notebookPhase={notebookPhase}
        onAdvance={advanceNotebookPhase}
        onOpen={requestNotebookOpen}
        reducedMotion={reducedMotion}
        onReadyChange={setNotebookReady}
      />
    </>
  )
}

interface DeskSceneProps {
  allowOrbit?: boolean
  contents?: ReactNode
  canvasLabel?: string
  space?: RenderedSpace
  revision?: number
  onReleased?: () => void
  onFailure?: () => void
  fallback: ReactNode
  onReadyChange?: (ready: boolean) => void
  onPlayJokeBearSfx: () => void
  showRoomBackground: boolean
  windowViewId?: WindowViewId
}

export function DeskScene({
  allowOrbit = false,
  contents,
  canvasLabel = 'Dear Moments 三维桌面',
  space = 'journal',
  revision = 0,
  onReleased,
  onFailure,
  fallback,
  onReadyChange,
  onPlayJokeBearSfx,
  showRoomBackground,
  windowViewId = 'sky',
}: DeskSceneProps) {
  const releasedRef = useRef(onReleased)
  useLayoutEffect(() => {
    releasedRef.current = onReleased
  }, [onReleased])
  const failureRef = useRef(onFailure)
  useLayoutEffect(() => {
    failureRef.current = onFailure
  }, [onFailure])
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const onReadyChangeRef = useRef(onReadyChange)
  const rootRef = useRef<ReconcilerRoot<HTMLCanvasElement> | null>(null)
  const configureRef = useRef<(() => Promise<void>) | null>(null)
  const sceneState = useRef<RootState | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  const reportReadyChange = useCallback((ready: boolean) => {
    if (ready) {
      setUnavailable(false)
      try {
        clearSceneReloadAttempt(window.sessionStorage)
      } catch {
        /* Storage may be disabled. */
      }
    }
    onReadyChangeRef.current?.(ready)
  }, [])
  const onUnavailable = useCallback(() => {
    setUnavailable(true)
    failureRef.current?.()
    if (!failureRef.current) onReadyChangeRef.current?.(true)
  }, [])
  const advanceNotebookPhase = useAppStore((state) => state.advanceNotebookPhase)
  const commitStickerPosition = useAppStore((state) => state.commitStickerPosition)
  const commitWallStickerPosition = useAppStore((state) => state.commitWallStickerPosition)
  const notebookPhase = useAppStore((state) => state.notebookPhase)
  const pastTracesPhase = useAppStore((state) => state.pastTracesPhase)
  const placePendingDeskSticker = useAppStore((state) => state.placePendingDeskSticker)
  const placePendingWallSticker = useAppStore((state) => state.placePendingWallSticker)
  const previewStickerPosition = useAppStore((state) => state.previewStickerPosition)
  const previewWallStickerPosition = useAppStore((state) => state.previewWallStickerPosition)
  const requestNotebookOpen = useAppStore((state) => state.requestNotebookOpen)
  const requestPastTracesOpen = useAppStore((state) => state.requestPastTracesOpen)
  const settlePastTracesTransition = useAppStore((state) => state.settlePastTracesTransition)
  const selectSticker = useAppStore((state) => state.selectSticker)
  const selectedStickerId = useAppStore((state) => state.selectedStickerId)
  const stickers = useAppStore((state) => state.stickers)
  const wallStickers = useAppStore((state) => state.wallStickers)
  const stickerWorkflow = useAppStore((state) => state.stickerWorkflow)
  const latestSceneProps = useRef<DeskContentsProps>({
    allowOrbit,
    advanceNotebookPhase,
    commitStickerPosition,
    commitWallStickerPosition,
    showRoomBackground,
    windowViewId,
    notebookPhase,
    onReadyChange: reportReadyChange,
    onPlayJokeBearSfx,
    onUnavailable,
    pastTracesPhase,
    placePendingDeskSticker,
    placePendingWallSticker,
    previewStickerPosition,
    previewWallStickerPosition,
    reducedMotion,
    requestNotebookOpen,
    requestPastTracesOpen,
    settlePastTracesTransition,
    selectSticker,
    selectedStickerId,
    stickers,
    stickerWorkflow,
    wallStickers,
  })

  const customContents = useRef(contents)
  useLayoutEffect(() => {
    customContents.current = contents
  }, [contents])
  const contentSelection = useRef({
    space,
    revision,
    windowViewId,
    reducedMotion,
    onPlayJokeBearSfx,
  })
  useLayoutEffect(() => {
    contentSelection.current = {
      space,
      revision,
      windowViewId,
      reducedMotion,
      onPlayJokeBearSfx,
    }
  }, [space, revision, windowViewId, reducedMotion, onPlayJokeBearSfx])
  const renderContents = useCallback(() => {
    if (customContents.current !== undefined) return customContents.current
    const current = contentSelection.current
    if (current.space === 'toy')
      return (
        <ToySpaceContents
          key={'toy-' + current.revision}
          reducedMotion={current.reducedMotion}
          onReadyChange={reportReadyChange}
          onUnavailable={onUnavailable}
          onPlay={current.onPlayJokeBearSfx}
        />
      )
    if (current.space === 'window')
      return (
        <WindowSpaceContents
          key={'window-' + current.windowViewId + '-' + current.revision}
          view={current.windowViewId}
          reducedMotion={current.reducedMotion}
          onReadyChange={reportReadyChange}
          onUnavailable={onUnavailable}
        />
      )
    return <DeskContents key={'journal-' + current.revision} {...latestSceneProps.current} />
  }, [onUnavailable, reportReadyChange])

  useEffect(() => {
    onReadyChangeRef.current = onReadyChange
  }, [onReadyChange])

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const updatePreference = () => setReducedMotion(media.matches)
    updatePreference()
    media.addEventListener('change', updatePreference)
    return () => media.removeEventListener('change', updatePreference)
  }, [])

  useEffect(() => {
    if (
      notebookPhase !== 'approaching' &&
      notebookPhase !== 'opening' &&
      notebookPhase !== 'closing' &&
      notebookPhase !== 'retreating'
    ) {
      return
    }

    if (reducedMotion) {
      advanceNotebookPhase(notebookPhase)
      return
    }

    const timer = window.setTimeout(
      () => advanceNotebookPhase(notebookPhase),
      getNotebookTransitionDuration(notebookPhase, reducedMotion, window.innerWidth < 700) * 1000,
    )
    return () => window.clearTimeout(timer)
  }, [advanceNotebookPhase, notebookPhase, reducedMotion])

  useEffect(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return

    const root = acquireRoot(canvas)
    let disposed = false
    const controller = new AbortController()
    const updateFrameLoop = () =>
      sceneState.current?.setFrameloop(loadingWorkAllowed() ? 'always' : 'never')
    const unsubscribe = subscribeLoadingWork(updateFrameLoop)

    const configureScene = async () => {
      await waitForLoadingWork(controller.signal)
      controller.signal.throwIfAborted()
      const rect = container.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return

      await root.configure({
        camera: { fov: 36, near: 0.1, far: 100 },
        dpr: [1, 1.5],
        events,
        gl: {
          antialias: true,
          alpha: false,
          powerPreference: 'high-performance',
        },
        shadows: true,
        frameloop: loadingWorkAllowed() ? 'always' : 'never',
        size: {
          width: rect.width,
          height: rect.height,
          top: rect.top,
          left: rect.left,
        },
        onCreated: (state) => {
          sceneState.current = state
          updateFrameLoop()
          state.gl.outputColorSpace = THREE.SRGBColorSpace
          state.gl.shadowMap.type = THREE.PCFShadowMap
          state.gl.toneMapping = THREE.ACESFilmicToneMapping
          state.gl.toneMappingExposure = 1
          state.events.connect?.(container)
          state.setEvents({
            compute: (event, eventState) => {
              const bounds = container.getBoundingClientRect()
              const x = event.clientX - bounds.left
              const y = event.clientY - bounds.top
              eventState.pointer.set((x / bounds.width) * 2 - 1, -(y / bounds.height) * 2 + 1)
              eventState.camera.updateMatrixWorld(true)
              eventState.raycaster.setFromCamera(eventState.pointer, eventState.camera)
            },
          })
        },
      })

      await waitForLoadingWork(controller.signal)
      if (!disposed) {
        rootRef.current = root
        root.render(renderContents())
        setUnavailable(false)
      }
    }

    let configuring: Promise<void> | null = null
    const configure = () => {
      if (!configuring)
        configuring = configureScene()
          .catch((error: unknown) => {
            // StrictMode replay and unmount cancel initialization without failing the active space.
            if (disposed || controller.signal.aborted) return
            console.error('Failed to configure scene', error)
            rootRef.current = null
            onUnavailable()
          })
          .finally(() => {
            configuring = null
          })
      return configuring
    }
    configureRef.current = configure

    const resizeObserver = new ResizeObserver(() => {
      void configure()
    })
    resizeObserver.observe(container)
    void configure()

    return () => {
      disposed = true
      controller.abort()
      unsubscribe()
      sceneState.current = null
      resizeObserver.disconnect()
      onReadyChangeRef.current?.(false)
      rootRef.current = null
      configureRef.current = null
      releaseRoot(canvas, () => releasedRef.current?.())
    }
  }, [onUnavailable, renderContents])

  useEffect(() => {
    latestSceneProps.current = {
      allowOrbit,
      advanceNotebookPhase,
      commitStickerPosition,
      commitWallStickerPosition,
      showRoomBackground,
      windowViewId,
      notebookPhase,
      onReadyChange: reportReadyChange,
      onPlayJokeBearSfx,
      onUnavailable,
      pastTracesPhase,
      placePendingDeskSticker,
      placePendingWallSticker,
      previewStickerPosition,
      previewWallStickerPosition,
      reducedMotion,
      requestNotebookOpen,
      requestPastTracesOpen,
      settlePastTracesTransition,
      selectSticker,
      selectedStickerId,
      stickers,
      stickerWorkflow,
      wallStickers,
    }
    return scheduleLoadingWork(() => {
      if (rootRef.current) rootRef.current.render(renderContents())
      else void configureRef.current?.()
    })
  }, [
    contents,
    space,
    revision,
    renderContents,
    allowOrbit,
    advanceNotebookPhase,
    commitStickerPosition,
    commitWallStickerPosition,
    showRoomBackground,
    windowViewId,
    notebookPhase,
    onReadyChange,
    reportReadyChange,
    onPlayJokeBearSfx,
    onUnavailable,
    pastTracesPhase,
    placePendingDeskSticker,
    placePendingWallSticker,
    previewStickerPosition,
    previewWallStickerPosition,
    reducedMotion,
    requestNotebookOpen,
    requestPastTracesOpen,
    settlePastTracesTransition,
    selectSticker,
    selectedStickerId,
    stickers,
    stickerWorkflow,
    wallStickers,
  ])

  return (
    <div ref={containerRef} className="canvas-root">
      <canvas ref={canvasRef} aria-label={canvasLabel} />
      {unavailable ? fallback : null}
    </div>
  )
}
