import * as THREE from 'three'
import { consumeLoadingWork, waitForLoadingWork } from '../../loading-work'
import { STUDY_ROOM_MODEL_SPEC } from './model-specs'
import { disposeModelGeometry, markMesh, type ModelFactoryOptions } from './model-types'

const ROOM_WIDTH = STUDY_ROOM_MODEL_SPEC.interior.width
const ROOM_DEPTH = STUDY_ROOM_MODEL_SPEC.interior.depth
const disableRaycast = <T extends THREE.Object3D>(object: T): T => {
  object.raycast = () => undefined
  return object
}
const createWallMesh = (
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  name: string,
  options: ModelFactoryOptions,
) =>
  disableRaycast(
    markMesh(new THREE.Mesh(geometry, material), name, {
      ...options,
      castShadow: false,
      receiveShadow: true,
    }),
  )

export function* makeTexture(
  name: string,
  size: number,
  colorSpace: THREE.ColorSpace,
  sample: (x: number, y: number) => [number, number, number],
) {
  const pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const offset = (y * size + x) * 4
      const value = sample(x, y)
      pixels[offset] = value[0]
      pixels[offset + 1] = value[1]
      pixels[offset + 2] = value[2]
      pixels[offset + 3] = 255
    }
    yield
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat)
  texture.name = name
  texture.colorSpace = colorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

export const noise = (x: number, y: number, seed: number) => {
  const value = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453
  return value - Math.floor(value)
}

export function* generateFloorMaterials() {
  const owned = new Set<THREE.Texture>()
  let delivered = false
  function* texture(...args: Parameters<typeof makeTexture>) {
    const next = yield* makeTexture(...args)
    owned.add(next)
    return next
  }
  try {
    const size = STUDY_ROOM_MODEL_SPEC.textureResolution
    const floorAlbedo = yield* texture(
      'study-room-floor-albedo',
      size,
      THREE.SRGBColorSpace,
      (x, y) => {
        const u = x / size
        const v = y / size
        const tone = Math.sin(u * Math.PI * 32 + Math.sin(v * Math.PI * 2) * 0.2) * 1.5
        return [Math.round(189 + tone), Math.round(169 + tone), Math.round(142 + tone)]
      },
    )
    const floorData = yield* texture('study-room-floor-data', size, THREE.NoColorSpace, (x, y) => {
      const u = x / size
      const v = y / size
      const grain = Math.sin(u * Math.PI * 40 + Math.sin(v * Math.PI * 7)) * 9
      const value = Math.round(210 + grain + (noise(u * 18, v * 32, 17) - 0.5) * 12)
      return [value, value, value]
    })

    floorAlbedo.repeat.set(...STUDY_ROOM_MODEL_SPEC.textureRepeat.floor)
    floorData.repeat.set(...STUDY_ROOM_MODEL_SPEC.textureRepeat.floor)

    const floor = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: floorAlbedo,
      roughness: 0.82,
      roughnessMap: floorData,
      bumpMap: floorData,
      bumpScale: 0.001,
      aoMap: floorData,
      aoMapIntensity: 0.08,
      clearcoat: 0.02,
      clearcoatRoughness: 0.7,
    })
    floor.name = 'study-room-floor-wood'
    const floorGap = new THREE.MeshStandardMaterial({
      color: '#ae987b',
      roughness: 0.95,
    })
    floorGap.name = 'study-room-floor-seam-underlay'
    delivered = true
    return { floor, floorGap, textures: [floorAlbedo, floorData] }
  } finally {
    if (!delivered) owned.forEach((texture) => texture.dispose())
  }
}

export function assembleWoodFloorModel(
  materials: { floor: THREE.Material; floorGap: THREE.Material },
  options: ModelFactoryOptions = {},
) {
  const root = new THREE.Group()
  root.name = 'wood-floor-model'
  const floorUnderlay = createWallMesh(
    new THREE.PlaneGeometry(ROOM_WIDTH, ROOM_DEPTH),
    materials.floorGap,
    'study-room-floor-underlay',
    options,
  )
  floorUnderlay.rotation.x = -Math.PI / 2
  floorUnderlay.position.y = STUDY_ROOM_MODEL_SPEC.floorTopY - 0.012
  root.add(floorUnderlay)

  const plankWidth = ROOM_WIDTH / STUDY_ROOM_MODEL_SPEC.plankCount
  const plankGeometry = new THREE.BoxGeometry(1, STUDY_ROOM_MODEL_SPEC.plankThickness, 1).translate(
    0,
    -STUDY_ROOM_MODEL_SPEC.plankThickness / 2,
    0,
  )
  const floor = disableRaycast(
    markMesh(
      new THREE.InstancedMesh(plankGeometry, materials.floor, STUDY_ROOM_MODEL_SPEC.plankCount),
      'study-room-floor',
      { ...options, castShadow: false, receiveShadow: true },
    ) as THREE.InstancedMesh,
  )
  floor.position.y = STUDY_ROOM_MODEL_SPEC.floorTopY
  const plankMatrix = new THREE.Matrix4()
  for (let index = 0; index < STUDY_ROOM_MODEL_SPEC.plankCount; index += 1) {
    plankMatrix.compose(
      new THREE.Vector3(-ROOM_WIDTH / 2 + plankWidth * (index + 0.5), 0, 0),
      new THREE.Quaternion(),
      new THREE.Vector3(plankWidth - STUDY_ROOM_MODEL_SPEC.plankGap, 1, ROOM_DEPTH),
    )
    floor.setMatrixAt(index, plankMatrix)
    const shade = 0.97 + noise(index, 0, 53) * 0.03
    floor.setColorAt(index, new THREE.Color().setRGB(shade, shade, shade))
  }
  floor.instanceMatrix.needsUpdate = true
  if (floor.instanceColor) floor.instanceColor.needsUpdate = true
  root.add(floor)

  return root
}

export async function createWoodFloorModelAsync(floorY: number, signal?: AbortSignal) {
  const materials = await consumeLoadingWork(generateFloorMaterials(), signal)
  const disposeMaterials = () => {
    materials.floor.dispose()
    materials.floorGap.dispose()
    materials.textures.forEach((texture) => texture.dispose())
  }
  try {
    await waitForLoadingWork(signal)
    const root = assembleWoodFloorModel(materials)
    root.position.y = floorY - STUDY_ROOM_MODEL_SPEC.floorTopY
    root.userData.dispose = () => {
      disposeModelGeometry(root)
      ;(root.getObjectByName('study-room-floor') as THREE.InstancedMesh).dispose()
      disposeMaterials()
    }
    return root
  } catch (error) {
    disposeMaterials()
    throw error
  }
}
