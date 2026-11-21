import * as THREE from 'three'

export interface JokeBearBounce {
  bear: THREE.Group
  y: number
  scale: THREE.Vector3
  rotationY: number
  spin: boolean
  elapsed: number
}

const bounceDuration = 0.55
const liftCurve = [
  [0, 0],
  [0.08, -0.05],
  [0.34, 0.48],
  [0.62, 0.03],
  [0.76, 0.12],
  [1, 0],
] as const
const spinStartProgress = 0.08
const spinEndProgress = 0.52

function sampleScaleCurve(progress: number, target: THREE.Vector3) {
  if (progress <= 0.2) {
    const t = progress / 0.2
    const eased = 1 - (1 - t) ** 2
    return target.set(1 + 0.2 * eased, 1 - 0.2 * eased, 1 + 0.2 * eased)
  }
  if (progress <= 0.5) {
    const t = (progress - 0.2) / 0.3
    const eased = 1 - (1 - t) ** 2
    return target.set(1.2 - 0.4 * eased, 0.8 + 0.5 * eased, 1.2 - 0.4 * eased)
  }
  if (progress <= 0.8) {
    const t = (progress - 0.5) / 0.3
    const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
    return target.set(0.8 + 0.2 * eased, 1.3 - 0.3 * eased, 0.8 + 0.2 * eased)
  }
  return target.set(1, 1, 1)
}

function sampleCurve(progress: number, curve: readonly (readonly [number, number])[]) {
  for (let index = 1; index < curve.length; index += 1) {
    const [endTime, endValue] = curve[index]!
    if (progress <= endTime) {
      const [startTime, startValue] = curve[index - 1]!
      const segment = (progress - startTime) / (endTime - startTime)
      const eased = segment * segment * (3 - 2 * segment)
      return startValue + (endValue - startValue) * eased
    }
  }
  return curve[curve.length - 1]![1]
}

export function createJokeBearBounce(bear: THREE.Group, random = Math.random): JokeBearBounce {
  return {
    bear,
    y: bear.position.y,
    scale: bear.scale.clone(),
    rotationY: bear.rotation.y,
    spin: random() < 0.5,
    elapsed: 0,
  }
}

export function getJokeBearHit(model: THREE.Object3D, target: THREE.Object3D) {
  const bear = model.getObjectByName('study-room-sofa-jokebear') as THREE.Group | undefined
  return bear?.getObjectById(target.id) === target ? bear : null
}

export function playJokeBearSoundOnHit(
  model: THREE.Object3D,
  target: THREE.Object3D,
  play: () => void,
) {
  const bear = getJokeBearHit(model, target)
  if (bear) {
    try {
      play()
    } catch {
      /* A missing audio runtime must not block the scene action. */
    }
  }
  return bear
}

export function advanceJokeBearBounce(
  animation: JokeBearBounce,
  delta: number,
  reducedMotion: boolean,
) {
  if (reducedMotion) {
    animation.bear.position.y = animation.y
    animation.bear.scale.copy(animation.scale)
    animation.bear.rotation.y = animation.rotationY
    return true
  }
  animation.elapsed = Math.min(animation.elapsed + delta, bounceDuration)
  const progress = animation.elapsed / bounceDuration
  animation.bear.position.y = animation.y + sampleCurve(progress, liftCurve)
  sampleScaleCurve(progress, animation.bear.scale).multiply(animation.scale)
  const spinProgress = THREE.MathUtils.clamp(
    (progress - spinStartProgress) / (spinEndProgress - spinStartProgress),
    0,
    1,
  )
  animation.bear.rotation.y =
    animation.rotationY + (animation.spin ? Math.PI * 2 * spinProgress : 0)
  if (animation.elapsed !== bounceDuration) return false
  animation.bear.position.y = animation.y
  animation.bear.scale.copy(animation.scale)
  animation.bear.rotation.y = animation.rotationY
  return true
}
