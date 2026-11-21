import * as THREE from 'three'

// Adapted from CatsJuice/sticker-forge commit 068caa49eef69745564a5debbc01bab3fcd31042 (MIT).
// Dear Moments keeps the upstream peel model but renders it inside the existing R3F canvas.
const MIN_CURL_ANGLE = 2.55
const MAX_FRONT_TO_POINTER_RATIO = 1.28
export const STICKER_PEEL_DIRECTION_LIMIT = -0.22
export const STICKER_PEEL_DEAD_ZONE = 0.004
export const STICKER_SNAP_THRESHOLD = 0.74
export const STICKER_EXIT_DURATION = 0.46
export const STICKER_ENTRANCE_DURATION = 0.72
export const STICKER_ENTRANCE_SWEEP_DELAY = 0.08
export const STICKER_ENTRANCE_SWEEP_DURATION = 0.46

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value))

export interface StickerAlphaMask {
  width: number
  height: number
  alpha: Uint8ClampedArray
  exterior: Uint8Array
  support: Float32Array
}

export interface StickerPeelHit {
  local: THREE.Vector2
  inward: THREE.Vector2
}
export interface StickerPeelModel {
  depth: number
  radius: number
  projection: number
}
export interface StickerPeelSpring {
  depth: number
  velocity: number
  target: number
  active: boolean
}
export type StickerPeelPhase = 'idle' | 'exiting' | 'entering'
export interface StickerPeelAnimation {
  phase: StickerPeelPhase
  elapsed: number
  offset: { x: number; y: number }
  rotation: number
  direction: { x: number; y: number }
  spin: number
  entranceScale: number
  entranceSweep: number
}
export type StickerPeelUniforms = {
  uMap: THREE.IUniform<THREE.Texture>
  uPeel: THREE.IUniform<number>
  uPeelDepth: THREE.IUniform<number>
  uRadius: THREE.IUniform<number>
  uMaxAngle: THREE.IUniform<number>
  uOrigin: THREE.IUniform<THREE.Vector2>
  uPeelDir: THREE.IUniform<THREE.Vector2>
  uMeshSize: THREE.IUniform<THREE.Vector2>
  uDetachedTension: THREE.IUniform<number>
  uEntranceScaleProgress: THREE.IUniform<number>
  uEntranceSweep: THREE.IUniform<number>
  uEntranceAxis: THREE.IUniform<THREE.Vector2>
  uBackColor: THREE.IUniform<THREE.Color>
  uGloss: THREE.IUniform<number>
  uRoughness: THREE.IUniform<number>
  uLightDirection: THREE.IUniform<THREE.Vector3>
  uSurfaceShadowEnabled: THREE.IUniform<number>
}

export const idleStickerPeelAnimation = (): StickerPeelAnimation => ({
  phase: 'idle',
  elapsed: 0,
  offset: { x: 0, y: 0 },
  rotation: 0,
  direction: { x: 1, y: 0 },
  spin: 0,
  entranceScale: -1,
  entranceSweep: -1,
})

export function beginStickerPeelExit(
  direction: { x: number; y: number },
  offset: { x: number; y: number } = { x: 0, y: 0 },
): StickerPeelAnimation {
  const length = Math.hypot(direction.x, direction.y) || 1
  const normalized = { x: direction.x / length, y: direction.y / length }
  return {
    phase: 'exiting',
    elapsed: 0,
    offset: { ...offset },
    rotation: 0,
    direction: normalized,
    spin: normalized.x >= 0 ? -0.42 : 0.42,
    entranceScale: -1,
    entranceSweep: -1,
  }
}

export function stepStickerPeelAnimation(
  animation: StickerPeelAnimation,
  delta: number,
  viewExtent: number,
  reducedMotion: boolean,
): StickerPeelAnimation {
  if (animation.phase === 'idle' || reducedMotion) return idleStickerPeelAnimation()
  const step = Math.min(Math.max(delta, 0), 1 / 20)
  if (animation.phase === 'exiting') {
    const elapsed = animation.elapsed + step
    if (elapsed >= STICKER_EXIT_DURATION) {
      return {
        ...animation,
        phase: 'entering',
        elapsed: 0,
        offset: { x: 0, y: 0 },
        rotation: 0,
        entranceScale: 0,
        entranceSweep: -1,
      }
    }
    const speed = Math.max(viewExtent, 0.001) * (1.45 + elapsed * 3.2)
    return {
      ...animation,
      elapsed,
      offset: {
        x: animation.offset.x + animation.direction.x * speed * step,
        y: animation.offset.y + animation.direction.y * speed * step,
      },
      rotation: animation.rotation + animation.spin * step,
    }
  }
  const elapsed = animation.elapsed + step
  const entranceScale = clamp(elapsed / STICKER_ENTRANCE_DURATION, 0, 1)
  const entranceSweep =
    elapsed < STICKER_ENTRANCE_SWEEP_DELAY
      ? -1
      : clamp((elapsed - STICKER_ENTRANCE_SWEEP_DELAY) / STICKER_ENTRANCE_SWEEP_DURATION, 0, 1)
  if (entranceScale >= 1 && entranceSweep >= 1) return idleStickerPeelAnimation()
  return { ...animation, elapsed, entranceScale, entranceSweep }
}

export function createStickerAlphaMask(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
): StickerAlphaMask {
  const alpha = new Uint8ClampedArray(width * height)
  for (let source = 3, target = 0; target < alpha.length; source += 4, target += 1)
    alpha[target] = rgba[source] ?? 0
  const exterior = new Uint8Array(width * height)
  const queue = new Int32Array(width * height)
  let queueStart = 0
  let queueEnd = 0
  const enqueue = (x: number, y: number) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return
    const index = y * width + x
    if (exterior[index] || alpha[index]! >= 25.5) return
    exterior[index] = 1
    queue[queueEnd++] = index
  }
  for (let x = 0; x < width; x += 1) {
    enqueue(x, 0)
    enqueue(x, height - 1)
  }
  for (let y = 1; y < height - 1; y += 1) {
    enqueue(0, y)
    enqueue(width - 1, y)
  }
  while (queueStart < queueEnd) {
    const index = queue[queueStart++]!
    const x = index % width
    const y = Math.floor(index / width)
    enqueue(x - 1, y)
    enqueue(x + 1, y)
    enqueue(x, y - 1)
    enqueue(x, y + 1)
  }
  const support: number[] = []
  for (let y = 0; y < height; y += 1) {
    let left = -1
    let right = -1
    for (let x = 0; x < width; x += 1) {
      if (alpha[y * width + x]! < 25.5) continue
      if (left < 0) left = x
      right = x
    }
    if (left < 0) continue
    const normalizedY = y / Math.max(height - 1, 1)
    support.push(left / Math.max(width - 1, 1), normalizedY)
    if (right !== left) support.push(right / Math.max(width - 1, 1), normalizedY)
  }
  return { width, height, alpha, exterior, support: new Float32Array(support) }
}

const sampleAlpha = (mask: StickerAlphaMask, x: number, y: number) => {
  const pixelX = clamp(Math.round(x), 0, mask.width - 1)
  const pixelY = clamp(Math.round(y), 0, mask.height - 1)
  return mask.alpha[pixelY * mask.width + pixelX]! / 255
}
const sampleExterior = (mask: StickerAlphaMask, x: number, y: number) => {
  const pixelX = Math.round(x)
  const pixelY = Math.round(y)
  if (pixelX < 0 || pixelX >= mask.width || pixelY < 0 || pixelY >= mask.height) return true
  return mask.exterior[pixelY * mask.width + pixelX] === 1
}

export function hitsOpaqueStickerPixel(
  point: { x: number; y: number },
  size: { width: number; height: number },
  mask: StickerAlphaMask | null,
) {
  if (!mask) return true
  const x = clamp(Math.floor((point.x / size.width + 0.5) * mask.width), 0, mask.width - 1)
  const y = clamp(Math.floor((0.5 - point.y / size.height) * mask.height), 0, mask.height - 1)
  return mask.alpha[y * mask.width + x]! >= 16
}

export function hitStickerPeelEdge(
  point: { x: number; y: number },
  size: { width: number; height: number },
  mask: StickerAlphaMask | null,
  cssPixelsPerWorld: number,
): StickerPeelHit | null {
  if (!mask) return null
  const u = point.x / size.width + 0.5
  const v = point.y / size.height + 0.5
  if (u < -0.04 || u > 1.04 || v < -0.04 || v > 1.04) return null
  const pixelX = u * (mask.width - 1)
  const pixelY = (1 - v) * (mask.height - 1)
  const pixelsPerCss = mask.width / Math.max(size.width * cssPixelsPerWorld, 1)
  const radius = clamp(22 * pixelsPerCss, 3, Math.min(mask.width, mask.height) * 0.13)
  const searchRadius = Math.ceil(radius)
  let nearestX = -1
  let nearestY = -1
  let nearestDistanceSq = radius * radius + 1
  for (
    let y = Math.max(0, Math.floor(pixelY - searchRadius));
    y <= Math.min(mask.height - 1, Math.ceil(pixelY + searchRadius));
    y += 1
  ) {
    for (
      let x = Math.max(0, Math.floor(pixelX - searchRadius));
      x <= Math.min(mask.width - 1, Math.ceil(pixelX + searchRadius));
      x += 1
    ) {
      const distanceSq = (x - pixelX) ** 2 + (y - pixelY) ** 2
      if (
        distanceSq >= nearestDistanceSq ||
        distanceSq > radius * radius ||
        sampleAlpha(mask, x, y) < 0.1
      )
        continue
      if (
        !sampleExterior(mask, x - 1, y) &&
        !sampleExterior(mask, x + 1, y) &&
        !sampleExterior(mask, x, y - 1) &&
        !sampleExterior(mask, x, y + 1)
      )
        continue
      nearestX = x
      nearestY = y
      nearestDistanceSq = distanceSq
    }
  }
  if (nearestX < 0 || nearestY < 0) return null
  const local = new THREE.Vector2(
    (nearestX / Math.max(mask.width - 1, 1) - 0.5) * size.width,
    (0.5 - nearestY / Math.max(mask.height - 1, 1)) * size.height,
  )
  const delta = clamp(radius * 0.14, 1.5, 4.5)
  const inward = new THREE.Vector2(
    sampleAlpha(mask, nearestX + delta, nearestY) - sampleAlpha(mask, nearestX - delta, nearestY),
    -(
      sampleAlpha(mask, nearestX, nearestY + delta) - sampleAlpha(mask, nearestX, nearestY - delta)
    ),
  )
  if (inward.lengthSq() < 0.008) inward.set(-local.x, -local.y)
  if (inward.lengthSq() < 0.0001) inward.set(1, 0)
  return { local, inward: inward.normalize() }
}

export function stickerPeelExtent(
  origin: THREE.Vector2,
  direction: THREE.Vector2,
  size: { width: number; height: number },
  mask: StickerAlphaMask | null,
) {
  if (!mask) return Math.max(size.height * 0.35, size.width)
  let maximum = size.height * 0.35
  for (let index = 0; index < mask.support.length; index += 2) {
    const x = (mask.support[index]! - 0.5) * size.width
    const y = (0.5 - mask.support[index + 1]!) * size.height
    maximum = Math.max(maximum, (x - origin.x) * direction.x + (y - origin.y) * direction.y)
  }
  return Math.max(size.height * 0.35, maximum + size.height * 0.025)
}

export const stickerPeelBaseRadius = (size: { width: number; height: number }) =>
  Math.min(size.width, size.height) * 0.12 * THREE.MathUtils.lerp(0.82, 1.16, 0.72)
function projectedGrabDistance(depth: number, radius: number, maxAngle = Math.PI) {
  if (depth <= 0) return 0
  const safeRadius = Math.max(radius, 0.001)
  const angle = Math.min(depth / safeRadius, maxAngle)
  const arcLength = safeRadius * maxAngle
  let projected = -safeRadius * Math.sin(angle)
  if (depth > arcLength) projected -= (depth - arcLength) * Math.cos(maxAngle)
  return Math.max(0, depth + projected)
}
export function stickerPeelModel(
  depth: number,
  extent: number,
  baseRadius: number,
): StickerPeelModel {
  const safeDepth = clamp(depth, 0, Math.max(extent, 0.001))
  if (safeDepth <= 0.000001) return { depth: 0, radius: baseRadius, projection: 0 }
  const baseProjection = projectedGrabDistance(safeDepth, baseRadius)
  if (baseProjection >= safeDepth / MAX_FRONT_TO_POINTER_RATIO)
    return { depth: safeDepth, radius: baseRadius, projection: baseProjection }
  const radius = safeDepth / MIN_CURL_ANGLE
  return {
    depth: safeDepth,
    radius,
    projection: projectedGrabDistance(safeDepth, radius),
  }
}
export function solveStickerPeelDepth(pointerDistance: number, extent: number, baseRadius: number) {
  const target = Math.max(0, pointerDistance)
  const maximum = stickerPeelModel(extent, extent, baseRadius)
  if (target >= maximum.projection) return maximum.depth
  if (target <= 0.000001) return 0
  let low = 0
  let high = extent
  for (let iteration = 0; iteration < 16; iteration += 1) {
    const middle = (low + high) * 0.5
    if (stickerPeelModel(middle, extent, baseRadius).projection < target) low = middle
    else high = middle
  }
  return (low + high) * 0.5
}
export function stepStickerPeelSpring(
  spring: StickerPeelSpring,
  delta: number,
  extent: number,
  reducedMotion: boolean,
) {
  if (!spring.active) return spring
  if (reducedMotion)
    return {
      depth: spring.target,
      velocity: 0,
      target: spring.target,
      active: false,
    }
  const stiffness = 132 + 0.72 * 146
  const damping = Math.sqrt(stiffness) * 1.83
  let remaining = Math.min(delta, 1 / 20)
  let depth = spring.depth
  let velocity = spring.velocity
  while (remaining > 0) {
    const step = Math.min(remaining, 1 / 120)
    velocity += (-stiffness * (depth - spring.target) - damping * velocity) * step
    depth += velocity * step
    remaining -= step
  }
  if (Math.abs(depth - spring.target) <= extent * 0.0008 && Math.abs(velocity) < extent * 0.018)
    return {
      depth: spring.target,
      velocity: 0,
      target: spring.target,
      active: false,
    }
  return {
    depth: Math.max(0, depth),
    velocity,
    target: spring.target,
    active: true,
  }
}

const deformation = /* glsl */ `
  uniform float uPeel; uniform float uPeelDepth; uniform float uRadius; uniform float uMaxAngle;
  uniform float uDetachedTension; uniform float uEntranceScaleProgress; uniform vec2 uEntranceAxis;
  uniform vec2 uOrigin; uniform vec2 uPeelDir; uniform vec2 uMeshSize;
  vec3 scaleEntranceSlice(vec3 base) {
    if (uEntranceScaleProgress < 0.0) return base;
    float coordinate = abs(uEntranceAxis.x) > 0.5
      ? (uEntranceAxis.x > 0.0 ? base.x / uMeshSize.x + 0.5 : 0.5 - base.x / uMeshSize.x)
      : (uEntranceAxis.y < 0.0 ? 0.5 - base.y / uMeshSize.y : base.y / uMeshSize.y + 0.5);
    float sliceProgress = clamp(uEntranceScaleProgress * 1.42 - coordinate * 0.42, 0.0, 1.0);
    float springResponse = 1.0 - exp(-3.8 * sliceProgress) * cos(9.0 * sliceProgress);
    base.xy *= mix(0.6, 1.0, springResponse); return base;
  }
  vec3 deformSticker(vec3 base) {
    base = scaleEntranceSlice(base);
    if (uPeelDepth <= 0.00001 || uPeel <= 0.0) return base;
    vec2 direction = normalize(uPeelDir + vec2(0.00001));
    float along = dot(base.xy - uOrigin, direction); float arcDistance = uPeelDepth - along;
    if (arcDistance <= 0.0) return base;
    float radius = max(uRadius, 0.001); float maxAngle = clamp(uMaxAngle, 2.55, 3.14159265);
    float arcLength = radius * maxAngle; float angle = min(arcDistance / radius, maxAngle);
    float projected = -radius * sin(angle); float elevation = radius * (1.0 - cos(angle));
    if (arcDistance > arcLength) { float freeLength = arcDistance - arcLength; projected += -freeLength * cos(maxAngle); elevation += freeLength * sin(maxAngle); }
    vec3 curved = base; vec2 crease = base.xy + direction * (uPeelDepth - along);
    curved.xy = crease + direction * projected; curved.z = elevation;
    vec3 tautBack = base; tautBack.xy += direction * (2.0 * arcDistance);
    return mix(curved, tautBack, clamp(uDetachedTension, 0.0, 1.0));
  }
  vec3 stickerSurfaceNormal(vec3 base) {
    if (uPeelDepth <= 0.00001 || uPeel <= 0.0) return vec3(0.0, 0.0, 1.0);
    vec2 direction = normalize(uPeelDir + vec2(0.00001)); float arcDistance = uPeelDepth - dot(base.xy - uOrigin, direction);
    if (arcDistance <= 0.0) return vec3(0.0, 0.0, 1.0);
    float angle = min(arcDistance / max(uRadius, 0.001), clamp(uMaxAngle, 2.55, 3.14159265));
    vec3 curledNormal = normalize(vec3(direction * sin(angle), cos(angle)));
    return normalize(mix(curledNormal, vec3(0.0, 0.0, -1.0), clamp(uDetachedTension, 0.0, 1.0)));
  }
`
const stickerVertexShader = /* glsl */ `${deformation}
  varying vec2 vUv; varying vec3 vNormalView; varying vec3 vViewPosition;
  varying float vLift; varying float vCurl; varying float vAdhered; varying float vShadowReceiverProximity;
  void main() {
    vUv = uv; vec3 deformed = deformSticker(position); vec2 direction = normalize(uPeelDir + vec2(0.00001));
    float along = dot(position.xy - uOrigin, direction); float arcDistance = max(uPeelDepth - along, 0.0);
    float radius = max(uRadius, 0.001); float feather = max(min(uMeshSize.x, uMeshSize.y) * 0.006, 0.004);
    vLift = max(deformed.z, 0.0); vCurl = step(along, uPeelDepth) * step(0.00001, uPeelDepth) * sin(clamp(arcDistance / radius, 0.0, 3.14159265)) * (1.0 - clamp(uDetachedTension, 0.0, 1.0));
    vAdhered = mix(1.0, smoothstep(uPeelDepth - feather, uPeelDepth + feather, along), step(0.00001, uPeelDepth));
    vShadowReceiverProximity = step(0.00001, uPeelDepth) * (1.0 - smoothstep(feather, max(radius * 1.6, feather * 3.0), max(along - uPeelDepth, 0.0)));
    vec4 viewPosition = modelViewMatrix * vec4(deformed, 1.0); vViewPosition = viewPosition.xyz;
    vNormalView = normalize(normalMatrix * stickerSurfaceNormal(position)); gl_Position = projectionMatrix * viewPosition;
  }
`
const stickerFragmentShader = /* glsl */ `
  uniform sampler2D uMap; uniform vec3 uBackColor; uniform float uGloss; uniform float uRoughness;
  uniform vec3 uLightDirection; uniform float uSurfaceShadowEnabled; uniform float uPeel;
  uniform float uEntranceSweep; uniform vec2 uEntranceAxis;
  varying vec2 vUv; varying vec3 vNormalView; varying vec3 vViewPosition;
  varying float vLift; varying float vCurl; varying float vAdhered; varying float vShadowReceiverProximity;
  float hash21(vec2 point) { point = fract(point * vec2(123.34, 456.21)); point += dot(point, point + 45.32); return fract(point.x * point.y); }
  void main() {
    vec4 printSample = texture2D(uMap, vUv); if (printSample.a < 0.1) discard;
    vec3 surfaceNormal = normalize(vNormalView); vec3 viewDirection = normalize(-vViewPosition); float signedFacing = dot(surfaceNormal, viewDirection);
    float frontMix = smoothstep(-0.035, 0.035, signedFacing); vec3 normal = signedFacing < 0.0 ? -surfaceNormal : surfaceNormal;
    vec3 lightDirection = normalize(uLightDirection); vec3 halfDirection = normalize(lightDirection + viewDirection);
    float lightLevel = clamp(0.48 + max(dot(normal, lightDirection), 0.0) * 0.86, 0.0, 1.65); float facing = max(dot(normal, viewDirection), 0.0);
    float fresnel = pow(1.0 - facing, 3.0); float frontDeformation = clamp(vCurl * 0.82 + vLift * 0.48, 0.0, 1.0);
    vec3 frontColor = printSample.rgb * mix(1.0, lightLevel, 0.18 + frontDeformation * 0.82);
    frontColor += pow(max(dot(normal, halfDirection), 0.0), 34.0) * 0.06 + fresnel * 0.025;
    float exponent = mix(17.0, 86.0, clamp(uGloss, 0.0, 1.0));
    float specular = pow(max(dot(normal, halfDirection), 0.0), exponent) * mix(0.06, 0.3, uGloss) * (1.0 - uRoughness * 0.58);
    float satinBand = pow(max(vCurl, 0.0), 1.7) * (0.045 + uGloss * 0.1); float micro = (hash21(vUv * 970.0) - 0.5) * 0.018;
    vec3 backColor = uBackColor * mix(0.76, 1.0, lightLevel) + specular + fresnel * (0.055 + 0.085 * uGloss) + satinBand + micro;
    vec3 color = mix(backColor, frontColor, frontMix);
    float surfaceShadow = vAdhered * vShadowReceiverProximity * smoothstep(0.001, 0.035, uPeel) * uSurfaceShadowEnabled;
    color = mix(color, vec3(0.18, 0.15, 0.12), surfaceShadow * 0.22);
    if (uEntranceSweep >= 0.0) {
      float coordinate = abs(uEntranceAxis.x) > 0.5
        ? (uEntranceAxis.x > 0.0 ? vUv.x : 1.0 - vUv.x)
        : (uEntranceAxis.y < 0.0 ? 1.0 - vUv.y : vUv.y);
      float center = mix(-0.24, 1.24, uEntranceSweep); float distanceToSweep = abs(coordinate - center);
      float halo = 1.0 - smoothstep(0.015, 0.16, distanceToSweep); float core = 1.0 - smoothstep(0.0, 0.018, distanceToSweep);
      vec3 spectral = 0.62 + 0.38 * cos(6.2831853 * (coordinate + vec3(0.0, 0.333333, 0.666667)));
      color = mix(color, 1.0 - (1.0 - color) * (1.0 - spectral * 0.72), halo * 0.38);
      color += vec3(1.0, 0.96, 0.9) * core * 0.62;
    }
    gl_FragColor = vec4(color, printSample.a);
    #include <colorspace_fragment>
  }
`
const residueVertexShader = /* glsl */ `
  uniform float uPeelDepth; uniform vec2 uOrigin; uniform vec2 uPeelDir; uniform vec2 uMeshSize;
  varying vec2 vUvResidue; varying float vReveal;
  void main() { vUvResidue = uv; float along = dot(position.xy - uOrigin, normalize(uPeelDir + vec2(0.00001)));
    float feather = max(min(uMeshSize.x, uMeshSize.y) * 0.012, 0.004);
    vReveal = (1.0 - smoothstep(uPeelDepth - feather, uPeelDepth + feather, along)) * step(0.00001, uPeelDepth);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
const residueFragmentShader = /* glsl */ `
  uniform sampler2D uMap; varying vec2 vUvResidue; varying float vReveal;
  float noise(vec2 point) { point = fract(point * vec2(127.1, 311.7)); point += dot(point, point + 19.19); return fract(point.x * point.y); }
  void main() { float alpha = texture2D(uMap, vUvResidue).a; if (alpha < 0.1 || vReveal < 0.001) discard;
    gl_FragColor = vec4(vec3(0.34), alpha * vReveal * mix(0.82, 1.0, noise(vUvResidue * 760.0)) * 0.085);
    #include <colorspace_fragment>
  }
`
const depthVertexShader = /* glsl */ `${deformation}
  varying vec2 vDepthUv; void main() { vDepthUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(deformSticker(position), 1.0); }
`
const depthFragmentShader = /* glsl */ `
  #include <packing>
  uniform sampler2D uMap; varying vec2 vDepthUv;
  void main() { if (texture2D(uMap, vDepthUv).a < 0.04) discard; gl_FragColor = packDepthToRGBA(gl_FragCoord.z); }
`

export function createStickerPeelMaterials(
  texture: THREE.Texture,
  size: { width: number; height: number },
) {
  const uniforms = {
    uMap: { value: texture },
    uPeel: { value: 0 },
    uPeelDepth: { value: 0 },
    uRadius: { value: stickerPeelBaseRadius(size) },
    uMaxAngle: { value: Math.PI },
    uOrigin: { value: new THREE.Vector2(-size.width / 2, 0) },
    uPeelDir: { value: new THREE.Vector2(1, 0) },
    uDetachedTension: { value: 0 },
    uEntranceScaleProgress: { value: -1 },
    uEntranceSweep: { value: -1 },
    uEntranceAxis: {
      value: new THREE.Vector2(
        size.width >= size.height ? 1 : 0,
        size.width >= size.height ? 0 : -1,
      ),
    },
    uMeshSize: { value: new THREE.Vector2(size.width, size.height) },
    uBackColor: { value: new THREE.Color('#f7f5f2') },
    uGloss: { value: 0.7 },
    uRoughness: { value: 0.3 },
    uLightDirection: {
      value: new THREE.Vector3(-0.38, 0.52, 0.76).normalize(),
    },
    uSurfaceShadowEnabled: { value: 1 },
  } satisfies StickerPeelUniforms
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: stickerVertexShader,
    fragmentShader: stickerFragmentShader,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  })
  const residue = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: residueVertexShader,
    fragmentShader: residueFragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  })
  const depth = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: depthVertexShader,
    fragmentShader: depthFragmentShader,
    side: THREE.DoubleSide,
  })
  return { uniforms, material, residue, depth }
}
export function updateStickerPeelUniforms(
  uniforms: StickerPeelUniforms,
  model: StickerPeelModel,
  extent: number,
  detachedTension = 0,
) {
  uniforms.uPeelDepth.value = model.depth
  uniforms.uPeel.value = clamp(model.depth / Math.max(extent, 0.001), 0, 1)
  uniforms.uRadius.value = model.radius
  uniforms.uDetachedTension.value = clamp(detachedTension, 0, 1)
}

export function updateStickerEntranceUniforms(
  uniforms: StickerPeelUniforms,
  scale: number,
  sweep: number,
) {
  uniforms.uEntranceScaleProgress.value = scale
  uniforms.uEntranceSweep.value = sweep
}

export function resetStickerPeelUniforms(uniforms: StickerPeelUniforms) {
  uniforms.uDetachedTension.value = 0
  uniforms.uEntranceScaleProgress.value = -1
  uniforms.uEntranceSweep.value = -1
  uniforms.uPeel.value = 0
  uniforms.uPeelDepth.value = 0
}
