import * as THREE from 'three'
import { createContinuousCaseGeometry, createRoundedPlateGeometry } from './geometry'
import { disposeGltfScene } from '../dispose-gltf-scene'

export const JOURNAL_BACKGROUND = '#fae8ca'
const DRAWER_TRAVEL = 1.35
const MAT_TOP = 0.045

export const JOURNAL_NOTEBOOK = {
  width: 1.37,
  depth: 2.98,
  height: 0.252,
  position: [-0.535, MAT_TOP, 0.7] as const,
  rotationY: 0.005,
} as const

const inkMaterial = (color: string) => new THREE.LineBasicMaterial({ color, toneMapped: false })
const surface = (color: string) => new THREE.MeshLambertMaterial({ color, toneMapped: false })

function mesh<Material extends THREE.Material | THREE.Material[]>(
  name: string,
  geometry: THREE.BufferGeometry,
  material: Material,
) {
  const object = new THREE.Mesh(geometry, material)
  object.name = name
  object.castShadow = true
  object.receiveShadow = true
  return object
}

function disposeModel(root: THREE.Group) {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh || node instanceof THREE.Line)) return
    geometries.add(node.geometry)
    const assigned = Array.isArray(node.material) ? node.material : [node.material]
    assigned.forEach((material: THREE.Material) => materials.add(material))
  })
  geometries.forEach((geometry) => geometry.dispose())
  materials.forEach((material) => material.dispose())
}

export function createJournalDesk(root: THREE.Group) {
  const drawer = root.getObjectByName('journal-center-drawer')
  const face = drawer?.getObjectByName('drawer-face')
  root.updateMatrixWorld(true)
  const bounds = face && new THREE.Box3().setFromObject(face, true)
  if (!drawer || !bounds || bounds.isEmpty()) {
    disposeGltfScene(root)
    throw new Error('Journal desk GLB is missing a drawer face')
  }

  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    object.castShadow = true
    object.receiveShadow = true
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      material.toneMapped = false
    }
  })

  const closedZ = drawer.position.z
  return {
    root,
    drawerHitPosition: bounds.getCenter(new THREE.Vector3()),
    drawerHitSize: bounds.getSize(new THREE.Vector3()),
    setDrawerProgress(progress: number) {
      drawer.position.z = closedZ + DRAWER_TRAVEL * progress
    },
    dispose: () => disposeGltfScene(root),
  }
}

export function createJournalNotebook() {
  const root = new THREE.Group()
  root.name = 'tn-journal'
  const { width, depth, height } = JOURNAL_NOTEBOOK
  const thickness = 0.04
  const spineX = -width / 2
  const hingeY = height - thickness / 2
  const coverGeometry = createContinuousCaseGeometry({
    coverWidth: width,
    coverDepth: depth,
    coverThickness: thickness,
    coverPlanRadius: 0.16,
    frontFoldWidth: 0.075,
    innerSpineInset: 0.043,
    spineWidth: 0.19,
    totalHeight: height,
  })
  const points = coverGeometry.getAttribute('position') as THREE.BufferAttribute
  points.setUsage(THREE.DynamicDrawUsage)
  const rest = points.array.slice()
  const moving = coverGeometry.userData.frontVertexIndices as number[]
  const weights = coverGeometry.userData.frontVertexWeights as number[]
  const leather = surface('#d47d56')
  const light = new THREE.Color('#ffffff')
  const fold = new THREE.Color('#c7837b')
  const colors = []
  for (let i = 0; i < points.count; i++) {
    const color = points.getX(i) <= spineX + 0.002 ? fold : light
    colors.push(color.r, color.g, color.b)
  }
  coverGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  leather.vertexColors = true
  const cover = mesh('continuous-leather-cover', coverGeometry, leather)
  cover.frustumCulled = false
  root.add(cover)

  const coverEdges = new Map<number, { spine: number; outer: number }>()
  for (let i = 0; i < points.count; i++) {
    if (Math.abs(points.getY(i) - height) > 0.000001) continue
    const z = points.getZ(i)
    const edge = coverEdges.get(z)
    if (!edge) coverEdges.set(z, { spine: i, outer: i })
    else if (points.getX(i) > points.getX(edge.outer)) edge.outer = i
  }
  const edgeRings = [...coverEdges.values()]
  const edgeVertices = [
    edgeRings[0]!.spine,
    ...edgeRings.map(({ outer }) => outer),
    edgeRings.at(-1)!.spine,
  ]
  const edgePoints = new THREE.BufferAttribute(new Float32Array(edgeVertices.length * 3), 3)
  edgePoints.setUsage(THREE.DynamicDrawUsage)
  const edgeGeometry = new THREE.BufferGeometry().setAttribute('position', edgePoints)
  const coverInk = new THREE.Line(edgeGeometry, inkMaterial('#6c3d35'))
  coverInk.frustumCulled = false
  root.add(coverInk)

  const paper = surface('#ffebbe')
  const kraft = surface('#c99661')
  const makeInsert = (name: string, parent: THREE.Object3D) => {
    const insert = new THREE.Group()
    insert.name = name
    insert.position.x = 0.055
    const leaves = mesh(
      'cream-pages',
      createRoundedPlateGeometry(width - 0.16, depth - 0.14, 0.061, 0.075, 0),
      paper,
    )
    const wrapper = mesh(
      'kraft-insert-cover',
      createRoundedPlateGeometry(width - 0.13, depth - 0.12, 0.012, 0.08, 0),
      kraft,
    )
    wrapper.position.y = -0.0365
    insert.add(leaves, wrapper)
    parent.add(insert)
    return insert
  }
  makeInsert('lower-paper-insert', root).position.y = 0.081
  const insertHinge = new THREE.Group()
  const upper = makeInsert('upper-paper-insert', insertHinge)
  upper.position.x -= spineX
  root.add(insertHinge)

  const setOpenProgress = (progress: number, animateFlex = true) => {
    const coverProgress = THREE.MathUtils.smoothstep(progress, 0, 0.92)
    const insertProgress = THREE.MathUtils.smoothstep(progress, 0.16, 1)
    const angle = Math.PI * coverProgress
    const turnY = THREE.MathUtils.lerp(hingeY, thickness / 2, coverProgress)
    const sine = Math.sin(angle)
    const cosine = Math.cos(angle)
    const flex = animateFlex ? Math.sin(angle) * 0.11 : 0
    for (let i = 0; i < moving.length; i++) {
      const n = moving[i]!
      const x = rest[n * 3]!
      const y = rest[n * 3 + 1]!
      const reach = (x - spineX) / width
      const localY = y - hingeY + flex * reach * reach
      const weight = weights[i]!
      points.setXY(
        n,
        THREE.MathUtils.lerp(x, spineX + (x - spineX) * cosine - localY * sine, weight),
        THREE.MathUtils.lerp(y, turnY + (x - spineX) * sine + localY * cosine, weight),
      )
    }
    points.needsUpdate = true
    coverGeometry.computeVertexNormals()
    edgeVertices.forEach((index, i) =>
      edgePoints.setXYZ(
        i,
        points.getX(index) - sine * 0.0015,
        points.getY(index) + cosine * 0.0015,
        points.getZ(index),
      ),
    )
    edgePoints.needsUpdate = true

    insertHinge.position.set(spineX, THREE.MathUtils.lerp(0.157, 0.085, insertProgress), 0)
    insertHinge.rotation.z = Math.PI * insertProgress
  }
  setOpenProgress(0)

  return { root, setOpenProgress, dispose: () => disposeModel(root) }
}
