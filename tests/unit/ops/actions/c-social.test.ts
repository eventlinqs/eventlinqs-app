import { describe, expect, it } from 'vitest'
import { runDueActions } from '@/lib/ops/actions'
import { approvedAction, hashOf, mel, world } from './harness'

/**
 * TEST C, SOCIAL PUBLISHING (Lawal's directive of 30 November 2026, section 11): "An approved social post publishes
 * through the supported channel and records the provider result." Social posts are not official communication
 * (law 55 (e)): they run every day, Sunday included.
 */
const post = (over = {}) =>
  approvedAction({
    id: 'post-1',
    kind: 'social_post',
    channel: 'instagram',
    category: 'social',
    audience: ['@eventlinqs'],
    contentSha256: hashOf('slide set r3'),
    providerRef: 'piece-1',
    scheduledFor: mel('2026-12-06T19:30:00').toISOString(),
    notAfter: mel('2026-12-06T22:00:00').toISOString(),
    ...over,
  })

describe('Test C: an approved social post publishes through its channel, provider result recorded', () => {
  it('publishes on a Sunday evening through the Instagram provider only, and records its post reference', async () => {
    const a = post()
    const w = world([{ ...a, approval: { ...a.approval!, channel: 'instagram', audienceSha256: hashOf(a.audience), contentSha256: a.contentSha256 } }])
    w.at = mel('2026-12-06T19:30:00')
    const report = await runDueActions(w.deps())
    expect(report.sent).toEqual(['post-1'])
    expect(w.providers.instagram.submits).toBe(1)
    expect(w.providers.facebook.submits).toBe(0)
    expect(w.providers.email.submits).toBe(0)
    const done = w.store.get('post-1')
    expect(done.state).toBe('sent')
    expect(done.providerMessageId).toBeTruthy()
    expect(w.store.history.at(-1)).toMatchObject({ id: 'post-1', state: 'sent' })
  })

  it('an approval for Facebook does not publish on Instagram', async () => {
    const a = post()
    const w = world([{ ...a, approval: { ...a.approval!, channel: 'facebook', audienceSha256: hashOf(a.audience), contentSha256: a.contentSha256 } }])
    w.at = mel('2026-12-06T19:30:00')
    const report = await runDueActions(w.deps())
    expect(report.refused).toEqual(['post-1'])
    expect(w.providers.instagram.submits).toBe(0)
  })
})
