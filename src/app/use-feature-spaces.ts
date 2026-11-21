import { useCallback, useEffect, useRef, useState } from 'react'

export type FeatureSpace = 'journal' | 'toy' | 'sticker' | 'window'
export const spaceLabels: Record<FeatureSpace, string> = {
  journal: '日记',
  toy: '玩偶',
  sticker: '贴纸',
  window: '窗景',
}
type Phase = 'idle' | 'out' | 'releasing' | 'loading' | 'in' | 'error'

export function useFeatureSpaces() {
  const [space, setSpace] = useState<FeatureSpace | null>('journal')
  const [phase, setPhase] = useState<Phase>('idle')
  const [revision, setRevision] = useState(0)
  const [message, setMessage] = useState('')
  const [target, setTarget] = useState<FeatureSpace>('journal')
  const phaseRef = useRef(phase)
  const changePhase = useCallback((next: Phase) => {
    phaseRef.current = next
    setPhase(next)
  }, [])
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  )
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!media) return
    const update = () => setReducedMotion(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  const request = useCallback(
    (next: FeatureSpace, blocked: boolean) => {
      if (phaseRef.current !== 'idle' && phaseRef.current !== 'error') return
      if (blocked) {
        setMessage('请先完成保存或取消当前编辑，再切换空间。')
        return
      }
      if (next === space && phaseRef.current !== 'error') return
      setTarget(next)
      phaseRef.current = 'out'
      setMessage('')
      changePhase('out')
    },
    [space, changePhase],
  )

  useEffect(() => {
    if (phase !== 'out' && phase !== 'in') return
    const timer = window.setTimeout(
      () => {
        if (phase === 'in') {
          changePhase('idle')
          return
        }
        const ownerChanges = (space === 'sticker') !== (target === 'sticker')
        if (ownerChanges) {
          setSpace(null)
          changePhase('releasing')
        } else {
          setRevision((value) => value + 1)
          setSpace(target)
          changePhase('loading')
        }
      },
      reducedMotion ? 0 : 180,
    )
    return () => window.clearTimeout(timer)
  }, [phase, reducedMotion, space, target, changePhase])

  const released = useCallback(() => {
    if (phaseRef.current !== 'releasing') return
    setSpace(target)
    setRevision((value) => value + 1)
    changePhase('loading')
  }, [target, changePhase])

  useEffect(() => {
    if (phase !== 'loading' && phase !== 'releasing') return
    const timer = window.setTimeout(() => {
      setMessage(
        phase === 'releasing'
          ? '正在等待上一空间释放资源。'
          : '空间暂时未能就绪，请重试或返回日记。',
      )
      // Never create a second renderer while the first is still releasing.
      if (phase === 'loading') changePhase('error')
    }, 15000)
    return () => window.clearTimeout(timer)
  }, [phase, changePhase])

  const ready = useCallback(() => {
    if (phaseRef.current === 'loading' || phaseRef.current === 'error') {
      setMessage('')
      changePhase('in')
    }
  }, [changePhase])
  const fail = useCallback(() => {
    setMessage('空间暂时无法打开，请重试或返回日记。')
    changePhase('error')
  }, [changePhase])
  return {
    space,
    phase,
    revision,
    message,
    request,
    released,
    ready,
    fail,
    target: target,
    busy: phase !== 'idle' && phase !== 'error',
  }
}
