/**
 * What a run of the weekly digest declares about itself (automation architecture of 5 December 2026, sections 27 and
 * 30; master order items 7 and 8). Red on c7841aa6b, where every one of these answered `ok: true` alone and the run
 * ledger recorded each as the same success, so the 08:00 report could not tell a sent edition from an empty or broken one.
 */
import { describe, expect, it } from 'vitest'
import { digestRunOutcome } from '@/lib/newsletter/digest-outcome'
import { declaredOutcome } from '@/lib/ops/declared-outcome'

describe('digestRunOutcome', () => {
  it('a city written to is a send: nothing declared', () => {
    expect(digestRunOutcome([{ city: 'melbourne', sent: 1, written: 1, audience: 1, complete: true }, { city: 'geelong', skipped: 'no_events' }], false)).toBeNull()
  })
  it('a city that could not be read, claimed or recorded is PARTIAL, even beside a send', () => {
    expect(digestRunOutcome([{ city: 'melbourne', sent: 1, written: 1 }, { city: 'bendigo', skipped: 'audience_unreadable', error: 'timeout' }], false)).toBe('PARTIAL')
    expect(digestRunOutcome([{ city: 'bendigo', skipped: 'claim_unwritable', error: 'x' }], false)).toBe('PARTIAL')
    expect(digestRunOutcome([{ city: 'bendigo', sent: 1, written: 1, auditWriteFailed: 'x' }], false)).toBe('PARTIAL')
  })
  it('every edition already gone this period is NOT_DUE', () => {
    expect(digestRunOutcome([{ city: 'melbourne', skipped: 'already_sent_this_period' }, { city: 'bendigo', skipped: 'claimed_by_another_run' }], false)).toBe('NOT_DUE')
  })
  it('no audience, no nights or no picks anywhere is NO_ELIGIBLE_INPUT', () => {
    expect(digestRunOutcome([], false)).toBe('NO_ELIGIBLE_INPUT')
    expect(digestRunOutcome([{ city: 'melbourne', skipped: 'no_events', recipients: 1 }, { city: 'bendigo', skipped: 'already_sent_this_period' }], false)).toBe('NO_ELIGIBLE_INPUT')
    expect(digestRunOutcome([{ city: 'melbourne', sent: 0, written: 0, audience: 0, complete: true }], false)).toBe('NO_ELIGIBLE_INPUT')
  })
  it("an operator's dry run, test or preview declares nothing", () => {
    expect(digestRunOutcome([], true)).toBeNull()
  })
  it('the declaration is the first key of the answer, so the ledger reads it within its 500 characters', () => {
    const outcome = digestRunOutcome([], false)
    const body = JSON.stringify({ ...(outcome ? { outcome } : {}), ok: true, period: '2026-12-09', sentTotal: 0, cities: [] })
    expect(declaredOutcome(body)).toBe('NO_ELIGIBLE_INPUT')
  })
})
