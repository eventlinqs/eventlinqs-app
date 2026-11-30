import { describe, expect, it } from 'vitest'
import { runDueActions } from '@/lib/ops/actions'
import { approvedAction, mel, world } from './harness'

/**
 * TEST D, OUTREACH FOLLOW UP (Lawal's directive of 30 November 2026, section 11): "An authorized follow-up executes at
 * the correct time, but stops when a recipient replies or opts out." Eligibility is read at send time, never from the
 * moment it was scheduled (section 10: "Consent and opt-out checks at send time").
 */
const followUp = () =>
  approvedAction({
    id: 'fu-1',
    kind: 'outreach_follow_up',
    audience: ['bookings@organiser.example.test'],
    contactId: 'contact-1',
    scheduledFor: mel('2026-12-01T06:00:00').toISOString(),
    notAfter: mel('2026-12-01T08:59:00').toISOString(),
  })

describe('Test D: a follow up goes at its time, and stops on a reply or an opt out', () => {
  it('goes at 06:00 on its day when nothing has changed', async () => {
    const w = world([followUp()])
    w.at = mel('2026-12-01T05:55:00')
    await runDueActions(w.deps())
    expect(w.providers.email.submits).toBe(0)
    w.at = mel('2026-12-01T06:00:00')
    const report = await runDueActions(w.deps())
    expect(report.sent).toEqual(['fu-1'])
  })

  it('is cancelled, not sent, when the organiser replied after it was scheduled', async () => {
    const w = world([followUp()])
    w.eligibility.repliedIds.add('fu-1')
    w.at = mel('2026-12-01T06:00:00')
    const report = await runDueActions(w.deps())
    expect(report.cancelled).toEqual(['fu-1'])
    expect(w.providers.email.submits).toBe(0)
    expect(w.store.get('fu-1')).toMatchObject({ state: 'cancelled' })
    expect(w.store.get('fu-1').reason).toMatch(/replied/i)
  })

  it('is cancelled, not sent, when the organiser opted out', async () => {
    const w = world([followUp()])
    w.eligibility.optedOutIds.add('fu-1')
    w.at = mel('2026-12-01T06:00:00')
    const report = await runDueActions(w.deps())
    expect(report.cancelled).toEqual(['fu-1'])
    expect(w.store.get('fu-1').reason).toMatch(/opted out/i)
  })

  it('is cancelled when the lawful basis to contact is gone', async () => {
    const w = world([followUp()])
    w.eligibility.noBasisIds.add('fu-1')
    w.at = mel('2026-12-01T06:00:00')
    const report = await runDueActions(w.deps())
    expect(report.cancelled).toEqual(['fu-1'])
    expect(w.providers.email.submits).toBe(0)
  })
})
