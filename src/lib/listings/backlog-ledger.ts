import type { SupabaseClient } from '@supabase/supabase-js'
import { sameEvent, sameVenue, type ListingKey } from '@/lib/events/booking-links'
import { listingWindowOrPredicate } from '@/lib/events/listing-window'
import { readEveryRow } from '@/lib/supabase/read-every-row'
import { addCuratedLinks } from './collect-accept'
import type { FoundLink } from './collect'
import { PASSED_BEFORE_REVIEW } from './collect-store'

/**
 * EVERY FOUND NIGHT HAS ITS OUTCOME, FROM THE ENGINE'S OWN RUN (Lawal's final directive of 6 December 2026, 04:26,
 * section 13: "The engine must establish an actual outcome for each record ... Every unresolved recoverable
 * responsibility must have an appropriate recovery pathway. Do not silently discard records. Do not manufacture
 * successful outcomes."; the PM's 04:40 (4)(b)). On production at 04:45 that morning, 574 of the 579 nights found by
 * 20:28 on 5 December were still waiting, and no run moved any of them; this rule, run dry on production's rows at 04:52
 * (read only), put 57 of them with a published listing of the same night, each waiting for a person.
 *
 * Every hourly listings turn, every waiting night is put in exactly one class, in this order, and the turn's row says how
 * many are in each, so every record is accounted for by the engine every hour:
 *   1. its night has started: closed, as the collection run closes it (PASSED_BEFORE_REVIEW);
 *   2. awaiting a person's check of a changed fact (changes_facts, or a time, venue or start the source changed): never
 *      closed as already listed, which would lose the change;
 *   3. ALREADY LISTED: the same night as a published, upcoming listing (the platform's own sameEvent: its venue, a start
 *      within two hours, titles alike), or, for a night that only adds links, the listed night it names at that night's
 *      own venue: its booking links are added to the listing where its source permits links (the one writer,
 *      ./collect-accept.ts), and the row is closed with the listing named, so it is never published twice and never
 *      waits for a person;
 *   4. awaiting a venue the platform knows (venue_not_known, no_venue_address);
 *   5. awaiting a category (no_category);
 *   6. awaiting a person for the reasons it carries (similar_listing and the rest);
 *   7. held with no reason: its source's next read gives it the reason (lessons register row 89).
 * Classes 2 and 4 to 7 stay waiting with their reasons; their recovery is named in the turn's words. At most CLOSED_PER_TURN
 * are closed a turn; one failing is said and never stops the rest. Nothing is ever deleted.
 */

export const CLOSED_PER_TURN = 50

export type LedgerClass =
  | 'started'
  | 'already listed'
  | 'awaiting a venue'
  | 'awaiting a category'
  | 'awaiting a changed fact checked'
  | 'awaiting a person'
  | 'held with no reason'

export const LEDGER_ORDER: readonly LedgerClass[] = ['started', 'awaiting a changed fact checked', 'already listed', 'awaiting a venue', 'awaiting a category', 'awaiting a person', 'held with no reason']

export type WaitingNight = {
  readonly id: string
  readonly sourceId: string
  readonly kind: string
  readonly eventId: string | null
  readonly title: string
  readonly startsAt: string
  readonly venueName: string
  readonly venueAddress: string | null
  readonly reasons: readonly string[]
  readonly links: readonly FoundLink[]
}

export type ListedNight = {
  readonly id: string
  readonly venueId: string | null
  readonly title: string
  readonly startsAt: string
  readonly venueName: string
  readonly venueAddress: string | null
}

const VENUE = ['venue_not_known', 'no_venue_address']
const CHANGED = ['venue_changed', 'time_changed', 'start_changed', 'date_changed']

const key = (n: { title: string; startsAt: string; venueName: string; venueAddress: string | null }, venueId: string | null = null): ListingKey => ({
  venueId,
  venueName: n.venueName,
  venueAddress: n.venueAddress,
  title: n.title,
  startsAt: n.startsAt,
})

/**
 * The listed night a waiting night is the same as, or null: a night that only adds links, the listed night it names, at
 * that night's own venue; a new night, a published listing the platform's own sameEvent finds. A night that changes a
 * listed night's facts is never one: closing it would lose the change. Pure.
 */
export function listedAs(night: WaitingNight, listed: readonly ListedNight[]): ListedNight | null {
  if (night.kind === 'adds_links' && night.eventId !== null) {
    const own = listed.find((l) => l.id === night.eventId)
    return own && sameVenue(key(night), key(own)) ? own : null
  }
  if (night.kind !== 'new') return null
  return listed.find((l) => sameEvent(key(night), key(l))) ?? null
}

/** A waiting night's one class. Pure. */
export function ledgerClassOf(night: WaitingNight, listed: readonly ListedNight[], now: Date): { readonly class: LedgerClass; readonly listing?: ListedNight } {
  if (new Date(night.startsAt).getTime() <= now.getTime()) return { class: 'started' }
  if (night.kind === 'changes_facts' || night.reasons.some((r) => CHANGED.includes(r))) return { class: 'awaiting a changed fact checked' }
  const listing = listedAs(night, listed)
  if (listing) return { class: 'already listed', listing }
  if (night.reasons.some((r) => VENUE.includes(r))) return { class: 'awaiting a venue' }
  if (night.reasons.includes('no_category')) return { class: 'awaiting a category' }
  if (night.reasons.length > 0) return { class: 'awaiting a person' }
  return { class: 'held with no reason' }
}

export interface LedgerStore {
  waiting(): Promise<WaitingNight[]>
  /** Published listings whose night has not started. */
  listed(now: Date): Promise<ListedNight[]>
  /** The sources whose terms permit their booking links to be carried. */
  linksPermitted(): Promise<ReadonlySet<string>>
  addLinks(eventId: string, links: readonly FoundLink[], at: string): Promise<number>
  /** Closes a night still waiting with its reason; false when it was no longer waiting. */
  close(id: string, because: string, at: string): Promise<boolean>
}

export type LedgerTurn = {
  readonly waiting: number
  readonly byClass: Readonly<Record<LedgerClass, number>>
  readonly closed: number
  readonly linksAdded: number
  readonly leftForNextTurn: number
  readonly failed: readonly string[]
}

export async function runBacklogLedger(store: LedgerStore, now: Date, options: { limit?: number; deadline?: number } = {}): Promise<LedgerTurn> {
  const limit = options.limit ?? CLOSED_PER_TURN
  const deadline = options.deadline ?? Infinity
  const [waiting, listed, permitted] = await Promise.all([store.waiting(), store.listed(now), store.linksPermitted()])
  const byClass = Object.fromEntries(LEDGER_ORDER.map((c) => [c, 0])) as Record<LedgerClass, number>
  const failed: string[] = []
  let closed = 0
  let linksAdded = 0
  let leftForNextTurn = 0
  const at = now.toISOString()
  for (const night of waiting) {
    const c = ledgerClassOf(night, listed, now)
    byClass[c.class] += 1
    if (c.class !== 'started' && c.class !== 'already listed') continue
    if (closed >= limit || Date.now() >= deadline) {
      leftForNextTurn += 1
      continue
    }
    try {
      if (c.class === 'started') {
        if (await store.close(night.id, PASSED_BEFORE_REVIEW, at)) closed += 1
        continue
      }
      const listing = c.listing as ListedNight
      let added = 0
      const carries = permitted.has(night.sourceId) && night.links.length > 0
      if (carries) added = await store.addLinks(listing.id, night.links, at)
      const because = `already listed (event ${listing.id}): ${
        carries ? `${added} booking link(s) added from this source` : night.links.length === 0 ? 'this source gave no booking link' : 'its source does not permit its links to be carried'
      }`
      if (await store.close(night.id, because, at)) {
        closed += 1
        linksAdded += added
      }
    } catch (error) {
      failed.push(`${night.id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return { waiting: waiting.length, byClass, closed, linksAdded, leftForNextTurn, failed }
}

/** The turn in words, each class with its count and its recovery, for the hourly turn's row. Pure. */
export function ledgerWords(t: LedgerTurn): string {
  const recovery: Record<LedgerClass, string> = {
    started: 'closed as passed',
    'already listed': 'closed with its listing named, its links carried where permitted',
    'awaiting a venue': 'until its venue is one the platform knows',
    'awaiting a category': 'until a category comes from its words or its source',
    'awaiting a changed fact checked': 'for a person to check the change',
    'awaiting a person': 'for a person, its reasons on the row',
    'held with no reason': "its source's next read gives its reason",
  }
  const parts = LEDGER_ORDER.filter((c) => t.byClass[c] > 0).map((c) => `${t.byClass[c]} ${c} (${recovery[c]})`)
  return (
    `${t.waiting} waiting, each once: ${parts.join('; ') || 'none'}; ${t.closed} closed this turn, ${t.linksAdded} link(s) carried` +
    (t.leftForNextTurn > 0 ? `; ${t.leftForNextTurn} for the next turn` : '') +
    (t.failed.length > 0 ? `; ${t.failed.length} failed: ${t.failed.slice(0, 3).join(' | ')}` : '')
  )
}

type Db = SupabaseClient

export function ledgerStore(db: Db): LedgerStore {
  return {
    async waiting() {
      const rows = await readEveryRow<{ id: string; source_id: string; kind: string; event_id: string | null; title: string; starts_at: string; venue_name: string; venue_address: string | null; reasons: string[] | null; links: unknown }>(
        'the waiting found nights',
        (from, to) =>
          db
            .from('listing_candidates')
            .select('id, source_id, kind, event_id, title, starts_at, venue_name, venue_address, reasons, links')
            .eq('status', 'waiting')
            .order('id')
            .range(from, to),
      )
      return rows.map((r) => ({
        id: r.id,
        sourceId: r.source_id,
        kind: r.kind,
        eventId: r.event_id,
        title: r.title,
        startsAt: r.starts_at,
        venueName: r.venue_name,
        venueAddress: r.venue_address,
        reasons: r.reasons ?? [],
        links: Array.isArray(r.links) ? (r.links as FoundLink[]) : [],
      }))
    },
    async listed(now) {
      const rows = await readEveryRow<{ id: string; title: string; start_date: string; venue_id: string | null; venues: { name: string; address: string | null } | { name: string; address: string | null }[] | null }>('the published upcoming listings', (from, to) =>
        db
          .from('events')
          .select('id, title, start_date, venue_id, venues(name, address)')
          .eq('status', 'published')
          // Listed until it has ENDED, never only until it starts (the founder's ruling of 16 August 2026, published
          // means visible; the guard no-display-time-exclusion): a night begun and not ended is still the listed night.
          .or(listingWindowOrPredicate(now))
          .order('id')
          .range(from, to),
      )
      return rows.flatMap((r) => {
        const v = Array.isArray(r.venues) ? r.venues[0] : r.venues
        return v ? [{ id: r.id, venueId: r.venue_id, title: r.title, startsAt: r.start_date, venueName: v.name, venueAddress: v.address ?? null }] : []
      })
    },
    async linksPermitted() {
      const { data, error } = await db.from('listing_sources').select('id').eq('permits_links', true)
      if (error) throw new Error(`the sources' link terms could not be read: ${error.message}`)
      return new Set((data ?? []).map((s) => s.id as string))
    },
    addLinks(eventId, links, at) {
      return addCuratedLinks(db, eventId, links, at)
    },
    async close(id, because, at) {
      const { data, error } = await db
        .from('listing_candidates')
        .update({ status: 'refused', refused_because: because.slice(0, 500), reviewed_at: at })
        .eq('id', id)
        .eq('status', 'waiting')
        .select('id')
      if (error) throw new Error(error.message)
      return (data ?? []).length > 0
    },
  }
}
