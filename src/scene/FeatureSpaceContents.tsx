import { WoodFloor } from './WoodFloor'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { WindowViewId } from '../domain/window-view'
import {
  advanceJokeBearBounce,
  createJokeBearBounce,
  getJokeBearHit,
  playJokeBearSoundOnHit,
  type JokeBearBounce,
} from './jokebear-interaction'
import { advanceProceduralSky, createProceduralSkyMaterial } from './models/procedural-sky'
import { createProceduralLake } from './models/procedural-lake'
import { disposeGltfScene } from './dispose-gltf-scene'
import { SceneReadySignal } from './SceneReadySignal'

export type RenderedSpace = 'journal' | 'toy' | 'window'

function SpaceCamera({ space }: { space: 'toy' | 'window' }) {
  const { camera, size, scene } = useThree()
  useLayoutEffect(() => {
    Object.assign(scene, { fog: null })
    if (camera instanceof THREE.PerspectiveCamera) {
      const narrow = size.width < 700
      Object.assign(camera, {
        fov: space === 'window' ? 50 : narrow ? 55 : 42,
      })
      const aspect = size.width / Math.max(size.height, 1)
      const distance = Math.max(16, 5.3 / (Math.tan((camera.fov * Math.PI) / 360) * aspect))
      if (space === 'window') camera.position.set(0, 0, 10)
      else camera.position.set(0, 2.3 + distance * 0.22, distance)
      camera.lookAt(0, space === 'toy' ? 2.3 : 0, 0)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
    }
  }, [camera, scene, size.width, size.height, space])
  return null
}

export function ToySpaceContents({
  reducedMotion,
  onReadyChange,
  onUnavailable,
  onPlay,
}: {
  reducedMotion: boolean
  onReadyChange?: (ready: boolean) => void
  onUnavailable: () => void
  onPlay: () => void
}) {
  const [model, setModel] = useState<THREE.Group | null>(null)
  const [floorReady, setFloorReady] = useState(false)
  const markFloorReady = useCallback((ready: boolean) => setFloorReady(ready), [])
  const bounce = useRef<JokeBearBounce | null>(null)
  useEffect(() => {
    let cancelled = false
    const owned: THREE.Group[] = []
    const load = async (path: string) => {
      const { scene } = await new GLTFLoader().loadAsync(
        `${import.meta.env.BASE_URL}assets/${path}`,
      )
      if (cancelled) {
        disposeGltfScene(scene)
        throw new Error('cancelled')
      }
      owned.push(scene)
      return scene
    }
    const timer = window.setTimeout(() => {
      cancelled = true
      owned.forEach(disposeGltfScene)
      owned.length = 0
      console.error('Failed to load toy space: models not ready within 12000ms')
      onUnavailable()
    }, 12000)
    void (async () => {
      const group = new THREE.Group()
      const sofa = await load('reference-sofa.glb')
      sofa.name = 'toy-space-sofa'
      sofa.scale.setScalar(2.5)
      const bounds = new THREE.Box3().setFromObject(sofa)
      sofa.position.set(
        -(bounds.min.x + bounds.max.x) / 2,
        -bounds.min.y,
        -(bounds.min.z + bounds.max.z) / 2,
      )
      sofa.updateMatrixWorld(true)
      sofa.traverse((object) => {
        object.raycast = () => undefined
      })
      group.add(sofa)
      const cushion = sofa.getObjectByName('Seat cushion 1')
      const seat = cushion
        ? new THREE.Box3().setFromObject(cushion)
        : new THREE.Box3(new THREE.Vector3(-3, 2.5, -1), new THREE.Vector3(0, 3, 1))
      const bear = await load('jokebear.glb')
      bear.name = 'study-room-sofa-jokebear'
      bear.rotation.y = Math.PI * 1.5
      const bearBounds = new THREE.Box3().setFromObject(bear)
      bear.scale.setScalar(1.8 / Math.max(bearBounds.max.y - bearBounds.min.y, 0.001))
      bear.updateMatrixWorld(true)
      const scaled = new THREE.Box3().setFromObject(bear)
      bear.position.set(
        (seat.min.x + seat.max.x - scaled.min.x - scaled.max.x) / 2,
        seat.max.y + 0.08 - scaled.min.y,
        (seat.min.z + seat.max.z - scaled.min.z - scaled.max.z) / 2,
      )
      group.add(bear)
      group.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.castShadow = true
          object.receiveShadow = true
        }
      })
      window.clearTimeout(timer)
      setModel(group)
    })().catch((error: unknown) => {
      if (!cancelled) {
        window.clearTimeout(timer)
        console.error('Failed to load toy space models', error)
        onUnavailable()
      }
    })
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      owned.forEach(disposeGltfScene)
      document.body.style.cursor = ''
      bounce.current = null
    }
  }, [onUnavailable])
  useFrame((_, delta) => {
    if (bounce.current && advanceJokeBearBounce(bounce.current, delta, reducedMotion))
      bounce.current = null
  })
  return (
    <>
      <SpaceCamera space="toy" />
      <color attach="background" args={['#bcc2b3']} />
      <hemisphereLight args={['#fff3db', '#b0a38c', 1.3]} />
      <directionalLight castShadow intensity={2} position={[-7, 12, 7]} />
      <directionalLight intensity={0.5} position={[7, 5, -5]} />
      <WoodFloor floorY={0} onReadyChange={markFloorReady} onUnavailable={onUnavailable} />
      <SceneReadySignal ready={Boolean(model) && floorReady} onReadyChange={onReadyChange} />
      {model ? (
        <primitive
          object={model}
          dispose={null}
          onClick={(event: { object: THREE.Object3D; stopPropagation: () => void }) => {
            const bear = playJokeBearSoundOnHit(model, event.object, onPlay)
            if (!bear) return
            event.stopPropagation()
            if (bounce.current) advanceJokeBearBounce(bounce.current, 0, true)
            bounce.current = reducedMotion ? null : createJokeBearBounce(bear)
          }}
          onPointerOver={(event: { object: THREE.Object3D }) => {
            if (getJokeBearHit(model, event.object)) document.body.style.cursor = 'pointer'
          }}
          onPointerOut={() => {
            document.body.style.cursor = ''
          }}
        />
      ) : null}
    </>
  )
}

export function WindowSpaceContents({
  view,
  reducedMotion,
  onReadyChange,
  onUnavailable,
}: {
  view: WindowViewId
  reducedMotion: boolean
  onReadyChange?: (ready: boolean) => void
  onUnavailable: () => void
}) {
  const { size } = useThree()
  const [material, setMaterial] = useState<THREE.ShaderMaterial | null>(null)
  const runtime = useRef<ReturnType<typeof createProceduralLake> | null>(null)
  const sky = useRef<THREE.ShaderMaterial | null>(null)
  const failed = useRef(false)
  const reportReady = useCallback(
    (ready: boolean) => {
      if (!ready || !failed.current) onReadyChange?.(ready)
    },
    [onReadyChange],
  )
  const aspect = size.width / Math.max(size.height, 1)
  useEffect(() => {
    failed.current = false
    try {
      if (view === 'lake') {
        const lake = createProceduralLake(aspect)
        runtime.current = lake
        queueMicrotask(() => {
          if (runtime.current === lake) setMaterial(lake.material)
        })
      } else {
        const next = createProceduralSkyMaterial()
        sky.current = next
        queueMicrotask(() => {
          if (sky.current === next) setMaterial(next)
        })
      }
    } catch (error) {
      failed.current = true
      console.error('Failed to create window view', view, error)
      onUnavailable()
    }
    return () => {
      runtime.current?.dispose()
      runtime.current = null
      sky.current?.dispose()
      sky.current = null
    }
  }, [aspect, onUnavailable, view])
  useFrame((state, delta) => {
    if (failed.current) return
    try {
      if (runtime.current) runtime.current.update(state.gl, delta, reducedMotion)
      else if (sky.current) advanceProceduralSky(sky.current, delta, reducedMotion)
    } catch (error) {
      failed.current = true
      console.error('Failed to render window view', view, error)
      onUnavailable()
    }
  })
  return (
    <>
      <SpaceCamera space="window" />
      <color attach="background" args={['#72b9ec']} />
      {material ? (
        <mesh
          scale={[
            10 * Math.tan((25 * Math.PI) / 180) * aspect,
            10 * Math.tan((25 * Math.PI) / 180),
            1,
          ]}
        >
          <planeGeometry args={[2, 2]} />
          <primitive object={material} attach="material" dispose={null} />
        </mesh>
      ) : null}
      <SceneReadySignal ready={Boolean(material)} onReadyChange={reportReady} />
    </>
  )
}
