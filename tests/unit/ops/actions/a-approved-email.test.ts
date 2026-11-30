import { describe, expect, it } from 'vitest'
import { runDueActions, weekendHoldUntil } from '@/lib/ops/actions'
import { approvedAction, mel, submitsOf, world } from './harness'

/**
 * TEST A, APPROVED EMAIL (Lawal's directive of 30 November 2026, section 11): "An email approved for Monday is scheduled
 * and submitted automatically on Monday, without the founder opening Claude Desktop or pressing Send." The Gordon email
 * of 30 November is the case: approved on Saturday for Monday 09:07, never sent because the send lived in a Claude
 * session. Here production's own run is the only actor.
 */
describe('Test A: an email approved for Monday is submitted on Monday by production alone', () => {
  it('waits before its time, then submits it once at its time and records the provider id', async () => {
    const w = world([approvedAction()])

    w.at = mel('2026-11-30T09:05:00')
    await runDueActions(w.deps())
    expect(submitsOf(w)).toBe(0)
    expect(w.store.get('act-1').state).toBe('scheduled')

    w.at = mel('2026-11-30T09:10:00')
    const report = await runDueActions(w.deps())
    expect(report.sent).toEqual(['act-1'])
    expect(w.providers.email.submits).toBe(1)
    const sent = w.store.get('act-1')
    expect(sent.state).toBe('sent')
    expect(sent.providerMessageId).toMatch(/^<act-1\./)
    expect(sent.acceptedAt).toBe(w.at.toISOString())
  })

  it('never submits it a second time on the next run', async () => {
    const w = world([approvedAction()])
    w.at = mel('2026-11-30T09:10:00')
    await runDueActions(w.deps())
    w.at = mel('2026-11-30T09:15:00')
    const again = await runDueActions(w.deps())
    expect(again.sent).toEqual([])
    expect(w.providers.email.submits).toBe(1)
  })

  it('two runs at the same moment submit it once (the claim is atomic)', async () => {
    const w = world([approvedAction()])
    w.at = mel('2026-11-30T09:10:00')
    await Promise.all([runDueActions(w.deps()), runDueActions(w.deps())])
    expect(w.providers.email.submits).toBe(1)
  })
})

describe('Law 55 at send time: official mail waits for Monday, never dropped, never sent late at night', () => {
  it('an official email due on Sunday is held to Monday 06:00 Melbourne, then sent', async () => {
    const w = world([approvedAction({ scheduledFor: mel('2026-12-06T10:00:00').toISOString(), notAfter: mel('2026-12-09T17:00:00').toISOString() })])
    w.at = mel('2026-12-06T10:00:00')
    const report = await runDueActions(w.deps())
    expect(report.held).toEqual(['act-1'])
    expect(w.providers.email.submits).toBe(0)
    const held = w.store.get('act-1')
    expect(held.state).toBe('scheduled')
    expect(held.scheduledFor).toBe(mel('2026-12-07T06:00:00').toISOString())
    expect(held.reason).toMatch(/law 55/i)

    w.at = mel('2026-12-07T06:00:00')
    await runDueActions(w.deps())
    expect(w.store.get('act-1').state).toBe('sent')
  })

  it('weekendHoldUntil: Sunday official held; Saturday cold held; Saturday reply to an enquiry, a ticket and an urgent notice go', () => {
    const sunday = mel('2026-12-06T10:00:00')
    const saturday = mel('2026-12-05T10:00:00')
    const monday0600 = mel('2026-12-07T06:00:00')
    expect(weekendHoldUntil('official', sunday, { repliesToInbound: false, importantReason: null })).toEqual(monday0600)
    expect(weekendHoldUntil('official', sunday, { repliesToInbound: true, importantReason: 'urgent' })).toEqual(monday0600)
    expect(weekendHoldUntil('official', saturday, { repliesToInbound: false, importantReason: null })).toEqual(monday0600)
    expect(weekendHoldUntil('official', saturday, { repliesToInbound: true, importantReason: null })).toBeNull()
    expect(weekendHoldUntil('official', saturday, { repliesToInbound: false, importantReason: 'the venue changed today' })).toBeNull()
    expect(weekendHoldUntil('transactional', sunday, { repliesToInbound: false, importantReason: null })).toBeNull()
    expect(weekendHoldUntil('urgent_notice', sunday, { repliesToInbound: false, importantReason: null })).toBeNull()
    expect(weekendHoldUntil('social', sunday, { repliesToInbound: false, importantReason: null })).toBeNull()
    expect(weekendHoldUntil('official', mel('2026-12-07T09:07:00'), { repliesToInbound: false, importantReason: null })).toBeNull()
  })
})
