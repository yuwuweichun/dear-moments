import { addAfterEffect, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'

export function SceneReadySignal({
  ready,
  onReadyChange,
}: {
  ready: boolean
  onReadyChange?: (ready: boolean) => void
}) {
  const { gl, invalidate } = useThree()
  const beforeFrame = useRef<number | null>(null)
  useFrame(() => {
    beforeFrame.current = ready ? gl.info.render.frame : null
  })
  useEffect(() => {
    beforeFrame.current = null
    onReadyChange?.(false)
    if (!ready) return
    let active = true
    const unsubscribe = addAfterEffect(() => {
      if (!active) return
      const previous = beforeFrame.current
      beforeFrame.current = null
      if (previous !== null && gl.info.render.frame > previous) {
        active = false
        unsubscribe()
        onReadyChange?.(true)
      }
    })
    invalidate()
    return () => {
      active = false
      unsubscribe()
    }
  }, [gl, invalidate, onReadyChange, ready])
  return null
}
