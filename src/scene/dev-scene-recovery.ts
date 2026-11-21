const RELOAD_KEY = 'dear-moments:dev-scene-reload-attempted'

export function reloadSceneOnceInDevelopment(
  development: boolean,
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  reload: () => void,
) {
  if (!development) return false
  try {
    if (storage.getItem(RELOAD_KEY)) return false
    storage.setItem(RELOAD_KEY, '1')
    reload()
    return true
  } catch {
    return false
  }
}

export function clearSceneReloadAttempt(storage: Pick<Storage, 'removeItem'>) {
  try {
    storage.removeItem(RELOAD_KEY)
  } catch {
    // Storage may be disabled by the browser; recovery then safely falls back.
  }
}
