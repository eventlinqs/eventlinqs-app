/**
 * LAW 55, NO OFFICIAL COMMUNICATION AT THE WEEKEND (Lawal, 28 November 2026, 22:32, LOCKED: "no official communication
 * goes out on weekends, only our social media posts ... maximum on Saturday if it's very important, but never on
 * Sunday"; 22:35: "unless very important or inquiries are responded to on Saturdays"; C:\dev\CLAUDE.md, LAW 55).
 *
 * THE ONE RULE every path of ours that writes officially to an organiser, partner, supplier, vendor or prospect asks
 * before it sends: Monday to Friday, inside that path's own hours; Saturday only for a reply to an enquiry someone sent
 * us, or with a recorded important reason; never on Sunday. A message refused here is held to Monday 06:00 in
 * Melbourne, never dropped and never sent late at night to catch up (LAW 55 (d)). It narrows law 44's sending window
 * (Monday to Saturday) to Monday to Friday. Untouched, and never asking this rule (LAW 55 (e) and (f)): social posts,
 * transactional messages a person triggered, urgent notices to ticket holders, security alerts and notices the law
 * requires, among them the confirmations of a stop, a take down or a withdrawal.
 *
 * THE OFFICIAL PATHS ARE NAMED BELOW. tests/unit/comms/law-55-every-official-send.test.ts fails when a module that
 * reaches a mail transport is neither classified for consent (src/lib/consent/send-paths.ts) nor named here, when an
 * organiser facing path is neither official here nor exempt with its reason, and when an official path reaches its
 * transport before it asks this rule.
 */

const ZONE = 'Australia/Melbourne'
const MINUTE = 60_000

/** The days official mail may go: ISO 1 Monday to 5 Friday. */
export const OFFICIAL_DAYS: readonly number[] = [1, 2, 3, 4, 5]

/** The days of a stored window that LAW 55 allows, in their order. */
export function officialDays(days: readonly number[]): number[] {
  return days.filter((d) => OFFICIAL_DAYS.includes(d))
}

export type OfficialSend = {
  /** A reply to an enquiry someone sent us (LAW 55 (b)): it may go on a Saturday. */
  readonly repliesToInbound: boolean
  /** A recorded reason it is genuinely important and time critical (LAW 55 (b)): it may go on a Saturday. */
  readonly importantReason: string | null
}

const PARTS = new Intl.DateTimeFormat('en-AU', {
  timeZone: ZONE,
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
 * Null when official mail may go at `at`; otherwise the moment it is held to, Monday 06:00 in Melbourne. Never on a
 * Sunday; on a Saturday only a reply to an enquiry, or with a recorded important reason.
 */
export function officialHoldUntil(at: Date, send: OfficialSend): Date | null {
  const p = melbourne(at)
  const sunday = p.weekday.startsWith('Sun')
  const saturday = p.weekday.startsWith('Sat')
  if (!sunday && !saturday) return null
  if (saturday && (send.repliesToInbound || Boolean(send.importantReason?.trim()))) return null
  const monday = new Date(Date.UTC(p.y, p.m - 1, p.d + (sunday ? 1 : 2)))
  return melbourneWallTime(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate(), 6, 0)
}

/** The hold in words, for a refusal or a run's log; each caller says what becomes of its own message. */
export function holdWords(until: Date): string {
  const day = new Intl.DateTimeFormat('en-AU', { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(until)
  return `law 55: no official mail at the weekend; it may go from ${day}, 06:00 in Melbourne`
}

export type OfficialPath = {
  /** Repository path, forward slashes. */
  readonly file: string
  /**
   * The text in that file where the message is first committed to leaving: the rule is asked before it. A send through
   * sendEmail is marked by its own messageType, never by the call's words: the guard every-message-has-a-declared-recipient
   * reads string contents, so a marker spelling the call would read as a call with no declared recipient.
   */
  readonly sendsAt: string
  readonly why: string
}

/** Every path of ours that writes officially to an organiser, partner, supplier, vendor or prospect. */
export const LAW_55_OFFICIAL_PATHS: readonly OfficialPath[] = [
  {
    file: 'src/lib/outreach/sender.ts',
    sendsAt: 'transport.send(',
    why: 'Every organiser letter: first letters, follow ups, permission and listing letters, lifecycle letters and answers to an enquiry.',
  },
  {
    file: 'src/lib/comms/approve-and-send.ts',
    sendsAt: '.update({ needs_lawal: false',
    why: "Lawal's Approve and Send of an answer to an organiser's enquiry: a Saturday answer goes (LAW 55 (b)), a Sunday one never.",
  },
  {
    file: 'src/lib/listings/sell-through-report.ts',
    sendsAt: "messageType: 'organiser_sell_through_report'",
    why: 'Our report to an organiser the day after their listed event, on our schedule; most events end on a weekend.',
  },
  {
    file: 'src/app/admin/(authed)/network/actions.ts',
    sendsAt: "messageType: 'founding_invitation'",
    why: 'An invitation to a prospect on the waitlist, sent when the founder presses invite.',
  },
]

/**
 * Organiser facing paths that are NOT official under LAW 55, each with the clause that leaves it alone. A new organiser
 * facing path (a consent purpose beginning organiser_) is named here or above before it can ship.
 */
export const LAW_55_ORGANISER_EXEMPT: Readonly<Record<string, string>> = {
  'src/lib/listings/organiser-live-notice.ts': 'LAW 55 (f): the moment an event the organiser listed themselves goes live; their own submission triggered it.',
  'src/lib/launch/kit-email.ts': 'LAW 55 (f): the launch kit the organiser asked for, sent when they asked.',
  'src/lib/marketplace/notify.ts': 'LAW 55 (f): a notice of their own marketplace activity (their gig, their application, a request addressed to them).',
  'src/lib/notifications/organiser-sale-notify.ts': 'LAW 55 (f): a sale on the organiser\'s own event, as it happens.',
  'src/lib/notifications/organiser-sales-digest.ts':
    "LAW 55 (f): a registered organiser's own sales, at the frequency set on their own account; service to a customer, not correspondence with a prospect.",
  'src/lib/notifications/organiser-money-notify.ts': 'LAW 55 (f): a payout, refund or dispute on the organiser\'s own money.',
  'src/lib/notifications/organiser-event-notify.ts': 'LAW 55 (f): their own event published or approved, as it happens; the answer to their own submission.',
}
