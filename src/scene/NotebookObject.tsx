import { scheduleLoadingWork } from '../loading-work'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import { MathUtils } from 'three'

import type { NotebookPhase } from '../state/app-store'
import { createJournalNotebook, JOURNAL_NOTEBOOK } from './models/journal-models'
import {
  easeInOutCubic,
  getNotebookTransitionDuration,
  isNotebookModelVisible,
} from './notebook-transition'

interface NotebookObjectProps {
  notebookPhase: NotebookPhase
  onAdvance: (from: NotebookPhase) => void
  onOpen: () => void
  onReadyChange: (ready: boolean) => void
  reducedMotion: boolean
}

export function NotebookObject({
  notebookPhase,
  onAdvance,
  onOpen,
  onReadyChange,
  reducedMotion,
}: NotebookObjectProps) {
  const { size } = useThree()
  const [model, setModel] = useState<ReturnType<typeof createJournalNotebook> | null>(null)
  const openProgress = useRef(0)
  const [hovered, setHovered] = useState(false)
  const motion = useRef<{
    from: number
    phase: 'opening' | 'closing'
    startedAt: number
    to: number
  } | null>(null)

  const interactive = notebookPhase === 'desk'

  useEffect(
    () =>
      scheduleLoadingWork(() => {
        const nextModel = createJournalNotebook()
        let disposed = false
        queueMicrotask(() => {
          if (!disposed) {
            setModel(nextModel)
            onReadyChange(true)
          }
        })

        return () => {
          disposed = true
          onReadyChange(false)
          nextModel.dispose()
        }
      }),
    [onReadyChange],
  )

  useEffect(() => {
    if (!hovered || !interactive) return
    document.body.style.cursor = 'pointer'
    return () => {
      document.body.style.cursor = ''
    }
  }, [hovered, interactive])

  useEffect(() => {
    if (!model) return
    if (notebookPhase === 'opening' || notebookPhase === 'closing') {
      motion.current = {
        from: openProgress.current,
        phase: notebookPhase,
        startedAt: performance.now(),
        to: notebookPhase === 'opening' ? 1 : 0,
      }
      return
    }
    motion.current = null
    openProgress.current = notebookPhase === 'editing' ? 1 : 0
    model.setOpenProgress(openProgress.current)
  }, [model, notebookPhase])

  useFrame(() => {
    if (!model) return
    const active = motion.current
    if (!active || active.phase !== notebookPhase) return
    const duration = getNotebookTransitionDuration(active.phase, reducedMotion, size.width < 700)
    const elapsed = Math.min((performance.now() - active.startedAt) / 1000, duration)
    const elapsedProgress = elapsed / duration
    const progress = reducedMotion ? elapsedProgress : easeInOutCubic(elapsedProgress)
    openProgress.current = MathUtils.lerp(active.from, active.to, progress)
    model.setOpenProgress(openProgress.current, !reducedMotion)

    if (elapsed >= duration) {
      motion.current = null
      onAdvance(active.phase)
    }
  })

  if (!model) return null

  return (
    <group position={JOURNAL_NOTEBOOK.position} rotation-y={JOURNAL_NOTEBOOK.rotationY}>
      <mesh
        position={[0, JOURNAL_NOTEBOOK.height / 2, 0]}
        onClick={(event) => {
          event.stopPropagation()
          if (interactive) onOpen()
        }}
        onPointerOver={(event) => {
          event.stopPropagation()
          if (interactive) setHovered(true)
        }}
        onPointerOut={() => setHovered(false)}
      >
        <boxGeometry
          args={[JOURNAL_NOTEBOOK.width + 0.18, JOURNAL_NOTEBOOK.height, JOURNAL_NOTEBOOK.depth]}
        />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <primitive
        object={model.root}
        dispose={null}
        visible={isNotebookModelVisible(notebookPhase)}
      />
    </group>
  )
}
