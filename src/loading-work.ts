// One active application/Canvas owns this gate; standalone factories default to open.
let owner = 0
let allowed = true
let deadline = Infinity
let busy = 0
const listeners = new Set<() => void>()
const notify = () => [...listeners].forEach((listener) => listener())

export const loadingWorkAllowed = () => allowed && performance.now() < deadline
export const loadingWorkBusy = () => busy > 0
export const subscribeLoadingWork = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function claimLoadingWork() {
  const token = ++owner
  const set = (open: boolean, until = Infinity) => {
    if (token !== owner) return
    allowed = open
    deadline = until
    notify()
  }
  set(false)
  return {
    open: (until = Infinity) => set(true, until),
    close: () => set(false),
    release: () => {
      if (token === owner) {
        set(true)
        owner++
      }
    },
  }
}

// Only the uninterruptible module-import/first-commit transaction holds a window.
export function holdLoadingWork() {
  busy++
  let released = false
  return () => {
    if (!released) {
      released = true
      busy--
    }
  }
}

export function scheduleLoadingWork(work: () => void | (() => void)) {
  let cleanup: void | (() => void)
  let started = false
  const start = () => {
    if (started || !loadingWorkAllowed()) return
    started = true
    unsubscribe()
    cleanup = work()
  }
  const unsubscribe = subscribeLoadingWork(start)
  start()
  return () => {
    started = true
    unsubscribe()
    cleanup?.()
  }
}

export async function waitForLoadingWork(signal?: AbortSignal) {
  signal?.throwIfAborted()
  while (!loadingWorkAllowed()) {
    await new Promise<void>((resolve, reject) => {
      const done = () => {
        unsubscribe()
        signal?.removeEventListener('abort', abort)
      }
      const abort = () => {
        done()
        reject(signal?.reason)
      }
      const unsubscribe = subscribeLoadingWork(() => {
        if (loadingWorkAllowed()) {
          done()
          resolve()
        }
      })
      signal?.addEventListener('abort', abort, { once: true })
    })
    signal?.throwIfAborted()
  }
}

export async function yieldLoadingWork(signal?: AbortSignal) {
  const scheduler = (
    globalThis as typeof globalThis & {
      scheduler?: {
        postTask?: (callback: () => void, options: { priority: 'background' }) => Promise<void>
        yield?: () => Promise<void>
      }
    }
  ).scheduler
  if (scheduler?.postTask) await scheduler.postTask(() => {}, { priority: 'background' })
  else if (scheduler?.yield) await scheduler.yield()
  else await new Promise<void>((resolve) => setTimeout(resolve, 0))
  await waitForLoadingWork(signal)
}

// Factories own their yielded resources; this driver only owns iteration and cancellation.
export async function consumeLoadingWork<T>(
  build: Generator<void, T, unknown>,
  signal?: AbortSignal,
) {
  try {
    await waitForLoadingWork(signal)
    signal?.throwIfAborted()
    let started = performance.now()
    let result = build.next()
    while (!result.done) {
      signal?.throwIfAborted()
      const now = performance.now()
      // ponytail: one generator step may exceed 3ms; subdivide it if measured chunks still stall.
      if (!loadingWorkAllowed() || now - started >= 3) {
        await yieldLoadingWork(signal)
        signal?.throwIfAborted()
        started = performance.now()
      }
      result = build.next()
    }
    return result.value
  } finally {
    build.return(undefined as never)
  }
}
