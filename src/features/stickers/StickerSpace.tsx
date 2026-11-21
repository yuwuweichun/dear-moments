import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { Check, Plus, Sticker, X } from 'lucide-react'
import {
  defaultBoardTransform,
  normalizeBoardTransform,
  type BoardPlacement,
  type BoardTransform,
} from '../../domain/sticker-board'
import { stickerLabel, STICKER_ROTATION_STEP, STICKER_SCALE_STEP } from '../../domain/sticker'
import {
  stickerArtworkRepository,
  type StickerArtwork,
  type StickerArtworkRepository,
} from '../../persistence/sticker-artwork-repository'
import {
  stickerBoardRepository,
  type StickerBoardRepository,
} from '../../persistence/sticker-board-repository'
import { DeskScene } from '../../scene/DeskScene'
import { StickerBoardContents, type BoardHandlePosition } from '../../scene/StickerBoardContents'
import { Button, IconButton } from '../../ui'
import { StickerStudio } from './StickerStudio'
import {
  DEFAULT_AUDIO_PREFERENCES,
  type AudioChannelPreference,
} from '../../audio/audio-preferences'

type Host = { kind: 'board' | 'studio'; token: number }
type Edit = { definitionId: string; transform: BoardTransform; isNew: boolean }
const silent = () => {}
const rotateIconPath =
  'm19 8-4 4h3c0 3.31-2.69 6-6 6-1.01 0-1.97-.25-2.8-.7l-1.46 1.46C8.97 19.54 10.43 20 12 20c4.42 0 8-3.58 8-8h3l-4-4zM6 12c0-3.31 2.69-6 6-6 1.01 0 1.97.25 2.8.7l1.46-1.46C15.03 4.46 13.57 4 12 4c-4.42 0-8 3.58-8 8H1l4 4 4-4H6z'

function ArtworkPreview({ work }: { work: StickerArtwork }) {
  const [url] = useState(() => {
    if (typeof URL.createObjectURL !== 'function') return ''
    try {
      return URL.createObjectURL(work.asset.blob)
    } catch {
      return ''
    }
  })
  useEffect(() => {
    if (url && typeof URL.revokeObjectURL === 'function') return () => URL.revokeObjectURL(url)
  }, [url])
  return url ? <img src={url} alt="" /> : <Sticker aria-hidden="true" />
}

export function StickerSpace({
  onLeaveBlockedChange,
  onReady,
  onReleased,
  sfx = DEFAULT_AUDIO_PREFERENCES.sfx,
  repository = stickerArtworkRepository,
  boardRepository = stickerBoardRepository,
}: {
  onLeaveBlockedChange: (blocked: boolean) => void
  onReady: () => void
  onReleased: () => void
  sfx?: AudioChannelPreference
  repository?: StickerArtworkRepository
  boardRepository?: StickerBoardRepository
}) {
  const [host, setHost] = useState<Host | null>({ kind: 'board', token: 0 })
  const owner = useRef<Host>({ kind: 'board', token: 0 })
  const nextHost = useRef<Host['kind'] | null>(null)
  const alive = useRef(false)
  const callbacks = useRef({ onReady, onReleased })
  useLayoutEffect(() => {
    callbacks.current = { onReady, onReleased }
  }, [onReady, onReleased])
  useLayoutEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const [works, setWorks] = useState<StickerArtwork[]>([])
  const [placements, setPlacements] = useState<BoardPlacement[]>([])
  const [edit, setEdit] = useState<Edit | null>(null)
  const editRef = useRef<Edit | null>(null)
  const changeEdit = useCallback((value: Edit | null) => {
    editRef.current = value
    setEdit(value)
  }, [])
  const [menuOpen, setMenuOpen] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [dragging, setDragging] = useState(false)
  const [studioBlocked, setStudioBlocked] = useState(false)
  const [renderReady, setRenderReady] = useState(false)
  const [sceneFailed, setSceneFailed] = useState(false)
  const [rotateHandlePosition, setRotateHandlePosition] = useState<BoardHandlePosition | null>(null)
  const sceneFailure = useCallback(() => {
    setSceneFailed(true)
    setRenderReady(false)
  }, [])
  const reportReady = useCallback((ready: boolean) => {
    setRenderReady(ready)
    if (ready) setSceneFailed(false)
  }, [])

  const switchHost = (kind: Host['kind']) => {
    nextHost.current = kind
    setRotateHandlePosition(null)
    setRenderReady(false)
    setSceneFailed(false)
    setHost(null)
  }
  const released = (token: number) => {
    queueMicrotask(() => {
      if (owner.current.token !== token) return
      if (!alive.current) {
        callbacks.current.onReleased()
        return
      }
      const kind = nextHost.current
      if (!kind) return
      nextHost.current = null
      const next = { kind, token: token + 1 }
      owner.current = next
      setHost(next)
    })
  }

  useEffect(() => {
    let active = true
    void Promise.all([repository.list(), boardRepository.list()])
      .then(([items, placed]) => {
        if (active) {
          setWorks(items)
          setPlacements(placed)
          setLoadFailed(false)
        }
      })
      .catch(() => {
        if (active) {
          setLoadFailed(true)
          setError('贴纸暂时无法读取，请重试。')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [repository, boardRepository, reload])

  useEffect(() => {
    onLeaveBlockedChange(
      !host ||
        saving ||
        dragging ||
        Boolean(edit?.isNew) ||
        (host.kind === 'studio' && studioBlocked),
    )
    return () => onLeaveBlockedChange(false)
  }, [host, saving, dragging, edit?.isNew, studioBlocked, onLeaveBlockedChange])
  useEffect(() => {
    if (host?.kind === 'board' && !loading && (renderReady || sceneFailed))
      callbacks.current.onReady()
  }, [host, loading, renderReady, sceneFailed])

  const select = (definitionId: string | null) => {
    if (savingRef.current || editRef.current?.isNew) return
    if (!definitionId) {
      changeEdit(null)
      return
    }
    const placement = placements.find((item) => item.definitionId === definitionId)
    if (placement) changeEdit({ definitionId, transform: placement, isNew: false })
  }
  const saveTransform = async (current: Edit) => {
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setError('')
    const previous = placements.find((item) => item.definitionId === current.definitionId)
    try {
      const result = await boardRepository.save(current.definitionId, current.transform)
      if (!alive.current) return
      setPlacements((items) =>
        previous
          ? items.map((item) => (item.definitionId === result.definitionId ? result : item))
          : [...items, result],
      )
      changeEdit({
        definitionId: result.definitionId,
        transform: result,
        isNew: false,
      })
    } catch {
      if (!alive.current) return
      if (previous)
        changeEdit({
          definitionId: previous.definitionId,
          transform: previous,
          isNew: false,
        })
      setError('位置没有保存，已保留上次保存的位置；新贴纸仍在贴纸盒中。请重试。')
    } finally {
      savingRef.current = false
      if (alive.current) setSaving(false)
    }
  }
  const adjust = (transform: BoardTransform, commit: boolean) => {
    const current = editRef.current
    const work = works.find((item) => item.definition.id === current?.definitionId)
    if (!current || !work || savingRef.current) return
    const next = {
      ...current,
      transform: normalizeBoardTransform(transform, work.asset.width, work.asset.height),
    }
    changeEdit(next)
    if (commit && !next.isNew) void saveTransform(next)
  }
  const move = (id: string, position: BoardTransform['position'], commit: boolean) => {
    const current = editRef.current
    if (current?.definitionId === id) adjust({ ...current.transform, position }, commit)
  }
  const beginPlacement = (work: StickerArtwork) => {
    setError('')
    setMenuOpen(false)
    changeEdit({
      definitionId: work.definition.id,
      transform: defaultBoardTransform(),
      isNew: true,
    })
  }
  const stickers = placements.flatMap((placement) => {
    const work = works.find((item) => item.definition.id === placement.definitionId)
    return work
      ? [
          {
            work,
            transform: edit?.definitionId === placement.definitionId ? edit.transform : placement,
          },
        ]
      : []
  })
  const pendingWork = edit?.isNew
    ? works.find((item) => item.definition.id === edit.definitionId)
    : undefined
  if (pendingWork && edit) stickers.push({ work: pendingWork, transform: edit.transform })
  const disabled = saving || dragging || !renderReady || loading || loadFailed || sceneFailed
  const availableWorks = works.filter(
    (work) => !placements.some((item) => item.definitionId === work.definition.id),
  )

  const keyboardAdjust = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      if (edit && !edit.isNew) changeEdit(null)
      setMenuOpen(false)
      return
    }
    if (!edit || disabled || event.altKey || event.ctrlKey || event.metaKey) return
    if ((event.target as HTMLElement).matches('button, input, select, textarea')) return
    const transform = edit.transform
    const changes: Record<string, BoardTransform> = {
      ArrowLeft: {
        ...transform,
        position: { ...transform.position, x: transform.position.x - 0.025 },
      },
      ArrowRight: {
        ...transform,
        position: { ...transform.position, x: transform.position.x + 0.025 },
      },
      ArrowUp: {
        ...transform,
        position: { ...transform.position, y: transform.position.y - 0.025 },
      },
      ArrowDown: {
        ...transform,
        position: { ...transform.position, y: transform.position.y + 0.025 },
      },
      '[': {
        ...transform,
        rotation: transform.rotation - STICKER_ROTATION_STEP,
      },
      ']': {
        ...transform,
        rotation: transform.rotation + STICKER_ROTATION_STEP,
      },
      '-': { ...transform, scale: transform.scale - STICKER_SCALE_STEP },
      '+': { ...transform, scale: transform.scale + STICKER_SCALE_STEP },
      '=': { ...transform, scale: transform.scale + STICKER_SCALE_STEP },
    }
    const next = changes[event.key]
    if (!next) return
    event.preventDefault()
    adjust(next, true)
  }

  if (host?.kind === 'studio')
    return (
      <StickerStudio
        key={host.token}
        onLeaveBlockedChange={setStudioBlocked}
        onReady={() => callbacks.current.onReady()}
        onReleased={() => released(host.token)}
        onCancel={() => switchHost('board')}
        onSave={async (draft) => {
          const work = await repository.save(draft)
          if (!alive.current) return
          setWorks((items) => [work, ...items])
          beginPlacement(work)
          switchHost('board')
        }}
      />
    )

  return (
    <section
      className="sticker-board-space"
      aria-label="贴纸空间"
      aria-busy={loading || saving || !host}
      tabIndex={0}
      onKeyDown={keyboardAdjust}
    >
      <div className="sticker-board-viewport">
        {host?.kind === 'board' ? (
          <DeskScene
            key={host.token}
            contents={
              <StickerBoardContents
                dataReady={!loading}
                stickers={stickers}
                selectedId={edit?.definitionId ?? null}
                placing={Boolean(edit?.isNew)}
                interactive={!saving && !loading && !loadFailed && !sceneFailed}
                sfx={sfx}
                onSelect={select}
                onMove={move}
                onTransform={(id, transform, commit) => {
                  if (editRef.current?.definitionId === id) adjust(transform, commit)
                }}
                onDragChange={setDragging}
                onReadyChange={reportReady}
                onFailure={sceneFailure}
                onRotateHandlePosition={setRotateHandlePosition}
              />
            }
            canvasLabel="实体软木贴纸板"
            showRoomBackground={false}
            onPlayJokeBearSfx={silent}
            fallback={null}
            onFailure={sceneFailure}
            onReleased={() => released(host.token)}
          />
        ) : null}
        {rotateHandlePosition ? (
          <svg
            className="sticker-rotate-handle-icon"
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="24"
            height="24"
            style={{
              left: rotateHandlePosition.x,
              top: rotateHandlePosition.y,
            }}
          >
            <path d="M0 0h24v24H0V0z" fill="none" />
            <path d={rotateIconPath} fill="currentColor" />
          </svg>
        ) : null}
      </div>

      {!edit?.isNew ? (
        <Button
          className="sticker-board-menu-trigger"
          aria-label={menuOpen ? '关闭贴纸盒' : '打开贴纸盒'}
          aria-expanded={menuOpen}
          disabled={!host || saving || loading}
          icon={<Sticker aria-hidden="true" />}
          onClick={() => setMenuOpen((open) => !open)}
        >
          贴纸
        </Button>
      ) : null}
      {menuOpen && !edit?.isNew ? (
        <aside className="sticker-board-drawer" aria-label="贴纸盒">
          <div className="sticker-board-drawer-heading">
            <strong>贴纸盒</strong>
            <IconButton label="关闭贴纸盒" onClick={() => setMenuOpen(false)} variant="quiet">
              <X aria-hidden="true" />
            </IconButton>
          </div>
          <div className="sticker-board-artworks">
            <Button
              className="sticker-board-create"
              disabled={disabled}
              icon={
                <>
                  <Plus aria-hidden="true" />
                  <span>制作新贴纸</span>
                </>
              }
              onClick={() => {
                setMenuOpen(false)
                changeEdit(null)
                switchHost('studio')
              }}
            />
            {availableWorks.map((work) => (
              <Button
                aria-label={`放置${stickerLabel(work.definition)}`}
                disabled={disabled}
                icon={<ArtworkPreview work={work} />}
                key={work.definition.id}
                onClick={() => beginPlacement(work)}
                variant="secondary"
              >
                {stickerLabel(work.definition)}
              </Button>
            ))}
            {placements.map((placement) => {
              const work = works.find((item) => item.definition.id === placement.definitionId)
              return work ? (
                <Button
                  aria-label={`选择${stickerLabel(work.definition)}`}
                  disabled={disabled}
                  icon={<ArtworkPreview work={work} />}
                  key={placement.id}
                  onClick={() => {
                    select(work.definition.id)
                    setMenuOpen(false)
                  }}
                  variant="secondary"
                >
                  {stickerLabel(work.definition)}
                </Button>
              ) : null
            })}
          </div>
          {!loading && !loadFailed && !works.length ? <p>还没有贴纸，先做一张吧。</p> : null}
        </aside>
      ) : null}

      {edit?.isNew ? (
        <div className="sticker-placement-actions" aria-label="放置贴纸">
          <span>拖到喜欢的位置</span>
          <IconButton
            disabled={disabled}
            label="确认放置"
            onClick={() => void saveTransform(edit)}
            variant="primary"
          >
            <Check aria-hidden="true" />
          </IconButton>
          <IconButton
            disabled={saving || dragging}
            label="取消放置"
            onClick={() => changeEdit(null)}
          >
            <X aria-hidden="true" />
          </IconButton>
        </div>
      ) : null}

      {saving || !host || loading || (!renderReady && !sceneFailed) ? (
        <div className="sticker-board-toast" role="status">
          {saving ? '正在固定贴纸…' : !host ? '正在切换工作台…' : '正在准备贴纸板…'}
        </div>
      ) : null}
      {sceneFailed ? (
        <div className="sticker-board-toast" role="alert">
          贴纸板暂时无法显示。
          <Button onClick={() => switchHost('board')} size="small">
            重新加载
          </Button>
        </div>
      ) : null}
      {error ? (
        <div className="sticker-board-toast" role="alert">
          {error}
          {loadFailed ? (
            <Button
              onClick={() => {
                setLoading(true)
                setError('')
                setReload((value) => value + 1)
              }}
              size="small"
            >
              重试读取
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
