import { describe, expect, it } from 'vitest'
import { MAX_ATTEMPTS, retryDelayMs, runDueActions } from '@/lib/ops/actions'
import { approvedAction, mel, world } from './harness'

/**
 * TEST E, PROVIDER OUTAGE (Lawal's directive of 30 November 2026, section 11): "A temporary outage produces bounded
 * retries, no duplicate messages, and an actionable alert if recovery fails."
 */
const MIN = 60_000

describe('Test E: an outage is retried a bounded number of times, never duplicated, alerted once', () => {
  it('the backoff is bounded: 1, 5, 15 minutes, then no more', () => {
    expect(MAX_ATTEMPTS).toBe(4)
    expect(retryDelayMs(1)).toBe(1 * MIN)
    expect(retryDelayMs(2)).toBe(5 * MIN)
    expect(retryDelayMs(3)).toBe(15 * MIN)
    expect(retryDelayMs(4)).toBeNull()
  })

  it('recovers on the second attempt and sends once', async () => {
    const w = world([approvedAction()], { email: ['unavailable'] })
    w.at = mel('2026-11-30T09:10:00')
    const first = await runDueActions(w.deps())
    expect(first.retried).toEqual(['act-1'])
    expect(w.store.get('act-1')).toMatchObject({ state: 'processing', attempts: 1 })
    expect(w.store.get('act-1').nextAttemptAt).toBe(new Date(w.at.getTime() + MIN).toISOString())

    w.at = new Date(w.at.getTime() + MIN)
    const second = await runDueActions(w.deps())
    expect(second.sent).toEqual(['act-1'])
    expect(w.providers.email.submits).toBe(2)
    expect(w.providers.email.accepted.size).toBe(1)
    expect(w.alerts.raised).toEqual([])
  })

  it('fails after the last attempt with its reason, and raises exactly one alert', async () => {
    const w = world([approvedAction()], { email: ['unavailable', 'unavailable', 'unavailable', 'unavailable', 'unavailable'] })
    w.at = mel('2026-11-30T09:10:00')
    for (let i = 0; i < 12; i++) {
      await runDueActions(w.deps())
      w.at = new Date(w.at.getTime() + 5 * MIN)
    }
    expect(w.providers.email.submits).toBe(MAX_ATTEMPTS)
    const failed = w.store.get('act-1')
    expect(failed.state).toBe('failed')
    expect(failed.reason).toMatch(/503/)
    expect(w.alerts.raised).toHaveLength(1)
    expect(w.alerts.raised[0].id).toBe('act-1')
  })

  it('a provider that accepted but whose answer was lost is read first, never sent twice', async () => {
    const w = world([approvedAction()], { email: ['accepted-then-timeout'] })
    w.at = mel('2026-11-30T09:10:00')
    await runDueActions(w.deps())
    w.at = new Date(w.at.getTime() + MIN)
    const second = await runDueActions(w.deps())
    expect(second.sent).toEqual(['act-1'])
    expect(w.providers.email.submits).toBe(1)
    expect(w.store.get('act-1').providerMessageId).toBe(w.providers.email.accepted.get('act-1')!.providerMessageId)
  })

  it('a refusal on the content fails at once, alerted, not retried', async () => {
    const w = world([approvedAction()], { email: ['refused'] })
    w.at = mel('2026-11-30T09:10:00')
    const report = await runDueActions(w.deps())
    expect(report.failed).toEqual(['act-1'])
    expect(w.providers.email.submits).toBe(1)
    expect(w.alerts.raised).toHaveLength(1)
  })
})
