import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'

import outlineSource from '../assets/dear-moments-pencil-line-animation.svg?raw'
import solidSource from '../assets/dear-moments-watercolor-style-animation.svg?raw'
import { claimLoadingWork, loadingWorkBusy } from '../loading-work'

// Only trusted bundled SVG assets enter this component, never user markup.
const prepareSvg = (source: string, kind: string) =>
  source
    .replace(/\s(?:role|aria-labelledby)="[^"]*"/g, '')
    .replace(/<title[\s\S]*?<\/title>|<desc[\s\S]*?<\/desc>/g, '')
    .replace(/ style="background:[^"]*"/, '')
    .replace(/<rect id="background"[^>]*\/>/, '')
    .replace(/id="([^"]+)"/g, `id="loading-${kind}-$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#loading-${kind}-$1)`)
    .replace(
      'id="loading-outline-table-outline"',
      'id="loading-outline-table-outline" data-loading-final="true"',
    )
    .replace(
      /(<clipPath id="loading-solid-clip-table"[^>]*>\s*<rect)/,
      '$1 data-loading-final="true"',
    )
    .replace(/\.window\b/g, '.loading-solid-window')
    .replace(/class="window"/g, 'class="loading-solid-window"')
    .replaceAll('unveil', 'loading-unveil')

// Stable prop objects keep React from replacing the SVG during parent/state updates.
const logos = [prepareSvg(outlineSource, 'outline'), prepareSvg(solidSource, 'solid')].map(
  (__html) => ({ __html }),
)

interface LoadingOverlayProps {
  ready: boolean
  brand: boolean
  onExited: () => void
  onVisibilityChange: (visible: boolean) => void
  onWorkWindow?: () => void
}

export function LoadingOverlay({
  ready,
  brand,
  onExited,
  onVisibilityChange,
  onWorkWindow,
}: LoadingOverlayProps) {
  const [phase, setPhase] = useState<'playing' | 'holding' | 'exiting' | 'done'>(
    brand ? 'playing' : 'holding',
  )
  const [cycle, setCycle] = useState(0)
  const [firstLogo] = useState(() => (brand && Math.random() >= 0.5 ? 1 : 0))
  const finished = useRef(false)
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  )
  const visible = phase !== 'done'
  const root = useRef<HTMLDivElement>(null)
  const work = useRef<ReturnType<typeof claimLoadingWork> | null>(null)
  const openWindow = useEffectEvent(() => onWorkWindow?.())
  useLayoutEffect(() => {
    if (!brand) return
    const gate = claimLoadingWork()
    work.current = gate
    return () => {
      gate.release()
      work.current = null
    }
  }, [brand])
  useLayoutEffect(() => {
    onVisibilityChange(visible)
    return () => onVisibilityChange(false)
  }, [onVisibilityChange, visible])

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!media) return
    const update = () => setReducedMotion(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  const finish = () => {
    if (finished.current) return
    finished.current = true
    setPhase('done')
    onExited()
  }
  const onDeadline = useEffectEvent(() => {
    if (reducedMotion && ready) finish()
    else if (phase === 'playing') setPhase('holding')
    else if (phase === 'holding') {
      if (ready) setPhase('exiting')
      else if (brand) {
        setCycle((current) => current + 1)
        setPhase('playing')
      }
    } else if (phase === 'exiting') {
      if (ready) finish()
      else setPhase('holding')
    }
  })

  const onVisible = useEffectEvent(() => {
    if (document.visibilityState === 'visible' && ready && visible) {
      if (reducedMotion) finish()
      else if (!brand || phase !== 'playing') setPhase('exiting')
    }
  })

  // One visible clock drives both the work window and phase/event fallback.
  useEffect(() => {
    const gate = work.current
    if (!visible) {
      gate?.release()
      return
    }
    if (reducedMotion) {
      gate?.open()
      if (gate) openWindow()
      return
    }
    if (phase === 'exiting') {
      gate?.open()
      if (gate) openWindow()
    } else gate?.close()
    const duration =
      phase === 'playing'
        ? 1800
        : phase === 'holding'
          ? brand && !ready
            ? 3000
            : 200
          : brand
            ? 350
            : 200
    let elapsed = 0
    let last = performance.now()
    let foreground = document.visibilityState !== 'hidden'
    let frame = 0
    let timer: number
    const updateClock = () => {
      const now = performance.now()
      if (foreground) elapsed += now - last
      last = now
      foreground = document.visibilityState !== 'hidden'
    }
    const open = () => {
      if (!gate || phase !== 'holding' || !foreground) return
      // Frame boundaries offer a paint opportunity, not a presentation fence.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          updateClock()
          if (!foreground || elapsed >= duration) return
          gate.open(last + duration - elapsed)
          openWindow()
        })
      })
    }
    const check = () => {
      updateClock()
      const final = root.current?.querySelector('.loading-logo-current [data-loading-final]')
      const active =
        phase === 'playing' &&
        final
          ?.getAnimations?.()
          .some((animation) => animation.playState !== 'finished' && animation.playState !== 'idle')
      if (phase === 'holding' && elapsed >= duration) gate?.close()
      if (
        !foreground ||
        elapsed < duration ||
        (phase === 'holding' && loadingWorkBusy()) ||
        (active && elapsed < 5000)
      ) {
        timer = window.setTimeout(check, 200)
      } else {
        onDeadline()
      }
    }
    const visibility = () => {
      updateClock()
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      if (!foreground) gate?.close()
      else open()
      timer = window.setTimeout(check, Math.max(0, duration - elapsed))
      onVisible()
    }
    open()
    timer = window.setTimeout(check, duration)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', visibility)
      gate?.close()
    }
  }, [brand, cycle, phase, ready, reducedMotion, visible])

  useEffect(() => {
    if (!ready || !visible || (!reducedMotion && (brand || phase !== 'holding'))) return
    const timer = window.setTimeout(onDeadline, 0)
    return () => window.clearTimeout(timer)
  }, [brand, phase, ready, reducedMotion, visible])

  if (!visible) return null
  return (
    <div
      ref={root}
      aria-label="正在加载桌面"
      className="scene-loading-overlay"
      data-phase={phase === 'exiting' && !ready ? 'holding' : phase}
      data-brand={brand}
      data-cycle={cycle}
      data-reduced-motion={reducedMotion}
      role="status"
      onTransitionEnd={(event) => {
        if (
          event.target === event.currentTarget &&
          event.propertyName === 'opacity' &&
          phase === 'exiting' &&
          ready
        )
          finish()
      }}
    >
      <div className="scene-loading-content">
        <div aria-hidden="true" className="scene-loading-animation">
          {brand && cycle > 0 ? (
            <div
              key={`previous-${cycle}`}
              className="loading-logo-previous loading-logo-static"
              dangerouslySetInnerHTML={logos[(firstLogo + cycle - 1) % 2]!}
            />
          ) : null}
          <div
            key={cycle}
            className={`loading-logo-current${reducedMotion || !brand || phase !== 'playing' ? ' loading-logo-static' : ''}`}
            onAnimationEnd={(event) => {
              if (
                phase === 'playing' &&
                (event.target as Element).getAttribute('data-loading-final') === 'true' &&
                (event.animationName === 'unOdLvHr_draw' ||
                  event.animationName === 'loading-unveil')
              )
                setPhase('holding')
            }}
            dangerouslySetInnerHTML={logos[(firstLogo + cycle) % 2]!}
          />
        </div>
      </div>
    </div>
  )
}
