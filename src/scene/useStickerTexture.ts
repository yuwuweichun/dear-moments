import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { scheduleLoadingWork } from '../loading-work'

export function useStickerTexture(blob: Blob, onError?: () => void) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null)
  const errorCallback = useRef(onError)
  useLayoutEffect(() => {
    errorCallback.current = onError
  }, [onError])

  useEffect(
    () =>
      scheduleLoadingWork(() => {
        const url = URL.createObjectURL(blob)
        let active = true
        let loaded: THREE.Texture | null = null
        let cancelPublish = () => {}
        new THREE.TextureLoader().load(
          url,
          (nextTexture) => {
            loaded = nextTexture
            nextTexture.colorSpace = THREE.SRGBColorSpace
            nextTexture.needsUpdate = true
            if (active)
              cancelPublish = scheduleLoadingWork(() => {
                if (active) setTexture(nextTexture)
              })
            else nextTexture.dispose()
          },
          undefined,
          () => {
            if (active) {
              setTexture(null)
              errorCallback.current?.()
            }
          },
        )
        return () => {
          active = false
          cancelPublish()
          loaded?.dispose()
          URL.revokeObjectURL(url)
        }
      }),
    [blob],
  )

  return texture
}
