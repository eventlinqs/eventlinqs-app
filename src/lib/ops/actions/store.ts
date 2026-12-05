import type { SupabaseClient } from '@supabase/supabase-js'
import { ProviderRefused, type ActionChannel, type ActionProvider, type ActionState, type ActionStore, type Alerts, type Eligibility, type OpsAction } from './types'
import { audienceSha256 } from './core'

/**
 * THE ACTION LEDGER ON PRODUCTION (migration 20261205130001_the_action_ledger.sql). The store the cron's run reads and
 * writes: due rows, the atomic claim (claim_ops_action, a row lock), and each finish, whose change of state the
 * database records itself in ops_action_events. The client is untyped for the three new tables until the migration is
 * applied and the types are generated from production (the types-drift guard), as src/lib/seo/discovery-threshold.ts
 * does for its own table.
 */

type Db = SupabaseClient

export interface ActionRow {
  id: string
  kind: OpsAction['kind']
  channel: ActionChannel
  category: OpsAction['category']
  state: ActionState
  audience: string[]
  content_sha256: string
  provider_ref: string
  contact_id: string | null
  approved_by: string | null
  approval_words: string | null
  approved_at: string | null
  approved_content_sha256: string | null
  approved_audience_sha256: string | null
  approved_channel: ActionChannel | null
  approval_scope: 'one' | 'standing' | null
  scheduled_for: string | null
  not_after: string | null
  series_key: string | null
  replies_to_inbound: boolean
  important_reason: string | null
  attempts: number
  next_attempt_at: string | null
  claimed_until: string | null
  provider_message_id: string | null
  accepted_at: string | null
  reason: string | null
  carries_new_claim: boolean
  assets_cleared: boolean
}

/** A row as the decisions read it. Pure. */
export function actionFromRow(r: ActionRow): OpsAction {
  const approved = r.approved_at && r.approved_by && r.approval_words && r.approved_content_sha256 && r.approved_audience_sha256 && r.approved_channel && r.approval_scope
  return {
    id: r.id,
    kind: r.kind,
    channel: r.channel,
    category: r.category,
    state: r.state,
    audience: r.audience,
    contentSha256: r.content_sha256,
    approval: approved
      ? {
          by: r.approved_by!,
          words: r.approval_words!,
          at: r.approved_at!,
          contentSha256: r.approved_content_sha256!,
          audienceSha256: r.approved_audience_sha256!,
          channel: r.approved_channel!,
          scope: r.approval_scope!,
        }
      : null,
    scheduledFor: r.scheduled_for,
    notAfter: r.not_after,
    seriesKey: r.series_key,
    repliesToInbound: r.replies_to_inbound,
    importantReason: r.important_reason,
    providerRef: r.provider_ref,
    contactId: r.contact_id,
    attempts: r.attempts,
    nextAttemptAt: r.next_attempt_at,
    claimedUntil: r.claimed_until,
    providerMessageId: r.provider_message_id,
    acceptedAt: r.accepted_at,
    reason: r.reason,
    carriesNewClaim: r.carries_new_claim,
    assetsCleared: r.assets_cleared,
  }
}

/** The columns a finish writes; the lease is always released. Pure. */
export function rowPatch(patch: Partial<OpsAction> & { readonly state: ActionState }, note: string): Record<string, unknown> {
  const out: Record<string, unknown> = { state: patch.state, claimed_until: null, reason: patch.reason === undefined ? note : patch.reason }
  if (patch.scheduledFor !== undefined) out.scheduled_for = patch.scheduledFor
  if (patch.attempts !== undefined) out.attempts = patch.attempts
  if (patch.nextAttemptAt !== undefined) out.next_attempt_at = patch.nextAttemptAt
  if (patch.providerMessageId !== undefined) out.provider_message_id = patch.providerMessageId
  if (patch.acceptedAt !== undefined) out.accepted_at = patch.acceptedAt
  return out
}

/** How the content and recipients the provider holds NOW are read, per channel (Phase 3 wires each). */
export interface LiveReaders {
  content(action: OpsAction): Promise<string>
  audience(action: OpsAction): Promise<readonly string[]>
}

const CLAIM_SECONDS = 300
const BATCH = 25

export function supabaseActionStore(db: Db, live: LiveReaders): ActionStore {
  const table = () => db.from('ops_actions' as never)
  return {
    async due(now: Date) {
      const at = now.toISOString()
      const { data, error } = await table()
        .select('*')
        .or(`and(state.eq.scheduled,scheduled_for.lte.${at}),and(state.eq.processing,next_attempt_at.lte.${at})`)
        .order('scheduled_for', { ascending: true })
        .limit(BATCH)
      if (error) throw new Error(`ops_actions could not be read: ${error.message}`)
      return ((data ?? []) as unknown as ActionRow[]).map(actionFromRow)
    },
    async claim(id: string) {
      const { data, error } = await db.rpc('claim_ops_action' as never, { p_id: id, p_seconds: CLAIM_SECONDS } as never)
      if (error) throw new Error(`the claim of ${id} failed: ${error.message}`)
      return data === true
    },
    async finish(id, patch, note) {
      const { error } = await table()
        .update(rowPatch(patch, note) as never)
        .eq('id', id)
      if (error) throw new Error(`the action ${id} could not be recorded as ${patch.state}: ${error.message}`)
    },
    async currentContentSha256(action) {
      return live.content(action)
    },
    async currentAudienceSha256(action) {
      return audienceSha256(await live.audience(action))
    },
  }
}

/** Phase 2 fails closed: no channel is wired until Phase 3 wires it with its own read before resend. */
export function unwiredProvider(channel: ActionChannel): ActionProvider {
  const why = `the ${channel} executor is not wired yet (Phase 3); nothing is sent`
  return {
    async lookup() {
      return null
    },
    async submit() {
      throw new ProviderRefused(why)
    },
  }
}

/** One reader per channel: an action's words and recipients are read by the executor that would send it. */
export function readersByChannel(byChannel: Readonly<Record<ActionChannel, LiveReaders>>): LiveReaders {
  return {
    content: (action) => byChannel[action.channel].content(action),
    audience: (action) => byChannel[action.channel].audience(action),
  }
}

/** Until Phase 3 wires each channel's reader, the live content is unreadable, so nothing clears the approval check. */
export const UNWIRED_READERS: LiveReaders = {
  async content(action) {
    return `unread:${action.id}`
  },
  async audience() {
    return []
  },
}

/** Eligibility on production: opted out of outreach, replied since the approval (outreach_replies), lawful basis. */
export function supabaseEligibility(db: Db): Eligibility {
  return {
    async optedOut(action) {
      if (action.audience.length === 0) return false
      const { data, error } = await db.from('outreach_unsubscribes').select('email').in('email', action.audience.map((a) => a.toLowerCase()))
      if (error) throw new Error(`outreach_unsubscribes could not be read: ${error.message}`)
      return (data ?? []).length > 0
    },
    async repliedSince(action, sinceIso) {
      if (!action.contactId) return false
      const { data, error } = await db.from('outreach_replies').select('id').eq('contact_id', action.contactId).gt('received_at', sinceIso).limit(1)
      if (error) throw new Error(`outreach_replies could not be read: ${error.message}`)
      return (data ?? []).length > 0
    },
    async consented(action) {
      // An outreach letter goes only while the database's own contact policy has no refusal for its contact at the
      // moment it would go: no lawful basis, a stop, a bounce, a no, a reply, or a historical prospect of the campaign
      // Lawal closed on 30 November 2026 at 21:49 (outreach_legacy_marks). The same function guards every outreach
      // touch (outreach_touch_is_lawful), so both paths judge one rule. A reply answers someone who wrote to us; a post
      // and a notice to ticket holders have no prospect to judge.
      if (action.kind !== 'outreach_follow_up') return true
      if (!action.contactId) return false
      const { data, error } = await db.rpc('outreach_contact_refusal', { p_contact: action.contactId })
      if (error) throw new Error(`outreach_contact_refusal could not be read: ${error.message}`)
      return data === null
    },
  }
}

/** One alert per failed action, to the ops inbox, through the platform's own alert path (Phase 3 wires the mail). */
export function consoleAlerts(): Alerts {
  return {
    async raise(action, reason) {
      console.error(`[ops-actions] ALERT ${action.kind} ${action.id}: ${reason}`)
    },
  }
}
