/**
 * THE 08:00 REPORT'S SEVEN PARTS (car D, part 2; the operating model, section 10; law 25, Lawal's 11:31 of 18 November
 * 2026: "stop presenting technical abbreviations ... as the main headings in my reports"). One row per business area, in
 * law 25's order, each with what happened yesterday and what stands today, every figure read from production that
 * morning (law 14 (f)) by ./morning-report.ts. When everything works it says so and asks nothing.
 *
 * Pure: the words are built here from the counts, so a test reads every sentence. No code name (ACQ, PERM, SOC, LIST,
 * RET, TKT, SYS) appears in any line, a test is never called delivery, and every count agrees with its noun (law 22).
 */
import { shortfallWords } from '@/lib/outreach/acq-target'
import { countOf } from '@/lib/text/plural'
import type { StandingPlay } from '@/lib/outreach/standing-play'

/** Law 25's business names, in law 25's order. */
export const BUSINESS_AREAS = [
  'Organiser Marketing',
  'Event Photo Permissions',
  'Social Media Marketing',
  'Event Listings',
  'Organiser Relationships',
  'Ticketing & Revenue',
  'System Operations',
] as const
export type BusinessArea = (typeof BUSINESS_AREAS)[number]

/**
 * Which area a letter belongs to, by its play (law 24: every message has one primary category; the play carries it). An
 * organiser acquisition play is named 'ACQ-FIRST: ...'; the photo permission letters are segment A's ('Segment A: ...').
 * Anything else is null and is counted nowhere rather than guessed.
 */
export function areaOfPlay(name: string | null | undefined): 'Organiser Marketing' | 'Event Photo Permissions' | null {
  const n = (name ?? '').trim()
  if (/^ACQ-FIRST\b/i.test(n)) return 'Organiser Marketing'
  if (/^Segment A\b/i.test(n)) return 'Event Photo Permissions'
  return null
}

/**
 * THE MEASURE OF ORGANISER ACQUISITION (the organiser acquisition order of 5 December 2026, A6, on Lawal's 17:59 of that
 * day): an activated organiser is one whose own event is published and eligible, claimed or approved by them, which is
 * the CRM's acquisition state active or recurring (migration 20261030034001: verified, that is an organisation on EventLinqs
 * or a claim verified or approved, with a public night ahead; A4 adds a reply "yes" as listing permission). Counted as
 * organisers, never as events. A letter counts once the provider accepted it (its state sent).
 */
export type ActivationFacts = {
  readonly activeNow: number
  readonly activatedYesterday: number
  /** Whole days from each of yesterday's activations' first letter, the median; null when none of them had one. */
  readonly medianDaysFromFirstLetter: number | null
  readonly repliesReceived: number
  readonly unsubscribes: number
  readonly hardBounces: number
  readonly softBounces: number
  readonly complaints: number
}

/** The median of whole days, the lower middle for an even count, so it is always a day that happened. Pure. */
export function medianDays(days: readonly number[]): number | null {
  if (days.length === 0) return null
  const sorted = [...days].sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) / 2)]
}

/** The Organiser Marketing row's opening: activated organisers first (A6). Undefined when not read; null when it failed. */
export function activationWords(a: ActivationFacts | null | undefined): string {
  if (a === undefined) return ''
  if (a === null) return 'Activated organisers not known: their records could not be read. '
  const pace = a.medianDaysFromFirstLetter === null ? '' : `, ${countOf(a.medianDaysFromFirstLetter, 'day')} from first letter at the median`
  return `${countOf(a.activeNow, 'organiser')} activated (their own event published, claimed or approved), ${a.activatedYesterday} of them yesterday${pace}. `
}

/** A play whose ramp is back at its start (outreach_play_ramp, migration 20261205200001). */
export type RampAtStart = { readonly play: string; readonly overInARow: number; readonly capToday: number }

export type MorningFacts = {
  /** Each area is null when its read failed: that row says so, and never prints a calm zero. */
  readonly marketing: null | {
    readonly firstLettersSent: number
    readonly positiveReplies: number
    readonly readyToday: number
    readonly poolToday?: number | null
    readonly businessDay?: boolean
    readonly activation?: ActivationFacts | null
    /**
     * A5's reversal condition (the organiser acquisition order of 5 December 2026): each approved play whose ramp is back
     * at its start after two or more sending days in a row over the bounce or complaint line, raised to Lawal. Null when
     * the ramps could not be read.
     */
    readonly rampsAtStart?: readonly RampAtStart[] | null
    /** The standing acquisition play (src/lib/outreach/standing-play.ts, lessons row 87); null when none exists yet. */
    readonly standing?: StandingPlay | null
    /** Today's first letters queued, sending or already sent; the empty queue is judged on these (lessons row 87). */
    readonly goingToday?: number
  }
  readonly permissions: null | { readonly requestsSent: number; readonly photosReceived: number; readonly photosApproved: number; readonly requestsDueToday: number }
  readonly social: null | {
    readonly published: readonly { readonly platform: string; readonly ref: string | null }[]
    readonly scheduledToday: number
    readonly held: number
    readonly preflight?: { readonly line: string; readonly nothingCanPost: string | null } | null
    /** Yesterday's and today's posts held, withdrawn or past their slot unpublished, by name (published-check.ts notPublishedNames). */
    readonly notPublished?: readonly string[]
  }
  readonly listings: null | { readonly published: number; readonly ended: number; readonly onToday: number }
  readonly relationships: null | { readonly repliesReceived: number; readonly waitingForLawal: number }
  readonly ticketing: null | { readonly ordersConfirmed: number; readonly feeRevenueCents: number; readonly activations: number }
  readonly system: null | { readonly failures: readonly { readonly title: string; readonly recovered: boolean | null }[]; readonly unreadable: readonly string[] }
}

export type MorningRow = { readonly area: BusinessArea; readonly yesterday: string; readonly today: string }


/** Australian dollars from cents, never a fraction of a cent: '$0', '$12.50'. */
export function dollars(cents: number): string {
  const whole = Math.round(cents) / 100
  return Number.isInteger(whole) ? `$${whole}` : `$${whole.toFixed(2)}`
}

function platformName(p: string): string {
  return p === 'instagram' ? 'Instagram' : p === 'facebook' ? 'Facebook' : p
}

const UNKNOWN = { yesterday: 'Not known: its records could not be read this morning.', today: 'Not known.' }

export function morningRows(f: MorningFacts): MorningRow[] {
  return BUSINESS_AREAS.map((area) => {
    const row = rowOf(area, f)
    return row ?? { area, ...UNKNOWN }
  })
}

function rowOf(area: BusinessArea, f: MorningFacts): MorningRow | null {
  switch (area) {
    case 'Organiser Marketing':
      return f.marketing && {
        area,
        // A6: activated organisers lead; then the letters, the replies, and what came back against us.
        yesterday:
          activationWords(f.marketing.activation) +
          (f.marketing.activation
            ? `${countOf(f.marketing.firstLettersSent, 'first letter')} sent to organisers; ${countOf(f.marketing.activation.repliesReceived, 'reply', 'replies')}, ${countOf(f.marketing.positiveReplies, 'positive reply', 'positive replies')}; ${countOf(f.marketing.activation.unsubscribes, 'unsubscribe')}, ${countOf(f.marketing.activation.hardBounces, 'hard bounce')}, ${countOf(f.marketing.activation.softBounces, 'soft bounce')}, ${countOf(f.marketing.activation.complaints, 'complaint')}.`
            : `${countOf(f.marketing.firstLettersSent, 'first letter')} sent to organisers; ${countOf(f.marketing.positiveReplies, 'positive reply', 'positive replies')}.`),
        // The shortfall against law 38's ten and the pool behind it (Lawal's 09:01 of 20 November 2026, item 5).
        // The wiring stays on this one line: tests/unit/outreach/acq-target.test.ts reads it here (heavy run 47504666504).
        today: shortfallWords(f.marketing.readyToday, f.marketing.poolToday ?? null, f.marketing.businessDay ?? true) +
          emptyQueueWords(f) +
          standingPlayWords(f.marketing.standing) +
          rampWords(f.marketing.rampsAtStart),
      }
    case 'Event Photo Permissions':
      return f.permissions && {
        area,
        yesterday: `${countOf(f.permissions.requestsSent, 'photo request')} sent; ${countOf(f.permissions.photosReceived, 'photo')} received, ${f.permissions.photosApproved} now in use.`,
        today: f.permissions.requestsDueToday > 0 ? `${countOf(f.permissions.requestsDueToday, 'photo request')} due.` : 'No photo requests due.',
      }
    case 'Social Media Marketing': {
      if (!f.social) return null
      const published = f.social.published
      const byPlatform = [...new Set(published.map((p) => p.platform))].sort().map((p) => `${published.filter((x) => x.platform === p).length} on ${platformName(p)}`)
      return {
        area,
        yesterday: published.length > 0 ? `${countOf(published.length, 'post')} published (${byPlatform.join(', ')}).` : 'No posts published.',
        today:
          `${f.social.scheduledToday > 0 ? `${countOf(f.social.scheduledToday, 'post')} scheduled.` : 'No posts scheduled.'}` +
          (f.social.held > 0 ? ` ${countOf(f.social.held, 'post')} held back with ${f.social.held === 1 ? 'its reason' : 'their reasons'}.` : '') +
          // The pre-flight's one line, and only on a day with nothing that can post, that and why (AV (c) and (g)).
          (f.social.preflight ? ` Pre-flight, ${f.social.preflight.line}.` : '') +
          (f.social.preflight?.nothingCanPost ? ` Nothing can post today: ${f.social.preflight.nothingCanPost}.` : '') +
          // Each post that did not publish, by name (the PM's 22:50 of 28 November 2026, fix (c)).
          ((f.social.notPublished ?? []).length > 0 ? ` Not published: ${(f.social.notPublished ?? []).join('; ')}.` : ''),
      }
    }
    case 'Event Listings':
      return f.listings && {
        area,
        yesterday: `${countOf(f.listings.published, 'event')} published; ${countOf(f.listings.ended, 'event')} ended and left the guides.`,
        today: `${countOf(f.listings.onToday, 'event')} on today across the guides.`,
      }
    case 'Organiser Relationships':
      return f.relationships && {
        area,
        yesterday: `${countOf(f.relationships.repliesReceived, 'reply', 'replies')} from organisers.`,
        today: f.relationships.waitingForLawal > 0 ? `${countOf(f.relationships.waitingForLawal, 'reply', 'replies')} waiting for you.` : 'No replies waiting for you.',
      }
    case 'Ticketing & Revenue':
      return f.ticketing && {
        area,
        yesterday: `${countOf(f.ticketing.ordersConfirmed, 'order')} on EventLinqs ticketing; ${dollars(f.ticketing.feeRevenueCents)} in EventLinqs fees; ${countOf(f.ticketing.activations, 'organiser')} sold a first ticket.`,
        today: 'Conversion opportunities are not measured yet.',
      }
    case 'System Operations': {
      if (!f.system) return null
      const failed = f.system.failures.filter((x) => x.recovered !== true)
      const recovered = f.system.failures.filter((x) => x.recovered === true)
      return {
        area,
        yesterday:
          failed.length === 0 && recovered.length === 0
            ? 'No failures.'
            : [
                failed.length > 0 ? `Not recovered: ${failed.map((x) => x.title).join(', ')}.` : '',
                recovered.length > 0 ? `Failed and recovered by itself: ${recovered.map((x) => x.title).join(', ')}.` : '',
              ].filter(Boolean).join(' '),
        // A post that did not publish is never "Nothing needs you" (fix (c)): the automation recovered, the post did not.
        today:
          failed.length > 0
            ? `${countOf(failed.length, 'automation')} to look at; the engine page names each one.`
            : postsNotPublished(f) > 0
              ? `${countOf(postsNotPublished(f), 'post')} not published; Social Media Marketing names each.`
              : 'Nothing needs you.',
      }
    }
  }
}

/**
 * AN EMPTY QUEUE WHILE ELIGIBLE ORGANISERS WAIT IS A FAULT (lessons row 87; Lawal's 19:35 of 5 December 2026, condition
 * 7): on a business day with no first letter queued and organisers with a recorded basis not yet written in the pool,
 * the row says so as a fault and the day is never all well. Pure.
 */
export function queueEmptyWhileEligible(f: MorningFacts): number {
  const m = f.marketing
  if (!m || (m.businessDay ?? true) === false || (m.goingToday ?? m.readyToday) > 0) return 0
  return m.poolToday ?? 0
}

function emptyQueueWords(f: MorningFacts): string {
  const waiting = queueEmptyWhileEligible(f)
  return waiting > 0 ? ` A fault, not a quiet day: the queue is empty while ${countOf(waiting, 'eligible organiser')} ${waiting === 1 ? 'waits' : 'wait'}.` : ''
}

/** The standing acquisition play in the row's words; nothing while it runs. Pure. */
export function standingPlayWords(s: StandingPlay | null | undefined): string {
  if (s === undefined) return ''
  if (s === null) return ' The standing acquisition play has not been made yet: no first letters draft.'
  if (s.state === 'running' || s.state === 'made') return ''
  if (s.state === 'stopped') return ` The standing acquisition play is ${s.how}${s.reason ? ` (${s.reason})` : ''}: no first letters draft until a new standing yes.`
  return ` The standing acquisition play is not made: ${s.why}.`
}

/** A5: each ramp back at its start, named; a failed read is said, never a calm silence. Empty when none. Pure. */
export function rampWords(ramps: readonly RampAtStart[] | null | undefined): string {
  if (ramps === undefined) return ''
  if (ramps === null) return ' The sending ramps could not be read.'
  return ramps
    .map((r) => ` The sending ramp of ${r.play} is back at ${r.capToday} a day: ${r.overInARow} sending days in a row over the bounce or complaint line.`)
    .join('')
}

/** How many posts did not publish, yesterday and today (fix (c) of the PM's 22:50 of 28 November 2026). */
function postsNotPublished(f: MorningFacts): number {
  return f.social?.notPublished?.length ?? 0
}

/** Every area working and nothing waiting for Lawal: the report says so and asks nothing. Never while a post did not publish. */
export function allWell(f: MorningFacts): boolean {
  const areas = [f.marketing, f.permissions, f.social, f.listings, f.relationships, f.ticketing, f.system]
  if (areas.some((a) => a === null)) return false
  return (f.system?.failures ?? []).every((x) => x.recovered === true) && (f.relationships?.waitingForLawal ?? 0) === 0 && (f.system?.unreadable.length ?? 0) === 0 && !f.social?.preflight?.nothingCanPost && postsNotPublished(f) === 0 && (f.marketing?.rampsAtStart ?? []).length === 0 && f.marketing?.rampsAtStart !== null && queueEmptyWhileEligible(f) === 0 && standingPlayWords(f.marketing?.standing) === ''
}
