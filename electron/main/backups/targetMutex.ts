/** One in-flight backup or prune per project+target. */
export class TargetBackupMutex {
  private tails = new Map<string, Promise<unknown>>()

  targetKey(projectId: string, targetId: string): string {
    return `${projectId}\0${targetId}`
  }

  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve()
    let release!: () => void
    const slot = new Promise<void>((resolve) => {
      release = resolve
    })
    const tail = prev.then(() => slot)
    this.tails.set(key, tail)
    await prev
    try {
      return await fn()
    } finally {
      release()
    }
  }
}

export const targetBackupMutex = new TargetBackupMutex()