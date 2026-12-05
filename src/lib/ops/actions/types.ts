/**
 * ONE APPROVAL, EXECUTED BY PRODUCTION (Lawal's directive of 30 November 2026, 11:52; WINDOW 5A, Phase 2 foundation).
 *
 * Every outward action EventLinqs takes in its own name (an email, an outreach follow up, a social post, the weekly
 * What's On) is one row of the action ledger, ops_actions, with the eight states the directive names. Lawal approves
 * the exact content, audience, channel and time once; production's own every minute cron (the ledger's tick rides
 * /api/cron/platform-notify, ./run.ts) executes it at its time through the provider, and records the provider's own
 * confirmation. A Claude session, the
 * desktop app and the laptop are never in the path. These are the shapes; ./core.ts holds the decisions.
 */

/** The directive's section 4, exactly. */
export type ActionState =
  | 'draft'
  | 'awaiting_approval'
  | 'approved'
  | 'scheduled'
  | 'processing'
  | 'sent'
  | 'failed'
  | 'cancelled'

export type ActionKind = 'email_reply' | 'outreach_follow_up' | 'social_post' | 'weekly_whats_on'
export type ActionChannel = 'email' | 'instagram' | 'facebook'

/**
 * Law 55's classes. 'official' is any email, letter or message to an organiser, partner, supplier or prospect;
 * 'social' is our own post; 'transactional' a message a person triggered; 'urgent_notice' a notice to ticket holders.
 */
export type ActionCategory = 'official' | 'social' | 'transactional' | 'urgent_notice'

/** What was approved, bound to the exact words and audience by their hashes. */
export interface ActionApproval {
  readonly by: string
  readonly words: string
  readonly at: string
  readonly contentSha256: string
  readonly audienceSha256: string
  readonly channel: ActionChannel
  /** 'one' approves this action; 'standing' approves a recurring kind inside its boundary (StandingRule). */
  readonly scope: 'one' | 'standing'
}

export interface OpsAction {
  readonly id: string
  readonly kind: ActionKind
  readonly channel: ActionChannel
  readonly category: ActionCategory
  readonly state: ActionState
  /** Recipients' addresses, or the account a post goes to. */
  readonly audience: readonly string[]
  /** The hash of the content as the action holds it now. */
  readonly contentSha256: string
  readonly approval: ActionApproval | null
  /** When it is due (ISO). */
  readonly scheduledFor: string | null
  /** Relevance: never executed after this moment (ISO); a missed action past it is judged, never sent late. */
  readonly notAfter: string | null
  /** A series (the weekly What's On, one organiser's sequence): of several missed, only the newest still relevant goes. */
  readonly seriesKey: string | null
  /** Law 55 (b): a reply to an enquiry someone sent us may go on a Saturday. */
  readonly repliesToInbound: boolean
  /** Law 55 (b): a recorded important, time critical reason for a Saturday send. */
  readonly importantReason: string | null
  /** The provider's own handle for the thing to send (a Graph draft id, a social piece id). */
  readonly providerRef: string | null
  readonly contactId: string | null
  readonly attempts: number
  readonly nextAttemptAt: string | null
  /**
   * The lease a claim holds (ISO), released by every finish. Still set on a 'processing' action, it is a run that was
   * stopped after its claim, before it recorded an outcome (lessons register row 72).
   */
  readonly claimedUntil?: string | null
  readonly providerMessageId: string | null
  readonly acceptedAt: string | null
  readonly reason: string | null
  /** For a standing approval's boundary: the action carries a claim not drawn from verified facts. */
  readonly carriesNewClaim?: boolean
  /** For a standing approval's boundary: every image the action carries has a recorded lawful basis. */
  readonly assetsCleared?: boolean
}

/** The provider's confirmation that it accepted the action (accepted, never "delivered"). */
export interface ProviderAcceptance {
  readonly providerMessageId: string
  readonly acceptedAt: string
}

/** A provider fault that may pass (a 429, a 5xx, a timeout): retried with bounded backoff. */
export class ProviderUnavailable extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProviderUnavailable'
  }
}

/** A provider refusal that will not pass by itself (a 4xx on the content): failed at once, with its reason. */
export class ProviderRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProviderRefused'
  }
}

export interface ActionProvider {
  /** The provider's own record of this action, read BEFORE any submit, so an accepted action is never sent twice. */
  lookup(action: OpsAction): Promise<ProviderAcceptance | null>
  submit(action: OpsAction): Promise<ProviderAcceptance>
}

export interface ActionStore {
  /** Scheduled actions due by now, and processing actions whose retry is due. */
  due(now: Date): Promise<OpsAction[]>
  /** scheduled to processing, atomically; false when another run holds it. */
  claim(id: string, now: Date): Promise<boolean>
  /** Writes the new state and its fields, with one history line. */
  finish(id: string, patch: Partial<OpsAction> & { readonly state: ActionState }, note: string): Promise<void>
  /** The content and audience as the provider holds them NOW (the Graph draft's words, the piece's revision). */
  currentContentSha256(action: OpsAction): Promise<string>
  currentAudienceSha256(action: OpsAction): Promise<string>
}

/** Read at send time, never from the schedule's moment. */
export interface Eligibility {
  optedOut(action: OpsAction): Promise<boolean>
  repliedSince(action: OpsAction, sinceIso: string): Promise<boolean>
  consented(action: OpsAction): Promise<boolean>
}

export interface Alerts {
  raise(action: OpsAction, reason: string): Promise<void>
}

/** Production's ports only: the store, the providers, the eligibility reads, the alert and the clock. */
export interface RunnerDeps {
  readonly store: ActionStore
  readonly providers: Readonly<Record<ActionChannel, ActionProvider>>
  readonly eligibility: Eligibility
  readonly alerts: Alerts
  readonly now: () => Date
}

export interface RunReport {
  readonly examined: number
  readonly sent: readonly string[]
  readonly held: readonly string[]
  readonly retried: readonly string[]
  readonly failed: readonly string[]
  readonly cancelled: readonly string[]
  readonly refused: readonly string[]
}

/** A standing approval of a recurring kind (the weekly What's On), inside its boundary only. */
export interface StandingRule {
  readonly kind: ActionKind
  readonly channel: ActionChannel
  readonly approvedBy: string
  readonly words: string
  readonly at: string
  /** The boundary: no new claim, every asset cleared, the audience is our own account. */
  readonly ownAccount: string
}
