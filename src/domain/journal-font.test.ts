import {
  CONTENT_FONT_FAMILIES,
  CONTENT_FONT_STORAGE_KEY,
  DEFAULT_CONTENT_FONT_ID,
  readContentFontPreference,
  writeContentFontPreference,
} from './journal-font'

describe('global content font preference', () => {
  it('ends startup waiting after five seconds if font loading never settles', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('document', { fonts: { load: () => new Promise(() => {}) } })
    try {
      const { preloadContentFont } = await import('./journal-font')
      const pending = preloadContentFont('zhimang')
      await vi.advanceTimersByTimeAsync(5000)
      await expect(pending).resolves.toBe(false)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })
  it('preloads the selected font through the browser font loader', async () => {
    const load = vi.fn().mockResolvedValue([])
    vi.stubGlobal('document', { fonts: { load } })

    const { preloadContentFont } = await import('./journal-font')
    await expect(preloadContentFont('zhimang')).resolves.toBe(true)

    expect(load).toHaveBeenCalledWith('16px "Zhi Mang Xing", "Songti SC", serif')
    vi.unstubAllGlobals()
  })

  it('reads and writes a supported font', () => {
    const values = new Map<string, string>()
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    }

    writeContentFontPreference(storage, 'zhimang')

    expect(values.get(CONTENT_FONT_STORAGE_KEY)).toBe('zhimang')
    expect(readContentFontPreference(storage)).toBe('zhimang')
    expect(CONTENT_FONT_FAMILIES.zhimang).toContain('Zhi Mang Xing')
  })

  it('falls back when the stored font is unavailable in the current build', () => {
    const storage = { getItem: () => 'jingjing' }

    expect(readContentFontPreference(storage, ['paper'])).toBe(DEFAULT_CONTENT_FONT_ID)
  })

  it('falls back when storage access fails', () => {
    const storage = {
      getItem: () => {
        throw new Error('blocked')
      },
    }

    expect(readContentFontPreference(storage)).toBe(DEFAULT_CONTENT_FONT_ID)
  })
})
