import { describe, expect, it } from 'vitest'
import { applyStandingRule, runDueActions, type OpsAction, type StandingRule } from '@/lib/ops/actions'
import { hashOf, mel, world } from './harness'

/**
 * TEST F, WEEKLY DISCOVERY (Lawal's directive of 30 November 2026, section 11): "The weekly event selection and
 * approved publishing workflow run on schedule without manual founder operation." Section 7: "Previously approved
 * recurring content rules may be used without seeking repeated approval, but only within explicitly defined
 * authorization boundaries. New external claims, unapproved assets ... must be escalated."
 */
const rule: StandingRule = {
  kind: 'weekly_whats_on',
  channel: 'instagram',
  approvedBy: 'Lawal Adams',
  words: 'The weekly What\'s On may publish itself inside its rules.',
  at: mel('2026-11-30T12:00:00').toISOString(),
  ownAccount: '@eventlinqs',
}

const drawn = (over: Partial<OpsAction> = {}): OpsAction => ({
  id: 'week-49',
  kind: 'weekly_whats_on',
  channel: 'instagram',
  category: 'social',
  state: 'draft',
  audience: ['@eventlinqs'],
  contentSha256: hashOf('melbourne week of 7 December, six nights, verified facts'),
  approval: null,
  scheduledFor: mel('2026-12-07T07:00:00').toISOString(),
  notAfter: mel('2026-12-07T12:00:00').toISOString(),
  seriesKey: 'whats-on:melbourne',
  repliesToInbound: false,
  importantReason: null,
  providerRef: 'piece-week-49',
  contactId: null,
  attempts: 0,
  nextAttemptAt: null,
  providerMessageId: null,
  acceptedAt: null,
  reason: null,
  carriesNewClaim: false,
  assetsCleared: true,
  ...over,
})

describe('Test F: the weekly What\'s On publishes under its standing rule, with no founder step', () => {
  it('inside the boundary it is scheduled under the standing approval, bound to its exact content', () => {
    const a = applyStandingRule(drawn(), rule)
    expect(a.state).toBe('scheduled')
    expect(a.approval).toMatchObject({ scope: 'standing', by: 'Lawal Adams', contentSha256: a.contentSha256, audienceSha256: hashOf(['@eventlinqs']) })
  })

  it('then production publishes it at its time', async () => {
    const w = world([applyStandingRule(drawn(), rule)])
    w.at = mel('2026-12-07T07:00:00')
    const report = await runDueActions(w.deps())
    expect(report.sent).toEqual(['week-49'])
    expect(w.providers.instagram.submits).toBe(1)
  })

  it('a new claim, an uncleared image or another audience goes to Lawal instead, and nothing publishes', async () => {
    for (const over of [{ carriesNewClaim: true }, { assetsCleared: false }, { audience: ['@someone-else'] }]) {
      const a = applyStandingRule(drawn(over), rule)
      expect(a.state, JSON.stringify(over)).toBe('awaiting_approval')
      expect(a.approval).toBeNull()
      const w = world([a])
      w.at = mel('2026-12-07T07:00:00')
      await runDueActions(w.deps())
      expect(w.providers.instagram.submits).toBe(0)
    }
  })
})
