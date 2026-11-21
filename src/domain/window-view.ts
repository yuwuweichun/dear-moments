export const WINDOW_VIEW_STORAGE_KEY = 'dear-moments:window-view'
export const WINDOW_VIEW_OPTIONS = [
  {
    id: 'sky',
    label: '天空',
    previewSrc: '/assets/window-views/sky-preview.png',
  },
  {
    id: 'lake',
    label: '湖景',
    previewSrc: '/assets/window-views/lake-preview.png',
  },
] as const
export type WindowViewId = (typeof WINDOW_VIEW_OPTIONS)[number]['id']

export const readWindowViewPreference = (storage: Pick<Storage, 'getItem'>): WindowViewId => {
  try {
    return storage.getItem(WINDOW_VIEW_STORAGE_KEY) === 'lake' ? 'lake' : 'sky'
  } catch {
    return 'sky'
  }
}

export const writeWindowViewPreference = (
  storage: Pick<Storage, 'setItem'>,
  viewId: WindowViewId,
) => {
  try {
    storage.setItem(WINDOW_VIEW_STORAGE_KEY, viewId)
  } catch {
    /* Storage may be unavailable. */
  }
}
