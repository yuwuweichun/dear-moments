import {
  Check,
  Image as ImageIcon,
  Scissors,
  Sticker,
  Type,
  Upload,
  WandSparkles,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import {
  MAX_STICKER_TEXT_LENGTH,
  normalizeStickerText,
  type ImageCutoutMode,
  type StickerMaterial,
  type StickerDraft,
} from '../../domain/sticker'
import {
  createBackgroundRemovalSession,
  normalizeStickerImage,
  type BackgroundRemovalProgress,
  type ProcessedImage,
} from '../../integrations/image-processing'
import {
  createStickerForgeSession,
  type ForgeAppearance,
  type StickerForgeSession,
} from '../../integrations/sticker-forge'
import { Button, IconButton, SegmentedControl, TextInput } from '../../ui'
import { ManualCutoutEditor } from './ManualCutoutEditor'

const FONT_FAMILY = 'Arial Rounded MT Bold, Arial Black, sans-serif'
const INITIAL_COLOR = '#19191d'
const colorOptions = ['#19191d', '#b43f50', '#2b6f68', '#315fa8', '#a56b12']
const materialOptions: Array<{ label: string; value: StickerMaterial }> = [
  { label: '原纸', value: 'original' },
  { label: '镭射', value: 'holographic' },
  { label: '闪粉', value: 'glitter' },
  { label: '反光', value: 'reflective' },
]

const defaultAppearance: ForgeAppearance = {
  material: 'original',
  materialIntensity: 0.86,
  outlineColor: '#ffffff',
  outlineWidth: 14,
}

const progressLabel = (progress: BackgroundRemovalProgress | null) => {
  if (!progress) return ''
  if (progress.phase === 'processing') return '正在识别前景…'
  return `正在加载本地模型${Number.isFinite(progress.progress) ? ` ${Math.round(progress.progress ?? 0)}%` : '…'}`
}

export function StickerStudio({
  onSave,
  onCancel,
  onLeaveBlockedChange,
  onReady,
  onReleased,
}: {
  onSave: (draft: StickerDraft) => Promise<void>
  onCancel: () => void
  onLeaveBlockedChange?: (blocked: boolean) => void
  onReady?: () => void
  onReleased?: () => void
}) {
  const mountRef = useRef<HTMLDivElement>(null)
  const sessionRef = useRef<StickerForgeSession | null>(null)
  const imageUrlRef = useRef<string | null>(null)
  const cutoutAbortRef = useRef<AbortController | null>(null)
  const cutoutSessionRef = useRef<ReturnType<typeof createBackgroundRemovalSession> | null>(null)
  const [sourceKind, setSourceKind] = useState<'text' | 'image'>('text')
  const [text, setText] = useState('')
  const [color, setColor] = useState(INITIAL_COLOR)
  const [appearance, setAppearance] = useState(defaultAppearance)
  const [originalImage, setOriginalImage] = useState<ProcessedImage | null>(null)
  const [image, setImage] = useState<ProcessedImage | null>(null)
  const [imageName, setImageName] = useState('图片贴纸')
  const [cutoutMode, setCutoutMode] = useState<ImageCutoutMode>('rectangle')
  const [manualEditing, setManualEditing] = useState(false)
  const [cutoutProgress, setCutoutProgress] = useState<BackgroundRemovalProgress | null>(null)
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [initializing, setInitializing] = useState(true)
  const [pendingSources, setPendingSources] = useState(0)
  const readyCallback = useRef(onReady)
  useEffect(() => {
    readyCallback.current = onReady
  }, [onReady])
  const releasedCallback = useRef(onReleased)
  useEffect(() => {
    releasedCallback.current = onReleased
  }, [onReleased])

  useEffect(() => {
    onLeaveBlockedChange?.(
      initializing ||
        saving ||
        pendingSources > 0 ||
        Boolean(text.trim()) ||
        Boolean(image) ||
        Boolean(cutoutProgress) ||
        manualEditing,
    )
    return () => onLeaveBlockedChange?.(false)
  }, [
    image,
    initializing,
    manualEditing,
    onLeaveBlockedChange,
    saving,
    text,
    cutoutProgress,
    pendingSources,
  ])

  useEffect(() => {
    const target = mountRef.current
    if (!target) return
    let cancelled = false
    let settled = false
    const cutoutSession = createBackgroundRemovalSession()
    cutoutSessionRef.current = cutoutSession
    const start = async () => {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0))
      if (cancelled) return
      const session = await createStickerForgeSession(
        target,
        {
          type: 'text',
          text: '贴纸',
          color: INITIAL_COLOR,
          fontFamily: FONT_FAMILY,
          fontWeight: 900,
        },
        defaultAppearance,
      )
      if (cancelled) {
        session.destroy()
        return
      }
      sessionRef.current = session
      setReady(true)
      setInitializing(false)
      readyCallback.current?.()
    }
    void start()
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : '贴纸制作器无法启动。')
          setInitializing(false)
          readyCallback.current?.()
        }
      })
      .finally(() => {
        settled = true
        if (cancelled) releasedCallback.current?.()
      })
    return () => {
      cancelled = true
      cutoutAbortRef.current?.abort()
      cutoutSession.destroy()
      if (cutoutSessionRef.current === cutoutSession) cutoutSessionRef.current = null
      sessionRef.current?.destroy()
      sessionRef.current = null
      if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current)
      imageUrlRef.current = null
      if (settled) releasedCallback.current?.()
    }
  }, [])

  const closeSession = () => {
    sessionRef.current?.destroy()
    sessionRef.current = null
  }

  const updateTextSource = async (nextText: string, nextColor = color) => {
    setText(nextText)
    setError(null)
    if (sourceKind !== 'text' || !sessionRef.current) return
    setPendingSources((count) => count + 1)
    try {
      await sessionRef.current.setSource({
        type: 'text',
        text: nextText || ' ',
        color: nextColor,
        fontFamily: FONT_FAMILY,
        fontWeight: 900,
      })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '贴纸文字没有更新。')
    } finally {
      setPendingSources((count) => count - 1)
    }
  }

  const updateImageSource = async (nextImage: ProcessedImage, name = imageName) => {
    setPendingSources((count) => count + 1)
    const nextUrl = URL.createObjectURL(nextImage.blob)
    try {
      await sessionRef.current?.setSource({
        type: 'image',
        src: nextUrl,
        name,
      })
      if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current)
      imageUrlRef.current = nextUrl
    } catch (caught) {
      URL.revokeObjectURL(nextUrl)
      throw caught
    } finally {
      setPendingSources((count) => count - 1)
    }
  }

  const switchSource = async (next: 'text' | 'image') => {
    if (next === 'text') cancelAutomaticCutout()
    setSourceKind(next)
    setError(null)
    setPendingSources((count) => count + 1)
    try {
      if (next === 'text') {
        await sessionRef.current?.setSource({
          type: 'text',
          text: text || '贴纸',
          color,
          fontFamily: FONT_FAMILY,
          fontWeight: 900,
        })
      } else if (image) {
        await updateImageSource(image)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '贴纸来源没有更新。')
    } finally {
      setPendingSources((count) => count - 1)
    }
  }

  const cancelAutomaticCutout = () => {
    const controller = cutoutAbortRef.current
    if (!controller) return
    cutoutAbortRef.current = null
    controller.abort()
    cutoutSessionRef.current?.cancel()
    setCutoutProgress(null)
  }

  const chooseImage = async (file: File | undefined) => {
    if (!file) return
    cancelAutomaticCutout()
    setError(null)
    setCutoutProgress(null)
    setPendingSources((count) => count + 1)
    try {
      const normalized = await normalizeStickerImage(file)
      setOriginalImage(normalized)
      setImage(normalized)
      setImageName(file.name.replace(/\.[^.]+$/, '') || '图片贴纸')
      setCutoutMode('rectangle')
      await updateImageSource(normalized, file.name)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '图片没有打开。')
    } finally {
      setPendingSources((count) => count - 1)
    }
  }

  const automaticCutout = async () => {
    if (!originalImage || !cutoutSessionRef.current) return
    cancelAutomaticCutout()
    const controller = new AbortController()
    cutoutAbortRef.current = controller
    setError(null)
    setCutoutProgress({ phase: 'loading', progress: 0 })
    try {
      const result = await cutoutSessionRef.current.remove(
        originalImage,
        setCutoutProgress,
        controller.signal,
      )
      if (controller.signal.aborted) return
      setImage(result)
      setCutoutMode('automatic')
      setCutoutProgress(null)
      await updateImageSource(result)
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === 'AbortError') {
        setCutoutProgress(null)
        return
      }
      setCutoutProgress(null)
      setError(
        (caught instanceof Error ? caught.message : '自动抠图失败。') +
          ' 可保留矩形或使用手动修整。',
      )
    } finally {
      if (cutoutAbortRef.current === controller) cutoutAbortRef.current = null
    }
  }

  const updateAppearance = (next: ForgeAppearance) => {
    setAppearance(next)
    sessionRef.current?.setAppearance(next)
  }

  const confirm = async () => {
    const session = sessionRef.current
    if (!session) return
    setSaving(true)
    setError(null)
    try {
      const preview = await session.capture()
      if (sourceKind === 'text') {
        const normalizedText = normalizeStickerText(text)
        await onSave({
          kind: 'text',
          source: {
            text: normalizedText,
            color,
            fontFamily: FONT_FAMILY,
            fontWeight: 900,
          },
          forge: appearance,
          preview,
        })
      } else {
        if (!image) throw new Error('请先选择一张图片。')
        await onSave({
          kind: 'image',
          source: {
            asset: image,
            cutoutMode,
            name: imageName,
          },
          forge: appearance,
          preview,
        })
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '贴纸快照没有生成。')
      setSaving(false)
    }
  }

  const manualEditor =
    manualEditing && originalImage && image ? (
      <div className="sticker-studio manual-cutout-shell">
        <ManualCutoutEditor
          original={originalImage}
          initial={image}
          onCancel={() => setManualEditing(false)}
          onConfirm={(result) => {
            setManualEditing(false)
            setImage(result)
            setCutoutMode('manual')
            void updateImageSource(result).catch((caught) => {
              setError(caught instanceof Error ? caught.message : '手动结果没有载入预览。')
            })
          }}
        />
      </div>
    ) : null

  const canConfirm =
    ready &&
    !saving &&
    pendingSources === 0 &&
    !cutoutProgress &&
    (sourceKind === 'text' ? Boolean(text.trim()) : Boolean(image))

  return (
    <>
      <section
        className="sticker-studio"
        hidden={manualEditing}
        aria-labelledby="sticker-studio-title"
      >
        <div className="sticker-stage">
          <div className="sticker-stage-head">
            <Sticker aria-hidden="true" size={18} strokeWidth={1.8} />
            <span>Sticker Forge</span>
          </div>
          <div ref={mountRef} className="sticker-forge-mount" aria-label="贴纸预览" />
          <span className="studio-status" role="status">
            {cutoutProgress ? progressLabel(cutoutProgress) : ready ? '已就绪' : '正在准备'}
          </span>
        </div>

        <aside
          className="sticker-studio-controls"
          inert={initializing || saving}
          aria-busy={initializing || saving}
        >
          <header>
            <div>
              <p>装饰工坊</p>
              <h1 id="sticker-studio-title">制作</h1>
            </div>
            <IconButton
              className="studio-icon-button"
              label="取消制作"
              disabled={initializing || saving || pendingSources > 0}
              onClick={() => {
                closeSession()
                onCancel()
              }}
              variant="quiet"
            >
              <X aria-hidden="true" size={20} strokeWidth={1.8} />
            </IconButton>
          </header>

          <SegmentedControl
            ariaLabel="贴纸来源"
            className="source-tabs"
            onChange={(value) => void switchSource(value)}
            options={[
              {
                icon: <Type aria-hidden="true" size={17} />,
                label: '文字',
                value: 'text',
              },
              {
                icon: <ImageIcon aria-hidden="true" size={17} />,
                label: '图片',
                value: 'image',
              },
            ]}
            value={sourceKind}
          />

          {sourceKind === 'text' ? (
            <>
              <label className="studio-field">
                <span>文字</span>
                <TextInput
                  type="text"
                  value={text}
                  maxLength={MAX_STICKER_TEXT_LENGTH}
                  placeholder="写一句贴纸文字"
                  onChange={(event) => void updateTextSource(event.target.value)}
                />
              </label>
              <fieldset className="studio-field">
                <legend>颜色</legend>
                <div className="color-swatches">
                  {colorOptions.map((option) => (
                    <Button
                      key={option}
                      className={option === color ? 'color-swatch is-active' : 'color-swatch'}
                      style={{ backgroundColor: option }}
                      aria-label={`选择颜色 ${option}`}
                      aria-pressed={option === color}
                      onClick={() => {
                        setColor(option)
                        void updateTextSource(text, option)
                      }}
                      variant={option === color ? 'primary' : 'secondary'}
                    />
                  ))}
                </div>
              </fieldset>
            </>
          ) : (
            <div className="image-source-controls">
              <label
                className="image-upload"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault()
                  void chooseImage(event.dataTransfer.files[0])
                }}
              >
                <Upload aria-hidden="true" size={18} />
                <span>{image ? '更换图片' : '选择图片'}</span>
                <small>PNG / JPEG / WebP · 最大 15 MB</small>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(event) => void chooseImage(event.target.files?.[0])}
                />
              </label>
              {image ? (
                <div className="cutout-actions" aria-label="图片背景处理">
                  <Button
                    variant={cutoutMode === 'rectangle' ? 'primary' : 'secondary'}
                    icon={<ImageIcon aria-hidden="true" size={16} />}
                    onClick={() => {
                      if (!originalImage) return
                      cancelAutomaticCutout()
                      setImage(originalImage)
                      setCutoutMode('rectangle')
                      setCutoutProgress(null)
                      void updateImageSource(originalImage)
                    }}
                  >
                    保留矩形
                  </Button>
                  <Button
                    disabled={Boolean(cutoutProgress)}
                    icon={<WandSparkles aria-hidden="true" size={16} />}
                    loading={Boolean(cutoutProgress)}
                    onClick={() => void automaticCutout()}
                    variant={cutoutMode === 'automatic' ? 'primary' : 'secondary'}
                  >
                    {cutoutProgress ? '处理中…' : '自动抠图'}
                  </Button>
                  <Button
                    icon={<Scissors aria-hidden="true" size={16} />}
                    onClick={() => {
                      cancelAutomaticCutout()
                      setManualEditing(true)
                    }}
                    variant={cutoutMode === 'manual' ? 'primary' : 'secondary'}
                  >
                    手动修整
                  </Button>
                  {cutoutProgress ? (
                    <Button
                      icon={<X aria-hidden="true" size={16} />}
                      onClick={() => cancelAutomaticCutout()}
                      variant="quiet"
                    >
                      取消抠图
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}

          <fieldset className="studio-field">
            <legend>材质</legend>
            <SegmentedControl
              ariaLabel="贴纸材质"
              className="material-control"
              onChange={(material) => updateAppearance({ ...appearance, material })}
              options={materialOptions}
              value={appearance.material}
            />
          </fieldset>

          {error ? (
            <p className="studio-error" role="alert">
              {error}
            </p>
          ) : null}

          <div className="studio-target-actions">
            <Button
              className="studio-confirm is-desk"
              disabled={!canConfirm}
              icon={<Check aria-hidden="true" size={18} />}
              loading={saving}
              onClick={() => void confirm()}
              variant="primary"
            >
              <span>{saving ? '正在保存' : '保存到贴纸空间'}</span>
            </Button>
          </div>
        </aside>
      </section>
      {manualEditor}
    </>
  )
}
