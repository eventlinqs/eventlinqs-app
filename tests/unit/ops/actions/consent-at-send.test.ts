import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseEligibility } from '@/lib/ops/actions/store'
import { approvedAction } from './harness'

/**
 * CONSENT AT SEND TIME, FOR AN OUTREACH ACTION (Lawal's directive of 30 November 2026, 11:52, section 10: "Consent and
 * opt-out checks at send time"; and his 21:49: "Suppress historical prospects from new marketing campaigns unless they
 * independently opt into the new campaign or there is another valid, documented basis for contacting them").
 *
 * An outreach letter goes only while the database's own contact policy, outreach_contact_refusal, has no refusal for
 * its contact at the moment it would go: no lawful basis, a stop, a bounce, a no, a reply, or a historical prospect of
 * the closed campaign. The same function guards every outreach touch (outreach_touch_is_lawful), so the ledger and the
 * outreach engine judge one rule. A reply answers someone who wrote to us and is never judged by it. No database here:
 * the client is a fake that records each call.
 */
type RpcCall = { fn: string; args: unknown }

function fakeDb(answer: { data: unknown; error: { message: string } | null }) {
  const calls: RpcCall[] = []
  const db = {
    rpc: async (fn: string, args: unknown) => {
      calls.push({ fn, args })
      return answer
    },
  } as unknown as SupabaseClient
  return { db, calls }
}

const LEGACY = 'a historical prospect of the closed campaign (Lawal 30 Nov 2026 21:49): no new marketing without an opt in or a documented basis'

describe('consent at send time for an outreach action', () => {
  it('refuses an outreach follow up whose contact the policy refuses (a historical prospect of the closed campaign)', async () => {
    const { db, calls } = fakeDb({ data: LEGACY, error: null })
    const ok = await supabaseEligibility(db).consented(approvedAction({ kind: 'outreach_follow_up', contactId: 'contact-1' }))
    expect(ok).toBe(false)
    expect(calls).toEqual([{ fn: 'outreach_contact_refusal', args: { p_contact: 'contact-1' } }])
  })

  it('lets an outreach follow up go when the policy has no refusal for its contact', async () => {
    const { db } = fakeDb({ data: null, error: null })
    expect(await supabaseEligibility(db).consented(approvedAction({ kind: 'outreach_follow_up', contactId: 'contact-2' }))).toBe(true)
  })

  it('refuses an outreach follow up that names no contact: there is nobody to judge, so nothing goes', async () => {
    const { db, calls } = fakeDb({ data: null, error: null })
    expect(await supabaseEligibility(db).consented(approvedAction({ kind: 'outreach_follow_up', contactId: null }))).toBe(false)
    expect(calls).toEqual([])
  })

  it('never judges a reply to someone who wrote to us by the outreach policy', async () => {
    const { db, calls } = fakeDb({ data: LEGACY, error: null })
    expect(await supabaseEligibility(db).consented(approvedAction({ kind: 'email_reply', contactId: 'contact-1' }))).toBe(true)
    expect(calls).toEqual([])
  })

  it('fails closed when the policy cannot be read: the run raises, nothing is sent', async () => {
    const { db } = fakeDb({ data: null, error: { message: 'connection reset' } })
    await expect(supabaseEligibility(db).consented(approvedAction({ kind: 'outreach_follow_up', contactId: 'contact-3' }))).rejects.toThrow(/outreach_contact_refusal could not be read/)
  })
})
