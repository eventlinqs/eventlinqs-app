import { describe, expect, it } from 'vitest'
import { runDueActions } from '@/lib/ops/actions'
import { approvedAction, hashOf, mel, submitsOf, world } from './harness'

/**
 * TEST H, MISSED SCHEDULE (Lawal's directive of 30 November 2026, section 11): "A delayed job is checked for relevance
 * and eligibility rather than blindly sending outdated content." Section 10: "A missed scheduled communication must
 * not automatically trigger a large backlog of outdated messages."
 */
describe('Test H: a missed action is judged, never sent blindly, never a backlog burst', () => {
  it('past its relevance window: not sent, failed with the reason, one alert for a person to decide', async () => {
    const w = world([approvedAction({ notAfter: mel('2026-11-30T17:00:00').toISOString() })])
    w.at = mel('2026-12-01T06:00:00')
    const report = await runDueActions(w.deps())
    expect(report.failed).toEqual(['act-1'])
    expect(w.providers.email.submits).toBe(0)
    expect(w.store.get('act-1').reason).toMatch(/missed/i)
    expect(w.alerts.raised).toHaveLength(1)
  })

  it('late but still inside its window: sent once', async () => {
    const w = world([approvedAction({ notAfter: mel('2026-12-01T12:00:00').toISOString() })])
    w.at = mel('2026-12-01T06:00:00')
    const report = await runDueActions(w.deps())
    expect(report.sent).toEqual(['act-1'])
    expect(w.providers.email.submits).toBe(1)
  })

  it('several missed posts of one series: only the newest still relevant goes, the rest are superseded', async () => {
    const posts = ['2026-12-04T07:00:00', '2026-12-05T07:00:00', '2026-12-06T07:00:00'].map((t, i) =>
      approvedAction({
        id: `post-${i + 1}`,
        kind: 'social_post',
        channel: 'facebook',
        category: 'social',
        audience: ['EventLinqs page'],
        seriesKey: 'whats-on:melbourne',
        contentSha256: hashOf(`post ${i + 1}`),
        scheduledFor: mel(t).toISOString(),
        notAfter: mel('2026-12-08T00:00:00').toISOString(),
      }),
    )
    const fixed = posts.map((p) => ({ ...p, approval: { ...p.approval!, channel: 'facebook' as const, contentSha256: p.contentSha256, audienceSha256: hashOf(p.audience) } }))
    const w = world(fixed)
    w.at = mel('2026-12-06T12:00:00')
    const report = await runDueActions(w.deps())
    expect(report.sent).toEqual(['post-3'])
    expect(submitsOf(w)).toBe(1)
    expect(w.store.get('post-1').state).toBe('failed')
    expect(w.store.get('post-1').reason).toMatch(/superseded/i)
    expect(w.store.get('post-2').state).toBe('failed')
  })
})
