import {
  assembleWoodFloorModel,
  generateFloorMaterials,
  makeTexture,
  noise,
} from './create-wood-floor-model'
import * as THREE from 'three'
import { consumeLoadingWork, waitForLoadingWork } from '../../loading-work'

import {
  getWallpaperTheme,
  WALLPAPER_FACE_IDS,
  type WallpaperFace,
  type WallpaperThemeId,
} from '../../domain/wallpaper-theme'
import { STUDY_ROOM_MODEL_SPEC } from './model-specs'
import { createProceduralSkyMaterial } from './procedural-sky'
import { roundedRectangleShape } from './geometry'
import {
  disposeModelGeometry,
  isPassEnabled,
  markMesh,
  measureModelResources,
  setSculptRuntime,
  type ModelFactoryOptions,
  type SculptRuntime,
} from './model-types'

export interface StudyRoomShellNodes extends Record<string, THREE.Object3D> {
  root: THREE.Group
  floor: THREE.InstancedMesh
  floorUnderlay: THREE.Mesh
  ceiling: THREE.Mesh
  ceilingTray: THREE.Mesh
  walls: THREE.Group
  westWall: THREE.Mesh
  eastWall: THREE.Mesh
  northWall: THREE.Mesh
  southWall: THREE.Mesh
  northWindow: THREE.Group
  windowWallPatch: THREE.Mesh
  windowBackdrop: THREE.Mesh
  windowGlass: THREE.Group
  baseboards: THREE.Mesh
}

const ROOM_WIDTH = STUDY_ROOM_MODEL_SPEC.interior.width
const ROOM_DEPTH = STUDY_ROOM_MODEL_SPEC.interior.depth
const WEST_X = -ROOM_WIDTH / 2
const EAST_X = ROOM_WIDTH / 2
const NORTH_Z = -ROOM_DEPTH / 2
const SOUTH_Z = ROOM_DEPTH / 2
const ROOM_PERIMETER = ROOM_WIDTH * 2 + ROOM_DEPTH * 2
const WEST_U0 = 0
const WEST_U1 = ROOM_DEPTH / ROOM_PERIMETER
const SOUTH_U0 = WEST_U1
const SOUTH_U1 = (ROOM_DEPTH + ROOM_WIDTH) / ROOM_PERIMETER
const EAST_U0 = SOUTH_U1
const EAST_U1 = (ROOM_DEPTH * 2 + ROOM_WIDTH) / ROOM_PERIMETER
const NORTH_U0 = EAST_U1
const NORTH_U1 = 1

const disableRaycast = <T extends THREE.Object3D>(object: T): T => {
  object.raycast = () => undefined
  return object
}

// Sweep a closed cross-section around nested rectangles; shared corners form exact mitres.
function createRoomTrimGeometry(profile: ReadonlyArray<readonly [number, number]>) {
  const positions: number[] = []
  const uvs: number[] = []
  const corner = (inset: number, y: number, side: number) => {
    const x = ROOM_WIDTH / 2 - inset
    const z = ROOM_DEPTH / 2 - inset
    return [
      [-x, y, -z],
      [x, y, -z],
      [x, y, z],
      [-x, y, z],
    ][side]!
  }
  for (let p = 0; p < profile.length; p += 1) {
    const [inset, y] = profile[p]!
    const [nextInset, nextY] = profile[(p + 1) % profile.length]!
    for (let side = 0; side < 4; side += 1) {
      const nextSide = (side + 1) % 4
      const a = corner(inset, y, side)
      const b = corner(inset, y, nextSide)
      const c = corner(nextInset, nextY, nextSide)
      const d = corner(nextInset, nextY, side)
      positions.push(...a, ...b, ...c, ...a, ...c, ...d)
      const length = Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!)
      const height = Math.hypot(nextInset - inset, nextY - y)
      uvs.push(0, 0, length, 0, length, height, 0, 0, length, height, 0, height)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.computeVertexNormals()
  return geometry
}

const configureWallpaperTexture = (texture: THREE.Texture, name: string) => {
  texture.name = name
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

function* generateRoomMaterials(wallpaperThemeId: WallpaperThemeId = 'plain') {
  const owned = new Set<THREE.Texture>()
  let delivered = false
  function* texture(...args: Parameters<typeof makeTexture>) {
    const next = yield* makeTexture(...args)
    owned.add(next)
    return next
  }
  try {
    const size = STUDY_ROOM_MODEL_SPEC.textureResolution
    const wallpaperTheme = getWallpaperTheme(wallpaperThemeId)
    const plainWallAlbedo = yield* texture(
      'study-room-wall-albedo',
      size,
      THREE.SRGBColorSpace,
      (x, y) => {
        const fineGrain = noise((x / size) * 24, (y / size) * 24, 7) - 0.5
        const broadVariation = noise((x / size) * 3, (y / size) * 3, 19) - 0.5
        const value = fineGrain + broadVariation
        return [Math.round(188 + value), Math.round(194 + value), Math.round(179 + value)]
      },
    )
    const wallAlbedoByFace = Object.fromEntries(
      WALLPAPER_FACE_IDS.map((face) => [face, plainWallAlbedo]),
    ) as unknown as Record<WallpaperFace, THREE.Texture>
    if (wallpaperTheme.panoramaPath) {
      const panorama = new THREE.TextureLoader().load(wallpaperTheme.panoramaPath)
      owned.add(panorama)
      plainWallAlbedo.dispose()
      owned.delete(plainWallAlbedo)
      configureWallpaperTexture(panorama, `study-room-wallpaper-${wallpaperThemeId}-panorama`)
      ;(['west', 'north', 'east', 'south'] as const).forEach((face) => {
        wallAlbedoByFace[face] = panorama
      })
    }
    const wallData = yield* texture('study-room-wall-data', size, THREE.NoColorSpace, (x, y) => {
      const value = Math.round(228 + (noise((x / size) * 28, (y / size) * 28, 11) - 0.5) * 16)
      return [value, value, value]
    })
    const floorMaterials = yield* generateFloorMaterials()
    floorMaterials.textures.forEach((texture) => owned.add(texture))
    const { floor, floorGap, textures: floorTextures } = floorMaterials
    wallData.repeat.set(...STUDY_ROOM_MODEL_SPEC.textureRepeat.wall)

    const createWall = (face: WallpaperFace) =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: wallAlbedoByFace[face],
        roughness: 0.88,
        roughnessMap: wallData,
        bumpMap: wallData,
        bumpScale: 0.001,
        aoMap: wallData,
        aoMapIntensity: 0.06,
        emissive: '#ffffff',
        emissiveIntensity: wallpaperTheme.panoramaPath ? 0.06 : 0.02,
        side: THREE.DoubleSide,
      })
    const wallWest = createWall('west')
    wallWest.name = 'study-room-wall-paint-west'
    const isWallpapered = wallpaperTheme.panoramaPath !== undefined
    const wallNorth = isWallpapered ? createWall('north') : wallWest
    wallNorth.name = 'study-room-wall-paint-north'
    const wallEast = isWallpapered ? createWall('east') : wallWest
    wallEast.name = 'study-room-wall-paint-east'
    const wallSouth = isWallpapered ? createWall('south') : wallWest
    wallSouth.name = 'study-room-wall-paint-south'
    const ceiling = new THREE.MeshBasicMaterial({
      color: '#e3dac6',
      map: null,
      side: THREE.DoubleSide,
    })
    ceiling.name = 'study-room-ceiling-paint'
    const ceilingTray = new THREE.MeshStandardMaterial({
      color: '#e3dac6',
      roughness: 0.82,
      bumpMap: wallData,
      bumpScale: 0.001,
    })
    ceilingTray.name = 'study-room-ceiling-tray-trim'
    const frame = new THREE.MeshStandardMaterial({
      color: '#c1b599',
      roughness: 0.7,
      metalness: 0.25,
    })
    frame.name = 'study-room-window-frame'
    const seal = new THREE.MeshStandardMaterial({
      color: '#a88c60',
      roughness: 0.65,
      metalness: 0.35,
    })
    seal.name = 'study-room-window-seal'
    const baseboard = new THREE.MeshStandardMaterial({
      color: '#e3dac6',
      roughness: 0.8,
      bumpMap: wallData,
      bumpScale: 0.001,
    })
    baseboard.name = 'study-room-baseboard'
    const glass = new THREE.MeshStandardMaterial({
      color: '#dce6db',
      roughness: 0.7,
      transparent: true,
      opacity: 0.035,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    glass.name = 'study-room-window-glass'
    const outdoor = createProceduralSkyMaterial()
    outdoor.name = 'study-room-window-outdoor-backdrop'
    const textures = [...new Set([...Object.values(wallAlbedoByFace), wallData, ...floorTextures])]
    delivered = true
    return {
      wall: wallNorth,
      wallWest,
      wallNorth,
      wallEast,
      wallSouth,
      ceiling,
      ceilingTray,
      floor,
      floorGap,
      frame,
      seal,
      baseboard,
      glass,
      outdoor,
      textures,
    }
  } finally {
    if (!delivered) owned.forEach((texture) => texture.dispose())
  }
}

const createQuad = (
  vertices: Array<[number, number, number]>,
  normal: [number, number, number],
  uv: readonly number[] = [0, 0, 1, 1],
) => {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices.flat(), 3))
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute([...normal, ...normal, ...normal, ...normal], 3),
  )
  const uvValues =
    uv.length === 4 ? [uv[0]!, uv[1]!, uv[2]!, uv[1]!, uv[2]!, uv[3]!, uv[0]!, uv[3]!] : uv
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvValues, 2))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  geometry.computeBoundingSphere()
  return geometry
}

const wallQuad = (
  x: number,
  z0: number,
  z1: number,
  y0: number,
  y1: number,
  inward: 1 | -1,
  uv?: [number, number, number, number],
) =>
  inward === 1
    ? createQuad(
        [
          [x, y0, z0],
          [x, y1, z0],
          [x, y1, z1],
          [x, y0, z1],
        ],
        [1, 0, 0],
        uv ? [uv[0], 0, uv[0], 1, uv[2], 1, uv[2], 0] : undefined,
      )
    : createQuad(
        [
          [x, y0, z1],
          [x, y1, z1],
          [x, y1, z0],
          [x, y0, z0],
        ],
        [-1, 0, 0],
        uv ? [uv[0], 0, uv[0], 1, uv[2], 1, uv[2], 0] : undefined,
      )

const horizontalQuad = (
  z: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  inward: 1 | -1,
  uv?: [number, number, number, number],
) =>
  inward === 1
    ? createQuad(
        [
          [x0, y0, z],
          [x1, y0, z],
          [x1, y1, z],
          [x0, y1, z],
        ],
        [0, 0, 1],
        uv,
      )
    : createQuad(
        [
          [x1, y0, z],
          [x0, y0, z],
          [x0, y1, z],
          [x1, y1, z],
        ],
        [0, 0, -1],
        uv,
      )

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

function assembleStudyRoomShellModel(
  options: ModelFactoryOptions & { wallpaperThemeId?: WallpaperThemeId },
  materials: ReturnType<typeof consumeRoomMaterials>,
) {
  const pass = options.pass ?? 'optimization-pass'
  const wallpaperThemeId = options.wallpaperThemeId ?? 'plain'
  const geometries = new Set<THREE.BufferGeometry>()
  const own = <T extends THREE.BufferGeometry>(geometry: T) => {
    geometries.add(geometry)
    return geometry
  }
  const root = new THREE.Group()
  root.name = 'study-room-shell-model'
  root.userData = {
    modelId: 'simple-study-room-shell',
    pass,
    structure: 'four-wall-enclosed-visual-room-with-north-window',
    wallpaperThemeId,
  }

  const floorModel = assembleWoodFloorModel(materials, options)
  const floor = floorModel.getObjectByName('study-room-floor') as THREE.InstancedMesh
  const floorUnderlay = floorModel.getObjectByName('study-room-floor-underlay') as THREE.Mesh
  root.add(...floorModel.children)

  const ceiling = createWallMesh(
    own(new THREE.PlaneGeometry(ROOM_WIDTH, ROOM_DEPTH)),
    materials.ceiling,
    'study-room-ceiling-background-blocker',
    options,
  )
  ceiling.rotation.x = Math.PI / 2
  ceiling.position.y = STUDY_ROOM_MODEL_SPEC.wallTopY - STUDY_ROOM_MODEL_SPEC.ceilingInset
  root.add(ceiling)

  const tray = STUDY_ROOM_MODEL_SPEC.ceilingTray
  const ceilingTray = createWallMesh(
    own(
      createRoomTrimGeometry([
        [0, 0],
        [0, -tray.drop],
        [tray.soffitWidth - tray.bevelWidth, -tray.drop],
        [tray.soffitWidth, 0],
      ]),
    ),
    materials.ceilingTray,
    'study-room-ceiling-tray',
    options,
  )
  ceilingTray.position.y = ceiling.position.y
  root.add(ceilingTray)

  const walls = new THREE.Group()
  walls.name = 'study-room-walls'
  disableRaycast(walls)
  const window = STUDY_ROOM_MODEL_SPEC.window
  const wx0 = window.centerX - window.width / 2
  const wx1 = window.centerX + window.width / 2
  const continuousWallpaper = getWallpaperTheme(wallpaperThemeId).panoramaPath !== undefined
  const northWallU = (x: number) => NORTH_U1 - ((x - WEST_X) / ROOM_WIDTH) * (NORTH_U1 - NORTH_U0)
  const northWallV = (y: number) =>
    (y - STUDY_ROOM_MODEL_SPEC.floorTopY) /
    (STUDY_ROOM_MODEL_SPEC.wallTopY - STUDY_ROOM_MODEL_SPEC.floorTopY)
  const west = createWallMesh(
    own(
      wallQuad(
        WEST_X,
        NORTH_Z,
        SOUTH_Z,
        STUDY_ROOM_MODEL_SPEC.floorTopY,
        STUDY_ROOM_MODEL_SPEC.wallTopY,
        1,
        continuousWallpaper ? [WEST_U0, 0, WEST_U1, 1] : undefined,
      ),
    ),
    materials.wallWest,
    'study-room-west-wall',
    options,
  )
  const east = createWallMesh(
    own(
      wallQuad(
        EAST_X,
        SOUTH_Z,
        NORTH_Z,
        STUDY_ROOM_MODEL_SPEC.floorTopY,
        STUDY_ROOM_MODEL_SPEC.wallTopY,
        -1,
        continuousWallpaper ? [EAST_U1, 0, EAST_U0, 1] : undefined,
      ),
    ),
    materials.wallEast,
    'study-room-east-wall',
    options,
  )
  const south = createWallMesh(
    own(
      horizontalQuad(
        SOUTH_Z,
        WEST_X,
        EAST_X,
        STUDY_ROOM_MODEL_SPEC.floorTopY,
        STUDY_ROOM_MODEL_SPEC.wallTopY,
        -1,
        continuousWallpaper ? [SOUTH_U1, 0, SOUTH_U0, 1] : undefined,
      ),
    ),
    materials.wallSouth,
    'study-room-south-wall',
    options,
  )
  const northWindowParts = [
    horizontalQuad(
      NORTH_Z,
      WEST_X,
      wx0,
      STUDY_ROOM_MODEL_SPEC.floorTopY,
      STUDY_ROOM_MODEL_SPEC.wallTopY,
      1,
      continuousWallpaper ? [northWallU(WEST_X), 0, northWallU(wx0), 1] : undefined,
    ),
    horizontalQuad(
      NORTH_Z,
      wx1,
      EAST_X,
      STUDY_ROOM_MODEL_SPEC.floorTopY,
      STUDY_ROOM_MODEL_SPEC.wallTopY,
      1,
      continuousWallpaper ? [northWallU(wx1), 0, northWallU(EAST_X), 1] : undefined,
    ),
    horizontalQuad(NORTH_Z, wx0, wx1, STUDY_ROOM_MODEL_SPEC.floorTopY, window.bottomY, 1, [
      northWallU(wx0),
      0,
      northWallU(wx1),
      northWallV(window.bottomY),
    ]),
    horizontalQuad(NORTH_Z, wx0, wx1, window.topY, STUDY_ROOM_MODEL_SPEC.wallTopY, 1, [
      northWallU(wx0),
      northWallV(window.topY),
      northWallU(wx1),
      1,
    ]),
  ]
  const northWindowWall = new THREE.Group()
  northWindowWall.name = 'study-room-north-wall'
  disableRaycast(northWindowWall)
  northWindowParts.forEach((geometry, index) =>
    northWindowWall.add(
      createWallMesh(
        own(geometry),
        materials.wallNorth,
        `study-room-north-wall-panel-${index + 1}`,
        options,
      ),
    ),
  )
  walls.add(west, northWindowWall, east, south)
  root.add(walls)

  const northWindow = new THREE.Group()
  northWindow.name = 'study-room-north-window'
  northWindow.position.set(0, 0, NORTH_Z)
  northWindow.rotation.y = -Math.PI / 2
  disableRaycast(northWindow)
  const frameDepth = window.frameDepth
  const frameWidth = window.frameWidth
  const windowHeight = window.topY - window.bottomY
  const windowCenterY = (window.bottomY + window.topY) / 2
  const frameOpeningWidth = window.width - window.frameMargin * 2
  const frameOpeningHeight = windowHeight - window.frameMargin * 2
  const cornerRadius = 0.85
  const wallOpening = roundedRectangleShape(window.width, windowHeight, 0)
  wallOpening.holes.push(
    new THREE.Path(
      roundedRectangleShape(
        frameOpeningWidth - 0.04,
        frameOpeningHeight - 0.04,
        cornerRadius + frameWidth - 0.02,
      ).getPoints(12),
    ),
  )
  const openingGeometry = own(new THREE.ShapeGeometry(wallOpening, 12).rotateY(Math.PI / 2))
  const openingPositions = openingGeometry.getAttribute('position')
  const openingUvs = openingGeometry.getAttribute('uv')
  for (let index = 0; index < openingPositions.count; index += 1) {
    openingUvs.setXY(
      index,
      northWallU(-openingPositions.getZ(index)),
      northWallV(openingPositions.getY(index) + windowCenterY),
    )
  }
  const windowWallPatch = createWallMesh(
    openingGeometry,
    materials.wallNorth,
    'study-room-window-wall-patch',
    options,
  )
  windowWallPatch.position.y = windowCenterY
  northWindow.add(windowWallPatch)
  const innerWidth = frameOpeningWidth - frameWidth * 2
  const innerHeight = frameOpeningHeight - frameWidth * 2
  const frameX = -frameDepth / 2 + 0.01
  const beadX = frameX + frameDepth / 2 - 0.045
  const addRing = (
    name: string,
    width: number,
    height: number,
    radius: number,
    openingWidth: number,
    openingHeight: number,
    openingRadius: number,
    depth: number,
    x: number,
    material: THREE.Material,
  ) => {
    const shape = roundedRectangleShape(width, height, radius)
    shape.holes.push(
      new THREE.Path(
        roundedRectangleShape(openingWidth, openingHeight, openingRadius).getPoints(12),
      ),
    )
    const geometry = own(
      new THREE.ExtrudeGeometry(shape, {
        depth,
        steps: 1,
        curveSegments: 12,
        bevelEnabled: true,
        bevelSize: 0.012,
        bevelThickness: 0.012,
        bevelSegments: 2,
      })
        .translate(0, 0, -depth / 2)
        .rotateY(Math.PI / 2),
    )
    const mesh = disableRaycast(markMesh(new THREE.Mesh(geometry, material), name, options))
    mesh.position.set(x, windowCenterY, 0)
    northWindow.add(mesh)
  }
  addRing(
    'study-room-window-frame',
    frameOpeningWidth,
    frameOpeningHeight,
    cornerRadius + frameWidth,
    innerWidth,
    innerHeight,
    cornerRadius,
    frameDepth,
    frameX,
    materials.frame,
  )
  addRing(
    'study-room-window-seal',
    innerWidth + 0.04,
    innerHeight + 0.04,
    cornerRadius + 0.02,
    innerWidth - 0.1,
    innerHeight - 0.1,
    cornerRadius - 0.05,
    0.065,
    beadX,
    materials.seal,
  )
  const windowBackdrop = disableRaycast(
    markMesh(
      new THREE.Mesh(own(new THREE.PlaneGeometry(window.width, windowHeight)), materials.outdoor),
      'study-room-window-outdoor-backdrop',
      { ...options, castShadow: false, receiveShadow: false },
    ),
  )
  windowBackdrop.rotation.y = Math.PI / 2
  windowBackdrop.position.set(-window.backdropDistance, windowCenterY, 0)
  northWindow.add(windowBackdrop)
  const paneGeometry = own(new THREE.PlaneGeometry(innerWidth, innerHeight))
  const glassGroup = new THREE.Group()
  glassGroup.name = 'study-room-window-glass'
  disableRaycast(glassGroup)
  const pane = disableRaycast(
    markMesh(new THREE.Mesh(paneGeometry, materials.glass), 'study-room-window-pane-1', {
      ...options,
      castShadow: false,
      receiveShadow: false,
    }),
  )
  pane.rotation.y = Math.PI / 2
  pane.position.set(beadX - 0.045, windowCenterY, 0)
  glassGroup.add(pane)
  northWindow.add(glassGroup)
  root.add(northWindow)

  const base = STUDY_ROOM_MODEL_SPEC.baseboard
  const baseboards = createWallMesh(
    own(
      createRoomTrimGeometry([
        [0, 0],
        [base.depth, 0],
        [base.depth, base.height - base.bevelHeight],
        [base.depth - base.bevelHeight, base.height],
        [0, base.height],
      ]),
    ),
    materials.baseboard,
    'study-room-baseboards',
    options,
  )
  baseboards.position.y = STUDY_ROOM_MODEL_SPEC.floorTopY
  root.add(baseboards)

  const nodes = {
    root,
    floor,
    floorUnderlay,
    ceiling,
    ceilingTray,
    walls,
    westWall: west,
    eastWall: east,
    northWall: northWindowWall.children[0] as THREE.Mesh,
    southWall: south,
    northWindow,
    windowWallPatch,
    windowBackdrop,
    windowGlass: glassGroup,
    baseboards,
  } satisfies StudyRoomShellNodes
  setSculptRuntime(root, {
    colliders: {
      floor: {
        id: 'study-room-floor',
        type: 'box',
        center: [0, STUDY_ROOM_MODEL_SPEC.floorTopY, 0],
        size: [ROOM_WIDTH, 0.02, ROOM_DEPTH],
      },
    },
    destructionGroups: {
      walls: [...walls.children],
      window: [northWindow],
      glass: [...glassGroup.children],
    },
    nodes,
    sockets: { floor, northWindow },
  } satisfies SculptRuntime<StudyRoomShellNodes>)
  root.userData.resourceMetrics = measureModelResources(root)
  root.userData.resourceBudget = {
    targetTriangles: 250000,
    maxDrawCalls: 160,
    textures: materials.textures.length,
  }
  root.userData.dispose = () => {
    disposeModelGeometry(root)
    geometries.clear()
    new Set(Object.values(materials)).forEach((value) => {
      if (value instanceof THREE.Material) value.dispose()
    })
    materials.textures.forEach((texture) => texture.dispose())
  }
  root.userData.passLayers = {
    blockout: true,
    structural: isPassEnabled(pass, 'structural-pass'),
    form: isPassEnabled(pass, 'form-refinement'),
    material: isPassEnabled(pass, 'material-pass'),
    interaction: isPassEnabled(pass, 'interaction-pass'),
    optimization: isPassEnabled(pass, 'optimization-pass'),
  }
  return root
}

function consumeRoomMaterials(theme?: WallpaperThemeId) {
  const build = generateRoomMaterials(theme)
  let result = build.next()
  while (!result.done) result = build.next()
  return result.value
}

export function createStudyRoomShellModel(
  options: ModelFactoryOptions & { wallpaperThemeId?: WallpaperThemeId } = {},
) {
  return assembleStudyRoomShellModel(options, consumeRoomMaterials(options.wallpaperThemeId))
}

export async function createStudyRoomShellModelAsync(
  options: ModelFactoryOptions & { wallpaperThemeId?: WallpaperThemeId } = {},
  signal?: AbortSignal,
) {
  const build = generateRoomMaterials(options.wallpaperThemeId)
  let materials: ReturnType<typeof consumeRoomMaterials> | undefined
  let delivered = false
  try {
    materials = await consumeLoadingWork(build, signal)
    await waitForLoadingWork(signal)
    const model = assembleStudyRoomShellModel(options, materials)
    delivered = true
    return model
  } finally {
    if (materials && !delivered) {
      new Set(Object.values(materials)).forEach((value) => {
        if (value instanceof THREE.Material) value.dispose()
      })
      materials.textures.forEach((texture) => texture.dispose())
    }
  }
}
