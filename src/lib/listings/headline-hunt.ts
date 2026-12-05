/**
 * THE DAILY BIG EVENT HUNT'S LIST (car 44; Lawal's ruling of 4 November 2026, 15:12, through the CONTROLLER's 15:20,
 * 15:30 and 22:25b: 'every day ... it reads the What's on pages of each city's headline venues and promoters ... adds
 * any new public ticketed event with our own words and the seller's ticket link, never copying text or photos and never
 * reading Eventbrite pages'; Melbourne and Geelong first, together, then Ballarat and Bendigo; 05:00 and 15:00 Melbourne
 * time).
 *
 * A source on this list is a headline venue's OWN What's on page, registered in listing_sources like any other (its
 * robots.txt and terms quoted there, facts and links only). A night it states AT ITS OWN VENUE, found with high
 * confidence, is listed without a person, as Lawal ruled ('Make sure this is not something I'm doing daily', the
 * CONTROLLER's 15:50); a night it states anywhere else, or with any doubt, waits for a person as every other find does.
 *
 * Which venue a page speaks for is written here, by its host, because a page cannot be trusted to say so itself. The
 * category comes from the night's own words (src/lib/categories/classify.ts); a venue's usual category stands only when
 * its words give none, as a source's category does for a partner.
 */
import { classify, type GuideCategory } from '@/lib/categories/classify'
import { wallClockToIso } from './collect'
import { nightKind } from '@/lib/social/campaign'

/**
 * A HUNTED NIGHT'S CATEGORY (class O, read from production on 7 November 2026). A title naming two sides ('A vs B', 'A v B')
 * is a match, so sport, whatever the venue: the hunt took the venue's usual category when the classifier could not read a
 * title, and listed seven Melbourne United and South East Melbourne Phoenix games at John Cain Arena as Music. Otherwise
 * the classifier's reading, then the venue's usual category, as before. Two sides are a match only at a sporting venue:
 * 'Grease vs Rocky Horror Show' is a musical (read from production, 7 November 2026, 11:16). Pure.
 */
const SPORTING_VENUE = /\b(arena|stadium|ground|oval|park|racecourse)\b/i
export function huntCategory(title: string, usual: GuideCategory, venue: string): GuideCategory {
  if (SPORTING_VENUE.test(venue) && /\s(?:vs\.?|v)\s/i.test(` ${title} `)) return 'sports' as GuideCategory
  const read = classify({ title }).primary as GuideCategory | null
  if (read) return read
  // Where the classifier reads nothing, the one kind reader the posts use files a stage production its title names (a
  // Shakespeare, a players' or theatre company's show) as theatre before the venue's usual category (the PM's 04:38 of
  // 18 November 2026). A TALK is never decided from a title: 'An Evening with' heads Alastair Campbell's talk and Cat
  // Power's and Celtic Thunder's concerts alike (read on production at 06:23), so only the source's own words can say it.
  const kind = nightKind({ title, sourceTitle: title, summary: null, venueName: venue, host: venue, categorySlug: null })
  if (kind === 'theatre') return 'theatre' as GuideCategory
  return usual
}

export type HuntSource = {
  /** The register's page, by host (without www) and path start. */
  readonly host: string
  readonly citySlug: 'melbourne' | 'geelong' | 'ballarat' | 'bendigo'
  /** The venue names this page speaks for, as EventLinqs holds them (public.venues.name). */
  readonly venues: readonly string[]
  readonly usualCategory: GuideCategory
  /**
   * Other names the page's own nights give one of those venues (folded, as fold() gives them), each published at the one
   * venue it names, so one place is never made into two (the JazzLab's feed, read on production 13 November 2026, names
   * 27 Leslie Street both 'Jazzlab' and 'Bennetts Lane Jazz Club').
   */
  readonly aliases?: Readonly<Record<string, string>>
}

export const HUNT_SOURCES: readonly HuntSource[] = [
  // Melbourne (the CONTROLLER's 15:30): the arenas and the stadium on one platform (page-rules-melbourne.ts).
  { host: 'rodlaverarena.com.au', citySlug: 'melbourne', venues: ['Rod Laver Arena'], usualCategory: 'music' },
  { host: 'johncainarena.com.au', citySlug: 'melbourne', venues: ['John Cain Arena'], usualCategory: 'music' },
  { host: 'margaretcourtarena.com.au', citySlug: 'melbourne', venues: ['Margaret Court Arena'], usualCategory: 'music' },
  { host: 'aamipark.com.au', citySlug: 'melbourne', venues: ['AAMI Park'], usualCategory: 'sports' },
  // Car 44b (the CONTROLLER's 01:05 of 5 November 2026): Forum Melbourne, its own list page (page-rules-melbourne.ts).
  { host: 'forummelbourne.com.au', citySlug: 'melbourne', venues: ['Forum Melbourne'], usualCategory: 'music' },
  // Geelong (the CONTROLLER's 15:20): the stadium and the estate, both already read sources.
  { host: 'kardiniapark.vic.gov.au', citySlug: 'geelong', venues: ['GMHBA Stadium', 'Kardinia Park Precinct'], usualCategory: 'sports' },
  { host: 'adayonthegreen.com.au', citySlug: 'geelong', venues: ['Mt Duneed Estate'], usualCategory: 'music' },
  // Car 44b: Geelong Arts Centre, its event sitemap (page-rules.ts), the venue from each show's own Venue block.
  { host: 'geelongartscentre.org.au', citySlug: 'geelong', venues: ['Costa Hall', 'The Play House', 'The Story House', 'Geelong Arts Centre'], usualCategory: 'theatre' },
  // Car 44b, the rest of the 01:05 list that reads cleanly (page-rules-melbourne.ts).
  { host: 'mcg.org.au', citySlug: 'melbourne', venues: ['Melbourne Cricket Ground'], usualCategory: 'sports' },
  { host: 'palaistheatre.com.au', citySlug: 'melbourne', venues: ['Palais Theatre'], usualCategory: 'music' },
  { host: 'festivalhall.com.au', citySlug: 'melbourne', venues: ['Festival Hall'], usualCategory: 'music' },
  { host: 'melbournerecital.com.au', citySlug: 'melbourne', venues: ['Melbourne Recital Centre'], usualCategory: 'music' },
  { host: 'fedsquare.com', citySlug: 'melbourne', venues: ['Federation Square'], usualCategory: 'community' },
  // Ballarat: Her Majesty's and the Civic Hall on one page (page-rules-ballarat.ts).
  { host: 'hermaj.com', citySlug: 'ballarat', venues: ["Her Majesty's Theatre Ballarat", 'Civic Hall Ballarat'], usualCategory: 'theatre' },
]

/**
 * OWN PROGRAMME SOURCES (Lawal's 10:42 of 13 November 2026: capture 'publishes checked nights' with no person in the loop;
 * read on production at 10:45 that day: 607 upcoming nights captured and waiting for a person, none accepted by a person in
 * 7 days). A venue's own page listing its own nights, read under its own rule, publishes a new night by the hunt's rule
 * at the venues named here: only at high confidence, and every law 19 hold kept (a held reason, a start before 9 am in
 * Melbourne, a likely duplicate, a ticket link that does not reach its seller, an open canary each waits for a person).
 * Kept apart from HUNT_SOURCES, so the twice daily big event hunt reads exactly what it read before; these are read by the
 * collection run at their own pace. Each venue's name is as its own pages give it (fold() matches case and punctuation).
 */
export const OWN_PROGRAMME_SOURCES: readonly HuntSource[] = [
  { host: 'comedyrepublic.com.au', citySlug: 'melbourne', venues: ['Comedy Republic'], usualCategory: 'comedy' },
  { host: 'thecomicslounge.com.au', citySlug: 'melbourne', venues: ["The Comic's Lounge"], usualCategory: 'comedy' },
  { host: 'melbournecomedyclub.com.au', citySlug: 'melbourne', venues: ['Melbourne Comedy Club'], usualCategory: 'comedy' },
  { host: 'birdsbasement.com', citySlug: 'melbourne', venues: ["Bird's Basement"], usualCategory: 'music' },
  { host: 'memomusichall.com.au', citySlug: 'melbourne', venues: ['MEMO Music Hall'], usualCategory: 'music' },
  { host: 'cherrybar.com.au', citySlug: 'melbourne', venues: ['Cherry Bar'], usualCategory: 'music' },
  {
    host: 'thejazzlab.com.au',
    citySlug: 'melbourne',
    venues: ['The JazzLab'],
    usualCategory: 'music',
    aliases: { jazzlab: 'The JazzLab', 'bennetts lane jazz club': 'The JazzLab' },
  },
  { host: 'mjc.org.au', citySlug: 'melbourne', venues: ['The JazzLab'], usualCategory: 'music' },
  { host: 'sailorsrestgeelong.com.au', citySlug: 'geelong', venues: ['Sailors Rest'], usualCategory: 'music' },
  { host: 'geelonggallery.org.au', citySlug: 'geelong', venues: ['Geelong Gallery'], usualCategory: 'arts-community' },
]

/** The own programme entry a registered page belongs to, by its host; null for every other source. */
export function ownProgrammeFor(pageUrl: string): HuntSource | null {
  let host: string
  try {
    host = new URL(pageUrl).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
  return OWN_PROGRAMME_SOURCES.find((h) => h.host === host) ?? null
}

const MELBOURNE_HOUR = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: 'numeric', hourCycle: 'h23' })

/**
 * A START THE HUNT MAY LIST BY ITS RULE (car 44c; the CONTROLLER's 14:55 of 5 November 2026: the arenas' nights showed on
 * live at 6:30 am, 'No concert or match starts at 6 am'). A headline venue's night that starts between midnight and 9 am
 * in Melbourne is almost always a time read wrong, so it waits for a person; it is never listed by the rule.
 */
export function plausibleHuntStart(startsAt: string): boolean {
  const t = new Date(startsAt)
  if (Number.isNaN(t.getTime())) return false
  return Number(MELBOURNE_HOUR.format(t)) >= 9
}

/** One link of a hunted night's series, as event_series.booking_links holds it. */
export type HuntSeriesLink = { url: string; kind: 'tickets'; price_from_cents: number | null; price_checked_on: string | null }

/**
 * WHERE A HUNTED NIGHT IS BOOKED, AND WHETHER IT IS FREE (the PM's 07:55 of 15 November 2026: every JazzLab night read
 * "Free, Walk in" with no price ever read). Free entry, walk in, only where every link the night was read with states a
 * price of nothing (car 44c, the CONTROLLER's 14:55 (4)). A night read with NO link (a calendar feed, RFC 5545, carries no
 * price or ticket) is not free: its own page is its link, with no price claimed, so the hourly run makes it a booked night
 * (occurrence-store.ts) and never a walk in one, which the database holds free (20261021000020). Pure.
 */
export function huntBooking(
  row: { pageUrl: string; links: readonly { url: string; priceFromCents: number | null }[] },
  today: string,
): { free: boolean; links: HuntSeriesLink[] } {
  if (row.links.length === 0) return { free: false, links: [{ url: row.pageUrl, kind: 'tickets', price_from_cents: null, price_checked_on: null }] }
  const free = row.links.every((l) => l.priceFromCents === 0)
  if (free) return { free: true, links: [] }
  return {
    free: false,
    links: row.links.map((l) => ({ url: l.url, kind: 'tickets' as const, price_from_cents: l.priceFromCents, price_checked_on: l.priceFromCents === null ? null : today })),
  }
}

/** Pages a hunt run reads per site (car 44b): every site on the list fits its two daily runs; the daily collection run
 * still reads each site up to PAGE_READ_CAP. */
export const HUNT_PAGE_CAP = 40

/**
 * THE HUNT'S ORDER (car 44b): every hunt source is due at each hunt run, the one read longest ago first, so a source a
 * run's time ran out before is read first by the next instead of never (the run reads its sources one after another).
 */
export function huntOrder<S extends { hunt?: HuntSource | null; lastCheckedAt: string | null }>(sources: readonly S[]): S[] {
  const at = (s: S) => (s.lastCheckedAt === null ? -Infinity : new Date(s.lastCheckedAt).getTime())
  return sources
    .filter((s) => s.hunt)
    .sort((a, b) => at(a) - at(b))
    .map((s) => ({ ...s, lastCheckedAt: null }))
}

/** The hunt entry a registered page belongs to, by its host; null for every other source. */
export function huntFor(pageUrl: string): HuntSource | null {
  let host: string
  try {
    host = new URL(pageUrl).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
  return HUNT_SOURCES.find((h) => h.host === host) ?? null
}

/** Folded for matching: case, accents and punctuation aside, and 'Mount' read as 'Mt' (the CONTROLLER's 01:05 of 5 November
 * 2026: Mt Duneed Estate is held as 'Mt', its page states 'Mount'). */
export const fold = (s: string) =>
  s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\bmount\b/g, 'mt')

/** The reasons that still hold a hunt night for a person: a likely duplicate, a called off show, a time likely not stated,
 * and a page the register has not verified. */
export const HUNT_HOLDS = [
  'similar_listing', 'called_off_words', 'midnight_start', 'source_unverified',
  // ENGINE P0, the publication gate (LAW 19 section 4): a time not to be trusted is never published by the rule.
  'offset_mismatch', 'no_time', 'implausible_time', 'multi_day_span',
] as const

/**
 * THE CORRECTION RUN'S VERDICT ON ONE STORED NIGHT (car 46; the independent review's test 7). Against the starts the
 * night's own page states now (read by the fixed readers): 'right' when it states the stored start; 'move' when it
 * states the stored UTC clock as Melbourne's clock (the false offset fault), to that instant; else 'hold' (the series is
 * paused, never guessed). The stored night is corrected in place, so no second series is ever made beside it. Pure.
 */
export function correctionDecision(stored: string, pageStarts: ReadonlySet<string>, status: number | null): { kind: 'right' | 'move' | 'hold'; to: string | null } {
  if (status !== 200) return { kind: 'hold', to: null }
  const at = new Date(stored)
  if (pageStarts.has(at.toISOString())) return { kind: 'right', to: null }
  const to = wallClockToIso(at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate(), at.getUTCHours(), at.getUTCMinutes(), 0, 'Australia/Melbourne')
  if (to && pageStarts.has(new Date(to).toISOString())) return { kind: 'move', to: new Date(to).toISOString() }
  return { kind: 'hold', to: null }
}

/**
 * A LIKELY DUPLICATE (the CONTROLLER's 01:05 of 5 November 2026): a night EventLinqs already lists in the same city with the
 * same title (folded, Mt and Mount alike) on the same day, at any venue, whatever words its venue is given in.
 */
export function likelyDuplicate(
  night: { title: string; startsAt: string },
  known: readonly { title: string; startsAt: string; endsAt?: string | null; citySlug?: string | null }[],
  citySlug: string,
  dayOf: (iso: string) => string,
): boolean {
  const title = fold(night.title)
  const day = dayOf(night.startsAt)
  /* A known event of several days covers every day from its first to its last (the PM's 07:55 of 15 November 2026: the
     organiser's own AMCF, Fri 20 to Sun 22 Nov, was listed again as Fed Square's Saturday and Sunday nights). Days are the
     caller's calendar days, compared as YYYY-MM-DD text. */
  return known.some((k) => {
    if ((k.citySlug ?? citySlug) !== citySlug || fold(k.title) !== title) return false
    const first = dayOf(k.startsAt)
    const last = k.endsAt ? dayOf(k.endsAt) : first
    return first <= day && day <= (last < first ? first : last)
  })
}

/**
 * WHAT THE HUNT DOES WITH A NIGHT'S EXISTING CANDIDATE (car 44b; the CONTROLLER's 01:05 of 5 November 2026: 'For review ends
 * for these sources'). One the hunt's rule accepted and has not published is published. One that has waited for a person
 * since before the hunt read its page (GMHBA Stadium's four of 2 November) is decided by the rule now, when the rule accepts
 * it today at high confidence (the only way the database lets the rule decide, listing_candidates_decided_by). A night a
 * person refused, or one already published, is left.
 */
export function huntDecision(
  existing: { status: string; decided_by: string; published_series_id: string | null } | null,
  row: { decidedBy: string; confidence: string; kind: string },
): 'publish' | 'promote' | 'leave' {
  if (!existing || existing.published_series_id) return 'leave'
  if (existing.decided_by === 'partner_rule') return existing.status === 'accepted' ? 'publish' : 'leave'
  return existing.status === 'waiting' && row.decidedBy === 'partner_rule' && row.confidence === 'high' && row.kind === 'new' ? 'promote' : 'leave'
}

/** The held venue name a night's own venue words name, when it is one this page speaks for; else null. */
/**
 * NO HOLD WITHOUT ITS REASON (lessons register row 89; Lawal's 19:35 (4) and 19:42 (2) of 5 December 2026: every
 * waiting found event is held WITH its reason, its next check and its owner, never simply "held for a person"). The
 * rule's own checks that keep a high confidence new night from a rule source off the site, each as the reason the
 * database allows (listing_candidates_reasons_known): a start before 9 am in Melbourne (implausible_time), a likely
 * duplicate of a listed night (similar_listing), a venue the source's own list does not name (venue_not_known). Empty
 * when the rule would publish it. Pure.
 */
export function huntHolds(
  night: { title: string; startsAt: string; venueName: string },
  rule: HuntSource,
  known: readonly { title: string; startsAt: string; endsAt?: string | null; citySlug?: string | null }[],
  venue: string | null,
  dayOf: (iso: string) => string,
): ('implausible_time' | 'similar_listing' | 'venue_not_known')[] {
  const holds: ('implausible_time' | 'similar_listing' | 'venue_not_known')[] = []
  if (!plausibleHuntStart(night.startsAt)) holds.push('implausible_time')
  if (likelyDuplicate(night, known, rule.citySlug, dayOf)) holds.push('similar_listing')
  if ((venue ?? huntVenue(rule, night.venueName)) === null) holds.push('venue_not_known')
  return holds
}

export function huntVenue(hunt: HuntSource, venueName: string): string | null {
  const v = fold(venueName)
  const alias = hunt.aliases?.[v]
  if (alias && hunt.venues.includes(alias)) return alias
  const named = (words: string) => hunt.venues.find((name) => words === fold(name) || words.startsWith(`${fold(name)} `))
  const direct = hunt.venues.find((name) => v === fold(name) || v.startsWith(`${fold(name)} `) || (v.length > 6 && fold(name).startsWith(`${v} `)))
  if (direct) return direct
  /* A ROOM NAMED AT THE VENUE IS THE VENUE (lessons register row 89; read on production on 5 December 2026: 50 Comedy
     Republic nights stated in "Theatre at Comedy Republic" and 8 in "Bar at Comedy Republic" waited for a person with no
     reason, because only the venue's own name matched). The night's own words say where the room is: the words after the
     last " at " name one of this source's venues. Anything else is still not the venue. */
  const at = v.lastIndexOf(' at ')
  return at > 0 ? (named(v.slice(at + 4)) ?? null) : null
}
