import { describe, expect, it } from 'vitest'
import { TargetBackupMutex } from './targetMutex'

describe('TargetBackupMutex', () => {
  it('serializes concurrent runs for the same key', async () => {
    const m = new TargetBackupMutex()
    const order: number[] = []
    const delay = (n: number) => new Promise<void>((r) => setTimeout(r, n))
    await Promise.all([
      m.run('a', async () => {
        order.push(1)
        await delay(30)
        order.push(2)
      }),
      m.run('a', async () => {
        order.push(3)
        await delay(10)
        order.push(4)
      })
    ])
    expect(order).toEqual([1, 2, 3, 4])
  })

  it('allows parallel runs for different keys', async () => {
    const m = new TargetBackupMutex()
    let a = 0
    let b = 0
    await Promise.all([
      m.run('x', async () => {
        a = 1
        await new Promise((r) => setTimeout(r, 20))
        a = 2
      }),
      m.run('y', async () => {
        b = 1
        await new Promise((r) => setTimeout(r, 5))
        b = 2
      })
    ])
    expect(a).toBe(2)
    expect(b).toBe(2)
  })
})