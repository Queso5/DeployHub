export const LOG_TRIM_MAX = 200_000
export const LOG_TRIM_KEEP = 150_000

/** Same per-line update as the former App `setLogText` reducer. */
export function applyLogLine(prev: string, line: string): string {
  const next = prev + line + '\n'
  return next.length > LOG_TRIM_MAX ? next.slice(-LOG_TRIM_KEEP) : next
}

export type LogFlushScheduler = {
  schedule: (run: () => void) => void
}

function createDefaultScheduler(): LogFlushScheduler {
  let queued = false

  return {
    schedule(run) {
      if (queued) return
      queued = true

      const flush = () => {
        queued = false
        run()
      }

      const hidden =
        typeof document !== 'undefined' && document.visibilityState === 'hidden'

      if (hidden || typeof requestAnimationFrame === 'undefined') {
        setTimeout(flush, 16)
      } else {
        requestAnimationFrame(flush)
      }
    }
  }
}

export type LogStore = {
  append: (line: string) => void
  clear: () => void
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => string
  /** Runs pending lines immediately (for tests). */
  flushNow: () => void
}

export function createLogStore(scheduler: LogFlushScheduler = createDefaultScheduler()): LogStore {
  let text = ''
  const pending: string[] = []
  const listeners = new Set<() => void>()

  const notify = () => {
    for (const listener of listeners) listener()
  }

  const flush = () => {
    if (!pending.length) return
  pendingloop:
    while (pending.length) {
      const line = pending.shift()!
      text = applyLogLine(text, line)
    }
    notify()
  }

  const scheduleFlush = () => {
    scheduler.schedule(flush)
  }

  return {
    append(line: string) {
      pending.push(line)
      scheduleFlush()
    },
    clear() {
      pending.length = 0
      if (text === '') return
      text = ''
      notify()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getSnapshot() {
      return text
    },
    flushNow() {
      flush()
    }
  }
}

export const logStore = createLogStore()

export const subscribe = (listener: () => void) => logStore.subscribe(listener)
export const getSnapshot = () => logStore.getSnapshot()