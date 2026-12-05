import { describe, expect, it } from 'vitest'
import { MAX_ATTEMPTS, runDueActions } from '@/lib/ops/actions'
import { actionFromRow, rowPatch, type ActionRow } from '@/lib/ops/actions/store'
import { approvedAction, mel, world } from './harness'

/*
 * A RUN THAT ENDED AFTER ITS CLAIM (EL COMPLETION, 5 December 2026; lessons register row 72; the completion register's
 * CR6.10, "Given the execution process terminates: durable work recovered"). Every finish releases the lease
 * (rowPatch: claimed_until null), so an action still 'processing' with a lease was claimed by a run that was stopped (a
 * function timeout, a kill) before it recorded an outcome. Before this, the claim left next_attempt_at empty, and
 * neither the due list ("and(state.eq.processing,next_attempt_at.lte...)") nor claim_ops_action ("next_attempt_at <=
 * now()") could ever take that action again: it sat in 'processing' for good, and nothing said so. Now the claim makes
 * the lease's end its next attempt and counts a lapsed lease taken over as an attempt (migration 20261205130003); the
 * runner reads the provider's record first, sends at most once, and fails it with one alert once its attempts are spent.
 * The harness's claim is claim_ops_action's, so a stopped run is a claim with no finish.
 */
const MIN = 60_000

describe('a run stopped after its claim: the action is recovered, never stuck, never sent twice', () => {
  it('while its lease holds no other run takes it; when the lease lapses the next run sends it once', async () => {
    const w = world([approvedAction()])
    w.at = mel('2026-11-30T09:10:00')
    expect(await w.store.claim('act-1', w.at)).toBe(true) // the run that is stopped: a claim, no finish
    expect(w.store.get('act-1').nextAttemptAt).toBe(w.store.get('act-1').claimedUntil)

    w.at = new Date(w.at.getTime() + MIN)
    const inside = await runDueActions(w.deps())
    expect(inside.examined).toBe(0)

    w.at = new Date(w.at.getTime() + 4 * MIN)
    const after = await runDueActions(w.deps())
    expect(after.sent).toEqual(['act-1'])
    expect(w.providers.email.submits).toBe(1)
    // One attempt for the stopped run, one for the send.
    expect(w.store.get('act-1')).toMatchObject({ state: 'sent', attempts: 2, claimedUntil: null })
    expect(w.alerts.raised).toEqual([])
  })

  it('what the stopped run did send is recorded from the provider, never sent again', async () => {
    const w = world([approvedAction()])
    w.at = mel('2026-11-30T09:10:00')
    await w.store.claim('act-1', w.at)
    // The stopped run reached the provider, which accepted it, and was stopped before it wrote the answer down.
    const accepted = await w.providers.email.submit(w.store.get('act-1'))

    w.at = new Date(w.at.getTime() + 5 * MIN)
    const after = await runDueActions(w.deps())
    expect(after.sent).toEqual(['act-1'])
    expect(w.providers.email.submits).toBe(1)
    expect(w.store.get('act-1').providerMessageId).toBe(accepted.providerMessageId)
  })

  it('a run stopped every time is failed with one alert once its attempts are spent, never submitted, never taken again', async () => {
    const w = world([approvedAction()])
    w.at = mel('2026-11-30T09:10:00')
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      expect(await w.store.claim('act-1', w.at)).toBe(true)
      w.at = new Date(w.at.getTime() + 5 * MIN)
    }
    expect(w.store.get('act-1').attempts).toBe(MAX_ATTEMPTS - 1)

    const spent = await runDueActions(w.deps())
    expect(spent.failed).toEqual(['act-1'])
    expect(w.providers.email.submits).toBe(0)
    const failed = w.store.get('act-1')
    expect(failed.state).toBe('failed')
    expect(failed.reason).toMatch(/ended without recording/)
    expect(w.alerts.raised).toHaveLength(1)

    w.at = new Date(w.at.getTime() + 60 * MIN)
    const later = await runDueActions(w.deps())
    expect(later.examined).toBe(0)
    expect(w.alerts.raised).toHaveLength(1)
  })

  it('the row carries its lease to the runner, and every finish releases it', () => {
    const row: ActionRow = {
      id: 'act-9', kind: 'email_reply', channel: 'email', category: 'official', state: 'processing', audience: ['a@example.test'],
      content_sha256: 'h', provider_ref: 'd', contact_id: null, approved_by: null, approval_words: null, approved_at: null,
      approved_content_sha256: null, approved_audience_sha256: null, approved_channel: null, approval_scope: null,
      scheduled_for: null, not_after: null, series_key: null, replies_to_inbound: false, important_reason: null, attempts: 1,
      next_attempt_at: '2026-11-30T22:15:00.000Z', claimed_until: '2026-11-30T22:15:00.000Z', provider_message_id: null,
      accepted_at: null, reason: null, carries_new_claim: false, assets_cleared: false,
    }
    expect(actionFromRow(row).claimedUntil).toBe('2026-11-30T22:15:00.000Z')
    expect(rowPatch({ state: 'processing', attempts: 2, nextAttemptAt: '2026-11-30T22:20:00.000Z' }, 'retry')).toMatchObject({ claimed_until: null })
  })
})
