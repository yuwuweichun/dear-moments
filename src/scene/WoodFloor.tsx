import { useEffect, useState } from 'react'
import type { Group } from 'three'
import { createWoodFloorModelAsync } from './models/create-wood-floor-model'

export function WoodFloor({
  floorY,
  onReadyChange,
  onUnavailable,
}: {
  floorY: number
  onReadyChange: (ready: boolean) => void
  onUnavailable: () => void
}) {
  const [model, setModel] = useState<Group | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    let owned: Group | null = null
    void createWoodFloorModelAsync(floorY, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) next.userData.dispose()
        else {
          owned = next
          setModel(next)
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.error('Failed to create wood floor', error)
          onUnavailable()
        }
      })
    return () => {
      controller.abort()
      owned?.userData.dispose()
      onReadyChange(false)
    }
  }, [floorY, onReadyChange, onUnavailable])
  useEffect(() => {
    if (model) onReadyChange(true)
  }, [model, onReadyChange])
  return model ? <primitive object={model} dispose={null} /> : null
}
