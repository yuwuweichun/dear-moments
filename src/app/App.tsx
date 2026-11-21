import { Archive, BookOpen, Orbit } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { LoadingOverlay } from './LoadingOverlay'
import type { StartupState } from './Startup'
import { createAudioController } from '../audio/audio-controller'
import {
  readAudioPreferences,
  writeAudioPreferences,
  type AudioPreferences,
} from '../audio/audio-preferences'
import { AudioRuntime } from '../audio/AudioRuntime'
import {
  readContentFontPreference,
  preloadContentFont,
  writeContentFontPreference,
  type ContentFontId,
} from '../domain/journal-font'
import { JournalPanel } from '../features/journal/JournalPanel'
import { PastTracesPanel } from '../features/history/PastTracesPanel'
import { ContentFontControl } from '../features/settings/ContentFontControl'
import { AudioSettingsControl } from '../features/settings/AudioSettingsControl'
import { StickerSpace } from '../features/stickers/StickerSpace'
import { useFeatureSpaces, spaceLabels, type FeatureSpace } from './use-feature-spaces'
import { DeskScene } from '../scene/DeskScene'
import { useAppStore } from '../state/app-store-context'
import { Button, IconButton } from '../ui'
import { DeskClock } from '../ui/DeskClock'
import {
  readWindowViewPreference,
  writeWindowViewPreference,
  type WindowViewId,
} from '../domain/window-view'

type OpenSettingsPanel = 'audio' | 'font' | null

function SceneFallback() {
  const openNotebookWithoutScene = useAppStore((state) => state.openNotebookWithoutScene)
  const openPastTracesWithoutScene = useAppStore((state) => state.openPastTracesWithoutScene)

  return (
    <div className="scene-fallback" role="status">
      <span>3D 桌面暂时不可用</span>
      <Button
        icon={<BookOpen aria-hidden="true" size={18} />}
        onClick={openNotebookWithoutScene}
        variant="primary"
      >
        打开本子
      </Button>
      <Button
        icon={<Archive aria-hidden="true" size={18} />}
        onClick={openPastTracesWithoutScene}
        variant="secondary"
      >
        旧时日记
      </Button>
    </div>
  )
}

interface AppProps {
  startup?: StartupState
}

export function App({ startup }: AppProps = {}) {
  const [sceneReady, setSceneReady] = useState(false)
  const [readyContentFont, setReadyContentFont] = useState<ContentFontId | null>(null)
  const [sfxReady, setSfxReady] = useState(false)
  const [localStartupComplete, setStartupComplete] = useState(false)
  const startupComplete = startup?.complete ?? localStartupComplete
  const [localLoadingVisible, setLoadingVisible] = useState(!startup)
  const loadingVisible = (startup && !startup.complete) || localLoadingVisible
  const spaces = useFeatureSpaces()
  const spaceReady = spaces.ready
  const [journalLeaveBlocked, setJournalLeaveBlocked] = useState(false)
  const [stickerLeaveBlocked, setStickerLeaveBlocked] = useState(true)
  const [contentFont, setContentFont] = useState<ContentFontId>(() =>
    readContentFontPreference(window.localStorage),
  )
  const finishStartup = useCallback(() => setStartupComplete(true), [])
  const reportStatus = startup?.onStatus
  const handleSceneReadyChange = useCallback(
    (ready: boolean) => {
      reportStatus?.(
        ready ? 'scene:ready' : 'scene:loading',
        ready ? '3D 场景已就绪' : '正在准备 3D 场景…',
      )
      setSceneReady(ready)
      if (ready) spaceReady()
    },
    [reportStatus, spaceReady],
  )
  const reportStartupReady = startup?.onReadyChange
  useEffect(() => {
    reportStartupReady?.(sceneReady && readyContentFont === contentFont && sfxReady)
  }, [contentFont, readyContentFont, reportStartupReady, sceneReady, sfxReady])
  const [openSettingsPanel, setOpenSettingsPanel] = useState<OpenSettingsPanel>(null)
  const [allowOrbit, setAllowOrbit] = useState(false)
  const showRoomBackground = false
  const [windowViewId, setWindowViewId] = useState<WindowViewId>(() =>
    readWindowViewPreference(window.localStorage),
  )
  const [audioPreferences, setAudioPreferences] = useState(() =>
    readAudioPreferences(window.localStorage),
  )
  const [audioController] = useState(() => {
    return createAudioController(audioPreferences)
  })
  const playJokeBearSfx = useCallback(
    () => audioController.playSfx('jokebear-jump'),
    [audioController],
  )

  useEffect(() => {
    let active = true
    reportStatus?.('font:loading', '正在载入内容字体…')
    void preloadContentFont(contentFont).then((loaded) => {
      if (!active) return
      reportStatus?.(
        loaded ? 'font:ready' : 'font:fallback',
        loaded ? '内容字体已就绪' : '字体未就绪，使用系统回退',
      )
      setReadyContentFont(contentFont)
    })
    return () => {
      active = false
    }
  }, [contentFont, reportStatus])

  useEffect(() => {
    let active = true
    reportStatus?.('sfx:loading', '正在预载音效资源…')
    void audioController.preloadSfx().then(({ failed, timedOut }) => {
      if (!active) return
      reportStatus?.(
        timedOut ? 'sfx:timeout' : failed ? 'sfx:failed' : 'sfx:ready',
        timedOut
          ? '音效预载超时，继续启动'
          : failed
            ? `部分音效不可用（${failed}），继续启动`
            : '音效资源已就绪',
      )
      setSfxReady(true)
    })
    return () => {
      active = false
    }
  }, [audioController, reportStatus])

  const loadToday = useAppStore((state) => state.loadToday)
  const notebookPhase = useAppStore((state) => state.notebookPhase)
  const journalTurnPhase = useAppStore((state) => state.journalTurnPhase)
  const pastTracesPhase = useAppStore((state) => state.pastTracesPhase)
  const requestNotebookOpen = useAppStore((state) => state.requestNotebookOpen)
  const requestPastTracesOpen = useAppStore((state) => state.requestPastTracesOpen)
  const settleNotebookTransition = useAppStore((state) => state.settleNotebookTransition)
  const stickerWorkflow = useAppStore((state) => state.stickerWorkflow)
  const selectedStickerId = useAppStore((state) => state.selectedStickerId)

  useEffect(() => {
    void loadToday()
  }, [loadToday])

  useEffect(() => {
    audioController.setPreferences(audioPreferences)
  }, [audioController, audioPreferences])

  useEffect(() => () => audioController.dispose(), [audioController])

  useEffect(() => {
    const settleWhenHidden = () => {
      if (document.visibilityState === 'hidden') settleNotebookTransition()
    }
    document.addEventListener('visibilitychange', settleWhenHidden)
    return () => document.removeEventListener('visibilitychange', settleWhenHidden)
  }, [settleNotebookTransition])

  const showDeskActions =
    spaces.space === 'journal' &&
    notebookPhase === 'desk' &&
    pastTracesPhase === 'closed' &&
    stickerWorkflow === 'idle' &&
    !selectedStickerId
  const showAudioSettings = spaces.space !== 'sticker'
  const updateAudioPreferences = (preferences: AudioPreferences) => {
    setAudioPreferences(preferences)
    writeAudioPreferences(window.localStorage, preferences)
  }

  return (
    <main
      className="app-shell"
      data-feature-space={spaces.space ?? 'releasing'}
      data-space-phase={spaces.phase}
      data-notebook-phase={notebookPhase}
      data-past-traces-phase={pastTracesPhase}
      data-sticker-workflow={stickerWorkflow}
    >
      <AudioRuntime
        controller={audioController}
        journalTurnPhase={journalTurnPhase}
        notebookPhase={notebookPhase}
        pastTracesPhase={pastTracesPhase}
      />
      <div className="space-stage" data-phase={spaces.phase} inert={spaces.busy}>
        {spaces.space === 'sticker' ? (
          <StickerSpace
            key={spaces.revision}
            sfx={audioPreferences.sfx}
            onLeaveBlockedChange={setStickerLeaveBlocked}
            onReady={spaces.ready}
            onReleased={spaces.released}
          />
        ) : spaces.space ? (
          <div className="scene-shell">
            <div className="scene-content" inert={loadingVisible}>
              <DeskScene
                allowOrbit={showDeskActions && allowOrbit}
                space={spaces.space}
                revision={spaces.revision}
                onReleased={spaces.released}
                onFailure={() => {
                  setSceneReady(true)
                  spaces.fail()
                }}
                fallback={<SceneFallback />}
                onReadyChange={handleSceneReadyChange}
                onPlayJokeBearSfx={playJokeBearSfx}
                showRoomBackground={showRoomBackground}
                windowViewId={windowViewId}
              />
            </div>
            {!startup && !startupComplete && (
              <LoadingOverlay
                brand={!startupComplete}
                onExited={finishStartup}
                onVisibilityChange={setLoadingVisible}
                ready={sceneReady && (startupComplete || readyContentFont === contentFont)}
              />
            )}
          </div>
        ) : null}
      </div>

      <div
        className="app-controls space-controls"
        data-phase={spaces.phase}
        inert={loadingVisible || spaces.busy}
      >
        {showDeskActions ? <DeskClock /> : null}

        {showAudioSettings ? (
          <AudioSettingsControl
            onChange={updateAudioPreferences}
            onOpenChange={(open) => setOpenSettingsPanel(open ? 'audio' : null)}
            open={openSettingsPanel === 'audio'}
            preferences={audioPreferences}
          />
        ) : null}

        {showDeskActions ? (
          <div className="desk-actions">
            <Button
              className="notebook-button"
              icon={<BookOpen aria-hidden="true" size={19} strokeWidth={1.8} />}
              onClick={() => {
                setOpenSettingsPanel(null)
                requestNotebookOpen()
              }}
              variant="primary"
            >
              <span>打开本子</span>
            </Button>
            <Button
              className="past-traces-button"
              icon={<Archive aria-hidden="true" size={19} strokeWidth={1.8} />}
              onClick={() => {
                setOpenSettingsPanel(null)
                requestPastTracesOpen()
              }}
              variant="secondary"
            >
              <span>旧时日记</span>
            </Button>
          </div>
        ) : null}

        {showDeskActions ? (
          <div className="scene-tool-stack">
            <ContentFontControl
              font={contentFont}
              onChange={(font) => {
                setContentFont(font)
                writeContentFontPreference(window.localStorage, font)
              }}
              onOpenChange={(open) => setOpenSettingsPanel(open ? 'font' : null)}
              open={openSettingsPanel === 'font'}
            />
            <IconButton
              aria-pressed={allowOrbit}
              label="允许视角转动"
              onClick={() => setAllowOrbit((allowed) => !allowed)}
              variant={allowOrbit ? 'primary' : 'secondary'}
            >
              <Orbit aria-hidden="true" size={20} strokeWidth={1.9} />
            </IconButton>
          </div>
        ) : null}

        {spaces.space === 'journal' && notebookPhase === 'editing' ? (
          <JournalPanel contentFont={contentFont} onLeaveBlockedChange={setJournalLeaveBlocked} />
        ) : null}
        {spaces.space === 'journal' ? <PastTracesPanel /> : null}
        {spaces.space === 'window' ? (
          <div className="window-view-options" aria-label="选择窗景">
            {(['sky', 'lake'] as const).map((view) => (
              <Button
                key={view}
                aria-pressed={windowViewId === view}
                onClick={() => {
                  setWindowViewId(view)
                  writeWindowViewPreference(window.localStorage, view)
                }}
                variant={windowViewId === view ? 'primary' : 'secondary'}
              >
                {view === 'sky' ? '天空' : '湖景'}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
      {!loadingVisible ? (
        <nav className="feature-space-nav" aria-label="功能空间">
          {(Object.keys(spaceLabels) as FeatureSpace[]).map((space) => (
            <Button
              key={space}
              aria-current={spaces.space === space ? 'page' : undefined}
              disabled={spaces.busy}
              variant={spaces.space === space ? 'primary' : 'secondary'}
              onClick={() => {
                const blocked =
                  spaces.space === 'journal'
                    ? journalLeaveBlocked ||
                      !['desk', 'editing'].includes(notebookPhase) ||
                      journalTurnPhase !== 'idle'
                    : spaces.space === 'sticker' && stickerLeaveBlocked
                spaces.request(space, blocked)
                setOpenSettingsPanel(null)
              }}
            >
              {spaceLabels[space]}
            </Button>
          ))}
        </nav>
      ) : null}
      {spaces.phase === 'loading' || spaces.phase === 'releasing' ? (
        <div className="space-loading-status" role="status">
          {spaces.message || `正在准备${spaceLabels[spaces.target]}空间…`}
        </div>
      ) : null}
      {spaces.message && !spaces.busy ? (
        <div className="space-message" role={spaces.phase === 'error' ? 'alert' : 'status'}>
          <p>{spaces.message}</p>
          {spaces.phase === 'error' ? (
            <>
              <Button onClick={() => spaces.request(spaces.target, false)}>重试</Button>
              <Button onClick={() => spaces.request('journal', false)}>返回日记</Button>
            </>
          ) : null}
        </div>
      ) : null}
    </main>
  )
}
