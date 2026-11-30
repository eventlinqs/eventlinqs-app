import { describe, expect, it } from 'vitest'
import { runDueActions } from '@/lib/ops/actions'
import { approvedAction, hashOf, mel, world } from './harness'

/**
 * TEST G, AUTHORISATION (Lawal's directive of 30 November 2026, section 11): "An unapproved or materially modified
 * communication is not sent." Section 4: "Approval must be traceable to the exact content and intended audience."
 * The content and audience are read from the provider at send time, so an edit made after the approval is caught.
 */
describe('Test G: nothing unapproved or changed after its approval is sent', () => {
  it('an action with no approval is not sent and goes to awaiting approval', async () => {
    const w = world([approvedAction({ approval: null })])
    w.at = mel('2026-11-30T09:10:00')
    const report = await runDueActions(w.deps())
    expect(report.refused).toEqual(['act-1'])
    expect(w.providers.email.submits).toBe(0)
    expect(w.store.get('act-1')).toMatchObject({ state: 'awaiting_approval' })
  })

  it('words changed after the approval: not sent, back to awaiting approval, with the reason', async () => {
    const w = world([approvedAction()])
    w.store.liveContent.set('act-1', hashOf('Hi Gordon, a different offer.'))
    w.at = mel('2026-11-30T09:10:00')
    const report = await runDueActions(w.deps())
    expect(report.refused).toEqual(['act-1'])
    expect(w.providers.email.submits).toBe(0)
    expect(w.store.get('act-1').state).toBe('awaiting_approval')
    expect(w.store.get('act-1').reason).toMatch(/changed after/i)
  })

  it('recipients changed after the approval: not sent', async () => {
    const w = world([approvedAction()])
    w.store.liveAudience.set('act-1', hashOf(['someone.else@example.test']))
    w.at = mel('2026-11-30T09:10:00')
    const report = await runDueActions(w.deps())
    expect(report.refused).toEqual(['act-1'])
    expect(w.providers.email.submits).toBe(0)
  })

  it('a cancelled action is never sent, even when its time comes', async () => {
    const w = world([approvedAction({ state: 'cancelled', reason: 'withdrawn by Lawal' })])
    w.at = mel('2026-11-30T09:10:00')
    await runDueActions(w.deps())
    expect(w.providers.email.submits).toBe(0)
    expect(w.store.get('act-1').state).toBe('cancelled')
  })
})
