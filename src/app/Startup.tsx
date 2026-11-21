import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import { holdLoadingWork } from '../loading-work'
import { LoadingOverlay } from './LoadingOverlay'

export interface StartupState {
  complete: boolean
  onReadyChange: (ready: boolean) => void
  onStatus?: (key: string, message: string) => void
  statusLog?: readonly string[]
}

export function Startup() {
  const [Application, setApplication] = useState<ComponentType<{
    startup: StartupState
  }> | null>(null)
  const [ready, setReady] = useState(false)
  const [statusLog, setStatusLog] = useState<string[]>([])
  const [complete, setComplete] = useState(false)
  const [visible, setVisible] = useState(true)
  const [error, setError] = useState(false)
  const loading = useRef(false)
  const releaseImport = useRef<(() => void) | null>(null)
  const active = useRef(true)
  const seenStatus = useRef(new Set<string>())
  const finish = useCallback(() => setComplete(true), [])
  const reportStatus = useCallback((key: string, message: string) => {
    if (seenStatus.current.has(key)) return
    seenStatus.current.add(key)
    setStatusLog((entries) => [...entries, message])
  }, [])
  const openWindow = useCallback(() => {
    if (loading.current) return
    loading.current = true
    reportStatus('application:loading', '正在载入工作台代码…')
    releaseImport.current = holdLoadingWork()
    void import('../Application')
      .then((module) => {
        if (active.current) {
          reportStatus('application:ready', '工作台代码已就绪')
          setApplication(() => module.Application)
        } else releaseImport.current?.()
      })
      .catch((cause: unknown) => {
        console.error('Failed to load application', cause)
        reportStatus('application:error', '工作台代码加载失败')
        releaseImport.current?.()
        if (active.current) {
          setError(true)
          setReady(true)
        }
      })
  }, [reportStatus])
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      releaseImport.current?.()
    }
  }, [])
  useEffect(() => {
    // First application commit is complete; resource Promises must not hold this lock.
    if (Application) releaseImport.current?.()
  }, [Application])
  return (
    <>
      <div inert={visible && !complete}>
        {Application ? (
          <Application
            startup={{
              complete,
              onReadyChange: setReady,
              onStatus: reportStatus,
              statusLog,
            }}
          />
        ) : null}
        {error ? (
          <div role="alert">
            桌面加载失败 -&gt;{' '}
            <a className="startup-reload-link" href={window.location.href}>
              reload
            </a>
          </div>
        ) : null}
      </div>
      <LoadingOverlay
        brand
        ready={ready || complete}
        onExited={finish}
        onVisibilityChange={setVisible}
        onWorkWindow={openWindow}
      />
    </>
  )
}
