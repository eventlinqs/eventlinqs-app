import { createHash } from 'node:crypto'
import {
  ProviderRefused,
  ProviderUnavailable,
  type ActionChannel,
  type ActionProvider,
  type ActionState,
  type ActionStore,
  type Alerts,
  type Eligibility,
  type OpsAction,
  type ProviderAcceptance,
  type RunnerDeps,
} from '@/lib/ops/actions'

/**
 * THE TEST WORLD FOR THE ACTION LEDGER: production's ports only, in memory. No network, no mailbox, no social account:
 * no real external message is ever sent by these tests (Lawal's directive of 30 November 2026, section 11).
 */

export const hashOf = (value: string | readonly string[]): string =>
  createHash('sha256')
    .update(Array.isArray(value) ? [...value].map((v) => v.toLowerCase()).sort().join('\n') : String(value))
    .digest('hex')

/** Melbourne wall time to an instant. AEDT (UTC+11) runs from 4 October 2026 to 4 April 2027. */
export const mel = (local: string): Date => new Date(`${local}+11:00`)

const CONTENT = 'Hi Gordon, the reply as approved.'

/** The lease a claim takes: the store's CLAIM_SECONDS (src/lib/ops/actions/store.ts), 300. */
const LEASE_MS = 300_000

/** An action approved for its exact content and audience, scheduled. */
export function approvedAction(over: Partial<OpsAction> = {}): OpsAction {
  const audience = over.audience ?? ['gordon.price@example.test']
  const contentSha256 = over.contentSha256 ?? hashOf(CONTENT)
  const channel = over.channel ?? 'email'
  return {
    id: 'act-1',
    kind: 'email_reply',
    channel,
    category: 'official',
    state: 'scheduled',
    audience,
    contentSha256,
    approval: {
      by: 'Lawal Adams',
      words: 'Approved for Monday.',
      at: mel('2026-11-28T22:32:00').toISOString(),
      contentSha256,
      audienceSha256: hashOf(audience),
      channel,
      scope: 'one',
    },
    scheduledFor: mel('2026-11-30T09:07:00').toISOString(),
    notAfter: mel('2026-12-04T17:00:00').toISOString(),
    seriesKey: null,
    repliesToInbound: false,
    importantReason: null,
    providerRef: 'draft-1',
    contactId: null,
    attempts: 0,
    nextAttemptAt: null,
    providerMessageId: null,
    acceptedAt: null,
    reason: null,
    ...over,
  }
}

export class MemoryStore implements ActionStore {
  readonly rows = new Map<string, OpsAction>()
  readonly history: { id: string; state: ActionState; note: string }[] = []
  /** What the provider holds now, when it differs from the row (an edit after approval). */
  readonly liveContent = new Map<string, string>()
  readonly liveAudience = new Map<string, string>()

  constructor(actions: readonly OpsAction[]) {
    for (const a of actions) this.rows.set(a.id, a)
  }

  get(id: string): OpsAction {
    const a = this.rows.get(id)
    if (!a) throw new Error(`no action ${id}`)
    return a
  }

  async due(now: Date): Promise<OpsAction[]> {
    const t = now.getTime()
    return [...this.rows.values()].filter(
      (a) =>
        (a.state === 'scheduled' && a.scheduledFor !== null && Date.parse(a.scheduledFor) <= t) ||
        (a.state === 'processing' && a.nextAttemptAt !== null && Date.parse(a.nextAttemptAt) <= t),
    )
  }

  /**
   * claim_ops_action as migrations 20261205130001 and 20261205130003 define it: a scheduled action whose time has come,
   * or a processing one whose next attempt is due and whose lease has lapsed; one claim while the lease holds; the
   * lease's end is its next attempt, so a run stopped after its claim leaves it due again; a lapsed lease taken over
   * counts as an attempt. A stopped run, in a test, is a claim with no finish.
   */
  async claim(id: string, now: Date = new Date()): Promise<boolean> {
    const a = this.rows.get(id)
    if (!a) return false
    const t = now.getTime()
    const due =
      (a.state === 'scheduled' && a.scheduledFor !== null && Date.parse(a.scheduledFor) <= t) ||
      (a.state === 'processing' && a.nextAttemptAt !== null && Date.parse(a.nextAttemptAt) <= t && (a.claimedUntil == null || Date.parse(a.claimedUntil) <= t))
    if (!due || a.attempts >= 10) return false
    const until = new Date(t + LEASE_MS).toISOString()
    const lapsed = a.state === 'processing' && a.claimedUntil != null
    this.rows.set(id, { ...a, state: 'processing', claimedUntil: until, nextAttemptAt: until, attempts: a.attempts + (lapsed ? 1 : 0) })
    return true
  }

  /** As rowPatch: every finish releases the lease. */
  async finish(id: string, patch: Partial<OpsAction> & { readonly state: ActionState }, note: string): Promise<void> {
    this.rows.set(id, { ...this.get(id), ...patch, claimedUntil: null })
    this.history.push({ id, state: patch.state, note })
  }

  async currentContentSha256(a: OpsAction): Promise<string> {
    return this.liveContent.get(a.id) ?? a.contentSha256
  }

  async currentAudienceSha256(a: OpsAction): Promise<string> {
    return this.liveAudience.get(a.id) ?? hashOf(a.audience)
  }
}

type Fault = 'unavailable' | 'refused' | 'accepted-then-timeout'

/** A provider that records every submit; faults are played in order, one per submit. */
export class FakeProvider implements ActionProvider {
  readonly accepted = new Map<string, ProviderAcceptance>()
  submits = 0
  constructor(
    private readonly faults: Fault[] = [],
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async lookup(a: OpsAction): Promise<ProviderAcceptance | null> {
    return this.accepted.get(a.id) ?? null
  }

  async submit(a: OpsAction): Promise<ProviderAcceptance> {
    this.submits += 1
    const fault = this.faults.shift()
    if (fault === 'unavailable') throw new ProviderUnavailable('503 Service Unavailable')
    if (fault === 'refused') throw new ProviderRefused('400 the content was refused')
    const acceptance = { providerMessageId: `<${a.id}.${this.submits}@provider.test>`, acceptedAt: this.clock().toISOString() }
    this.accepted.set(a.id, acceptance)
    if (fault === 'accepted-then-timeout') throw new ProviderUnavailable('timeout after the provider accepted it')
    return acceptance
  }
}

export class FakeEligibility implements Eligibility {
  optedOutIds = new Set<string>()
  repliedIds = new Set<string>()
  noBasisIds = new Set<string>()
  async optedOut(a: OpsAction): Promise<boolean> {
    return this.optedOutIds.has(a.id)
  }
  async repliedSince(a: OpsAction): Promise<boolean> {
    return this.repliedIds.has(a.id)
  }
  async consented(a: OpsAction): Promise<boolean> {
    return !this.noBasisIds.has(a.id)
  }
}

export class FakeAlerts implements Alerts {
  readonly raised: { id: string; reason: string }[] = []
  async raise(a: OpsAction, reason: string): Promise<void> {
    this.raised.push({ id: a.id, reason })
  }
}

export interface World {
  readonly store: MemoryStore
  readonly providers: Record<ActionChannel, FakeProvider>
  readonly eligibility: FakeEligibility
  readonly alerts: FakeAlerts
  at: Date
  deps(): RunnerDeps
}

/** The whole world for one scenario; `at` is the clock the runner reads. */
export function world(actions: readonly OpsAction[], faults: Partial<Record<ActionChannel, Fault[]>> = {}): World {
  const w: World = {
    store: new MemoryStore(actions),
    providers: {
      email: new FakeProvider(faults.email, () => w.at),
      instagram: new FakeProvider(faults.instagram, () => w.at),
      facebook: new FakeProvider(faults.facebook, () => w.at),
    },
    eligibility: new FakeEligibility(),
    alerts: new FakeAlerts(),
    at: new Date(0),
    deps: () => ({ store: w.store, providers: w.providers, eligibility: w.eligibility, alerts: w.alerts, now: () => w.at }),
  }
  return w
}

export const submitsOf = (w: World): number => w.providers.email.submits + w.providers.instagram.submits + w.providers.facebook.submits
