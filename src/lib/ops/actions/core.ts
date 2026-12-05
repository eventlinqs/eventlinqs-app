import { createHash } from 'node:crypto'
import { ProviderUnavailable, type ActionCategory, type OpsAction, type RunReport, type RunnerDeps, type StandingRule } from './types'

/**
 * THE DECISIONS OF THE ACTION LEDGER (Lawal's directive of 30 November 2026, 11:52, sections 4, 10 and 11; his seven
 * points of 12:21 through the PM's 12:22). Pure apart from the ports it is handed: production's store, the providers,
 * the eligibility reads, the alert and the clock. Nothing here reaches for the laptop, a Claude session or a browser
 * (tests/unit/ops/actions/b-laptop-independent.test.ts).
 *
 * One run, per due action, in this order: claim it; refuse it unless approved for this channel; refuse it if its words
 * or recipients changed after the approval; judge a missed one for relevance (never sent late, never a backlog); hold
 * official mail at the weekend (law 55); read eligibility at send time (opted out, replied, lawful basis); read the
 * provider's own record before any submit; submit; retry a passing fault a bounded number of times; alert once.
 */

const MINUTE = 60_000
const RETRY_DELAYS_MS = [1 * MINUTE, 5 * MINUTE, 15 * MINUTE] as const

/** The most attempts any action gets before it is failed and alerted. */
export const MAX_ATTEMPTS = 4

/** Bounded backoff for a provider fault that may pass: the wait after attempt n (1 based), or null when spent. */
export function retryDelayMs(attempt: number): number | null {
  if (attempt >= MAX_ATTEMPTS) return null
  return RETRY_DELAYS_MS[attempt - 1] ?? null
}

/** The audience's fingerprint: addresses or accounts, case and order free. */
export function audienceSha256(audience: readonly string[]): string {
  return createHash('sha256')
    .update([...audience].map((a) => a.toLowerCase()).sort().join('\n'))
    .digest('hex')
}

const MELBOURNE = 'Australia/Melbourne'
const PARTS = new Intl.DateTimeFormat('en-AU', {
  timeZone: MELBOURNE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function melbourne(at: Date): { y: number; m: number; d: number; weekday: string; hour: number; minute: number } {
  const p = Object.fromEntries(PARTS.formatToParts(at).map((x) => [x.type, x.value]))
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), weekday: String(p.weekday), hour: Number(p.hour), minute: Number(p.minute) }
}

/** The instant of a Melbourne wall time (AEST or AEDT, whichever is in force on that day). */
function melbourneWallTime(y: number, m: number, d: number, hour: number, minute: number): Date {
  const wanted = Date.UTC(y, m - 1, d, hour, minute)
  let guess = wanted - 11 * 60 * MINUTE
  for (let i = 0; i < 3; i++) {
    const p = melbourne(new Date(guess))
    const seen = Date.UTC(p.y, p.m - 1, p.d, p.hour, p.minute)
    if (seen === wanted) break
    guess -= seen - wanted
  }
  return new Date(guess)
}

/**
 * Law 55: null when the action may go at `at`; otherwise the moment it is held to, Monday 06:00 Melbourne, never dropped
 * and never sent late at night. Official mail never goes on a Sunday; on a Saturday only a reply to an enquiry someone
 * sent us, or with a recorded important reason. Social posts, transactional mail and urgent notices are untouched.
 */
export function weekendHoldUntil(category: ActionCategory, at: Date, opts: { repliesToInbound: boolean; importantReason: string | null }): Date | null {
  if (category !== 'official') return null
  const p = melbourne(at)
  const sunday = p.weekday.startsWith('Sun')
  const saturday = p.weekday.startsWith('Sat')
  if (!sunday && !saturday) return null
  if (saturday && (opts.repliesToInbound || Boolean(opts.importantReason?.trim()))) return null
  const monday = new Date(Date.UTC(p.y, p.m - 1, p.d + (sunday ? 1 : 2)))
  return melbourneWallTime(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate(), 6, 0)
}

/** A recurring action under a standing approval: scheduled inside the boundary, awaiting approval outside it. */
export function applyStandingRule(action: OpsAction, rule: StandingRule): OpsAction {
  const outside: string[] = []
  if (action.kind !== rule.kind) outside.push(`its kind is ${action.kind}, the rule's ${rule.kind}`)
  if (action.channel !== rule.channel) outside.push(`its channel is ${action.channel}, the rule's ${rule.channel}`)
  if (audienceSha256(action.audience) !== audienceSha256([rule.ownAccount])) outside.push('it goes to an audience other than our own account')
  if (action.carriesNewClaim) outside.push('it carries a claim not drawn from verified facts')
  if (action.assetsCleared !== true) outside.push('an image it carries has no recorded lawful basis')
  if (outside.length > 0) {
    return { ...action, state: 'awaiting_approval', approval: null, reason: `outside the standing rule: ${outside.join('; ')}` }
  }
  return {
    ...action,
    state: 'scheduled',
    approval: {
      by: rule.approvedBy,
      words: rule.words,
      at: rule.at,
      contentSha256: action.contentSha256,
      audienceSha256: audienceSha256(action.audience),
      channel: action.channel,
      scope: 'standing',
    },
    reason: null,
  }
}

const isRelevant = (a: OpsAction, now: Date): boolean => a.notAfter === null || now.getTime() <= Date.parse(a.notAfter)

/** Of several due actions in one series, every one but the newest still relevant: id to the newest's id. */
function supersededBy(due: readonly OpsAction[], now: Date): Map<string, string> {
  const newest = new Map<string, OpsAction>()
  for (const a of due) {
    if (!a.seriesKey || !isRelevant(a, now)) continue
    const best = newest.get(a.seriesKey)
    if (!best || Date.parse(a.scheduledFor ?? '') > Date.parse(best.scheduledFor ?? '')) newest.set(a.seriesKey, a)
  }
  const out = new Map<string, string>()
  for (const a of due) {
    const best = a.seriesKey ? newest.get(a.seriesKey) : undefined
    if (best && best.id !== a.id && isRelevant(a, now)) out.set(a.id, best.id)
  }
  return out
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** One run of the cron: every due action decided, executed at most once, recorded. */
export async function runDueActions(deps: RunnerDeps): Promise<RunReport> {
  const { store, providers, eligibility, alerts } = deps
  const now = deps.now()
  const due = [...(await store.due(now))].sort((x, y) => Date.parse(x.scheduledFor ?? '') - Date.parse(y.scheduledFor ?? ''))
  const superseded = supersededBy(due, now)
  const report = { examined: 0, sent: [] as string[], held: [] as string[], retried: [] as string[], failed: [] as string[], cancelled: [] as string[], refused: [] as string[] }

  for (const a of due) {
    if (a.state !== 'scheduled' && a.state !== 'processing') continue
    if (!(await store.claim(a.id, now))) continue
    report.examined += 1
    // A LAPSED LEASE IS A RUN STOPPED AFTER ITS CLAIM (lessons register row 72): every finish releases the lease, so a
    // 'processing' action still holding one was claimed by a run that ended (a timeout, a kill) before it recorded an
    // outcome. It counts as an attempt, as claim_ops_action counts it (migration 20261205130003); the provider's record
    // is read first below, as for every action, so what that run sent is recorded and never sent again.
    const lapsed = a.state === 'processing' && a.claimedUntil != null
    const attemptsSoFar = a.attempts + (lapsed ? 1 : 0)

    const refuse = async (reason: string) => {
      await store.finish(a.id, { state: 'awaiting_approval', reason }, `refused: ${reason}`)
      report.refused.push(a.id)
    }
    const fail = async (reason: string, alert: boolean) => {
      await store.finish(a.id, { state: 'failed', reason }, `failed: ${reason}`)
      report.failed.push(a.id)
      if (alert) await alerts.raise(a, reason)
    }
    const cancel = async (reason: string) => {
      await store.finish(a.id, { state: 'cancelled', reason }, `cancelled: ${reason}`)
      report.cancelled.push(a.id)
    }

    // Approved for exactly this: its channel, its words, its recipients (section 4; Test G).
    if (!a.approval) {
      await refuse('no approval recorded for this action')
      continue
    }
    if (a.approval.channel !== a.channel) {
      await refuse(`approved for ${a.approval.channel}, not ${a.channel}`)
      continue
    }
    // A fault that may pass, on any read or the submit: retried a bounded number of times, then failed with one alert.
    const passing = async (e: unknown) => {
      const attempts = attemptsSoFar + 1
      const wait = retryDelayMs(attempts)
      if (wait === null) {
        await store.finish(a.id, { state: 'failed', attempts, nextAttemptAt: null, reason: `${message(e)}; ${attempts} attempts, no more` }, `failed after ${attempts} attempts`)
        report.failed.push(a.id)
        await alerts.raise(a, `${message(e)}; ${attempts} attempts, no more`)
      } else {
        const next = new Date(now.getTime() + wait).toISOString()
        await store.finish(a.id, { state: 'processing', attempts, nextAttemptAt: next, reason: message(e) }, `retry ${attempts + 1} at ${next}: ${message(e)}`)
        report.retried.push(a.id)
      }
    }

    // The provider's own record FIRST: an action it already accepted (its answer lost, or sent before a restart) is
    // recorded as sent and never sent twice; a sent draft no longer exists to be read below (Test E).
    const provider = providers[a.channel]
    let prior = null
    try {
      prior = await provider.lookup(a)
    } catch (e) {
      if (e instanceof ProviderUnavailable) await passing(e)
      else await fail(`the provider's record could not be read: ${message(e)}`, true)
      continue
    }
    if (prior) {
      await store.finish(a.id, { state: 'sent', providerMessageId: prior.providerMessageId, acceptedAt: prior.acceptedAt, reason: null }, `sent: the provider already holds it (${prior.providerMessageId})`)
      report.sent.push(a.id)
      continue
    }
    // A run stopped every time it took this action is not given it again once the attempts are spent: one alert.
    if (lapsed && retryDelayMs(attemptsSoFar) === null) {
      await fail(`its run ended without recording an outcome ${attemptsSoFar} times; ${attemptsSoFar} attempts, no more`, true)
      continue
    }

    // Its words and recipients as the provider holds them NOW, against the approval's (Test G). One action's failed
    // read never stops the run's others.
    let content: string
    let audience: string
    try {
      content = await store.currentContentSha256(a)
      audience = await store.currentAudienceSha256(a)
    } catch (e) {
      if (e instanceof ProviderUnavailable) await passing(e)
      else await refuse(`its words could not be read from the provider: ${message(e)}`)
      continue
    }
    if (content !== a.approval.contentSha256) {
      await refuse('its words changed after its approval: approve the new wording')
      continue
    }
    if (audience !== a.approval.audienceSha256) {
      await refuse('its recipients changed after its approval: approve the new audience')
      continue
    }

    // A missed action is judged, never sent late; a backlog sends only its newest (section 10; Test H).
    if (!isRelevant(a, now)) {
      await fail(`missed: its time passed its relevance (not after ${a.notAfter}); a person decides whether it goes at a new time`, true)
      continue
    }
    const newer = superseded.get(a.id)
    if (newer) {
      await fail(`superseded by ${newer}, the newest of its series still relevant`, false)
      continue
    }

    // Law 55, judged at the moment it would go (Test A).
    const holdUntil = weekendHoldUntil(a.category, now, { repliesToInbound: a.repliesToInbound, importantReason: a.importantReason })
    if (holdUntil) {
      const reason = `law 55: official mail waits for Monday; held to ${holdUntil.toISOString()} (06:00 Melbourne), never dropped`
      await store.finish(a.id, { state: 'scheduled', scheduledFor: holdUntil.toISOString(), reason }, reason)
      report.held.push(a.id)
      continue
    }

    // Eligibility at send time, never at the moment it was scheduled (section 10; Test D).
    if (await eligibility.optedOut(a)) {
      await cancel('the recipient opted out')
      continue
    }
    if (await eligibility.repliedSince(a, a.approval.at)) {
      await cancel('the recipient replied after it was approved: the conversation goes on from their reply')
      continue
    }
    if (!(await eligibility.consented(a))) {
      await cancel('no lawful basis to contact the recipient now')
      continue
    }

    try {
      const accepted = await provider.submit(a)
      await store.finish(a.id, { state: 'sent', providerMessageId: accepted.providerMessageId, acceptedAt: accepted.acceptedAt, attempts: attemptsSoFar + 1, reason: null }, `sent: accepted by the provider (${accepted.providerMessageId})`)
      report.sent.push(a.id)
    } catch (e) {
      if (e instanceof ProviderUnavailable) {
        await passing(e)
      } else {
        await store.finish(a.id, { state: 'failed', attempts: attemptsSoFar + 1, nextAttemptAt: null, reason: message(e) }, `failed: ${message(e)}`)
        report.failed.push(a.id)
        await alerts.raise(a, message(e))
      }
    }
  }
  return report
}
