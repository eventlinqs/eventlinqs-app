import { afterEach, describe, expect, it, vi } from 'vitest'
import { withinLimit } from '@/lib/ops/within-limit'

/*
 * Lessons register row 172 (6 December 2026): a run that writes its record only at its end is silent when the platform
 * stops it at its maximum duration. withinLimit races the work against a limit inside the function's time.
 */
describe('a turn raced against its own limit', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('work done before the limit gives its value, and leaves no timer behind', async () => {
    vi.useFakeTimers()
    const r = await withinLimit(Promise.resolve('read'), 292_000)
    expect(r).toEqual({ done: true, value: 'read' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('work not done by the limit is said to be not done, at the limit and not before', async () => {
    vi.useFakeTimers()
    let settled = false
    const raced = withinLimit(new Promise<string>(() => undefined), 292_000).then((r) => {
      settled = true
      return r
    })
    await vi.advanceTimersByTimeAsync(291_999)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await raced).toEqual({ done: false })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a limit already passed still lets work that is already done give its value', async () => {
    const r = await withinLimit(Promise.resolve(3), -5)
    expect(r).toEqual({ done: true, value: 3 })
  })
})
