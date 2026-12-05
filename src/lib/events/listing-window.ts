import { PLATFORM_TIME_ZONE } from '@/lib/dates/event-time'

/**
 * WHEN AN EVENT STOPS BEING LISTED. One definition, used by every discovery
 * surface.
 *
 * THE DEFECT THIS REPLACES. Every listing query filtered `start_date >= now`,
 * so an event dropped off the platform THE MOMENT IT STARTED. A gig at 09:00
 * was invisible by 09:01, on the day it was on, which is the single day it
 * matters most. The founder's own event on 16 August 2026 vanished exactly this
 * way, and the missing-cover filter was blamed for it for a while, which is why
 * the audit that produced this file went looking at every exclusion rather than
 * the first one somebody noticed.
 *
 * THE RULE (founder ruling, 16 August 2026). Discovery shows an event until it
 * has ACTUALLY ENDED, not until it has started.
 *
 *   - `end_date` present: listed while `end_date >= now`.
 *   - `end_date` null: listed until the end of the calendar day of `start_date`
 *     IN THE EVENT'S OWN TIME ZONE, never the server's. A 09:00 event stays
 *     listed all day and drops overnight.
 *
 * `end_date` is deliberately NOT made mandatory at publish: that would strand
 * every existing event that has none.
 *
 * WHY THE SQL PREDICATE IS SHAPED THE WAY IT IS. The obvious implementation is
 * to over-fetch and then filter precisely in JavaScript. That is wrong here, and
 * not for a subtle reason: these queries are PAGINATED. Dropping rows after the
 * database has already chosen the page leaves a ragged 21-row page and the three
 * dropped events are never pulled forward from page 2, so a filter meant to stop
 * events disappearing would itself make events disappear.
 *
 * So the whole rule is expressed in SQL. The trick that makes it expressible is
 * this equivalence: for an event with no `end_date`,
 *
 *     end-of-local-calendar-day(start_date) >= now
 *       <=>  start_date >= start-of-today-in-that-same-zone
 *
 * which is a plain column comparison once the boundary instant is computed per
 * zone in JavaScript. The zones are enumerated, one `or` branch each.
 *
 * AN UNKNOWN ZONE IS NEVER DROPPED. Enumerating zones would normally introduce
 * exactly the failure this work exists to close: add an eighth zone, and its
 * events vanish with nothing to say so. The final branch therefore catches every
 * row whose zone is null or is not in the list and judges it by the PLATFORM
 * zone instead. Every supported zone is Australian, spanning UTC+8 to UTC+11, so
 * the worst case for an unrecognised zone is a boundary at most three hours out,
 * and the error is always in the direction of showing the event for longer.
 * Nothing is ever hidden by a zone this file has not heard of.
 */

/**
 * The zones `events.timezone` actually carries. `src/lib/dates/event-time.ts`
 * records these as verified on TEST (363 of 363 published events, seven zones).
 * A zone missing from this list still lists correctly, via the fallback branch
 * below; the list only buys exactness, never visibility.
 */
export const SUPPORTED_EVENT_ZONES = [
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Brisbane',
  'Australia/Perth',
  'Australia/Adelaide',
  'Australia/Darwin',
  'Australia/Hobart',
] as const

/**
 * The UTC offset of `zone` at `date`, in milliseconds.
 *
 * Intl is the only timezone database in the runtime, so the offset is recovered
 * by formatting the instant in the target zone and reading the wall-clock back
 * as though it were UTC. The difference is the offset.
 */
function zoneOffsetMs(date: Date, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date)

  const at: Record<string, string> = {}
  for (const p of parts) at[p.type] = p.value

  const asIfUtc = Date.UTC(
    Number(at.year),
    Number(at.month) - 1,
    Number(at.day),
    // Intl emits hour 24 for midnight under hour12:false in some engines.
    Number(at.hour) % 24,
    Number(at.minute),
    Number(at.second),
  )
  return asIfUtc - date.getTime()
}

/** The local calendar date in `zone` at `date`, as [year, month, day]. */
function localDateParts(date: Date, zone: string): [number, number, number] {
  // en-CA renders ISO-ordered YYYY-MM-DD, which needs no parsing guesswork.
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(date)
    .split('-')
    .map(Number)
  return [y, m, d]
}

/**
 * The UTC instant at which the given local wall-clock midnight occurs.
 *
 * The offset is resolved twice because the first guess is taken at the wrong
 * instant whenever the boundary sits across a DST transition: the offset that
 * applies at UTC midnight is not necessarily the one that applies at local
 * midnight. Re-reading the offset at the corrected instant settles it.
 */
function localMidnightUtc(year: number, month: number, day: number, zone: string): Date {
  const naive = Date.UTC(year, month - 1, day, 0, 0, 0, 0)
  const firstGuess = naive - zoneOffsetMs(new Date(naive), zone)
  const settled = naive - zoneOffsetMs(new Date(firstGuess), zone)
  return new Date(settled)
}

/**
 * Start of the local calendar day `offsetDays` from the day containing `date`,
 * in `zone`, as a UTC instant.
 *
 * Every date window on the platform is built from this one function rather than
 * from `setHours`, which uses the SERVER's zone. On Vercel the server runs UTC,
 * so a `setHours(0,0,0,0)` boundary put an Australian evening event in the wrong
 * day. Each boundary is resolved through localMidnightUtc independently, so a
 * window that spans a daylight-saving change is still correct at both ends.
 */
export function startOfLocalDayUtcOffset(date: Date, zone: string, offsetDays: number): Date {
  const [y, m, d] = localDateParts(date, zone)
  // Date.UTC normalises a day overflow (32 January, day 0, etc), so month-end
  // and year-end need no special case.
  return localMidnightUtc(y, m, d + offsetDays, zone)
}

/** Start of the calendar day containing `now`, in `zone`, as a UTC instant. */
export function startOfLocalDayUtc(now: Date, zone: string): Date {
  return startOfLocalDayUtcOffset(now, zone, 0)
}

/** Today and tomorrow in `zone`, start of today to the last instant of tomorrow, inclusive: the city page's rail (D5). */
export function todayAndTomorrowWindow(now: Date, zone: string): { from: Date; to: Date } {
  return { from: startOfLocalDayUtcOffset(now, zone, 0), to: new Date(startOfLocalDayUtcOffset(now, zone, 2).getTime() - 1) }
}

/** End of the calendar day containing `date`, in `zone`, as a UTC instant. */
export function endOfLocalDayUtc(date: Date, zone: string): Date {
  return startOfLocalDayUtcOffset(date, zone, 1)
}

/**
 * Day of the week (0 Sunday to 6 Saturday) of the calendar day containing
 * `date`, IN `zone`. `Date.prototype.getDay()` answers for the server's zone,
 * which is how a weekend window came to start on the wrong day.
 */
export function localDayOfWeek(date: Date, zone: string): number {
  const [y, m, d] = localDateParts(date, zone)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

/**
 * Hour of the day (0 to 23) at `date`, IN `zone`.
 *
 * The companion to `localDayOfWeek`, and it exists for the same reason:
 * `Date.prototype.getHours()` answers for the SERVER's zone, which on Vercel is
 * UTC. Anything deciding whether it is "tonight" in Australia from that number
 * is eight to eleven hours out, which is enough to call Saturday 20:00 in
 * Melbourne a daytime pick (close-out: the /api/home/surprise label).
 *
 * `hourCycle: 'h23'` is set explicitly because en-AU formats midnight as "24"
 * under the default h12-derived cycle, and a 24 read as a number is a silent
 * off-by-one at exactly the boundary this function exists to get right.
 */
export function localHourOfDay(date: Date, zone: string): number {
  const hour = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(date)
  return Number(hour)
}

/**
 * The upcoming weekend, Friday 00:00 to the last instant of Sunday, in `zone`.
 * On a Friday, Saturday or Sunday the weekend already under way is the one
 * meant, so it steps back to that Friday rather than jumping forward a week.
 *
 * FRIDAY TO SUNDAY since 2 November 2026: Lawal's locked Geelong reference
 * directive asks 'Friday-to-Sunday events' (C:\dev\DESIGN\CITY-FIRST-1NOV\
 * GEELONG-REFERENCE-DIRECTIVE-2NOV.md, section 04), and Eventbrite's own 'This
 * weekend' filter counts all of Friday, a session at 11.30 am included (read
 * 2 November, C:\dev\EVIDENCE\GEELONG-REFERENCE-2NOV\weekend\
 * leaders-this-weekend.md). Changed HERE, the one definition, under law 13; no
 * second weekend is kept beside it.
 *
 * ONE DEFINITION, because there were FOUR: the /events weekend preset, the city
 * page, the suburb page and the community-by-city page each carried their own
 * copy built on `setHours`, so all four ran on the server's UTC day and all four
 * had to be found separately. `to` is inclusive, matching the `lte` comparisons
 * at the call sites.
 */
export function weekendWindowUtc(now: Date, zone: string): { from: Date; to: Date } {
  const day = localDayOfWeek(now, zone) // 0 Sun .. 6 Sat
  // Days from today back to (or on to) the weekend's Friday: Fri 0, Sat -1, Sun -2, Mon to Thu forward.
  const toFriday = day === 5 ? 0 : day === 6 ? -1 : day === 0 ? -2 : 5 - day
  return {
    from: startOfLocalDayUtcOffset(now, zone, toFriday),
    to: new Date(startOfLocalDayUtcOffset(now, zone, toFriday + 3).getTime() - 1),
  }
}

/** Resolve an event's zone, falling back to the platform zone, never the runtime's. */
export function eventZone(timezone: string | null | undefined): string {
  return timezone && timezone.trim() ? timezone : PLATFORM_TIME_ZONE
}

/**
 * The zone listingWindowOrPredicate judges a row with no end_date by: the row's own zone when it is exactly one of
 * SUPPORTED_EVENT_ZONES (one branch each), otherwise the platform zone (the null branch and the not.in branch).
 * eventZone keeps any other zone exact, which is right for a narrower filter on rows the database already chose, and
 * wrong for a judge that must answer as the database does: isPublicEventRow decides whether the event page offers the
 * claim link, and the claim page reads through the SQL rule. A Europe/London night with no end_date was kept by the
 * SQL and refused by the own-zone rule for eleven hours of the day (public-event-row.test.ts, heavy run 47481149905,
 * 5 December 2026).
 */
export function predicateZone(timezone: string | null | undefined): string {
  return timezone != null && (SUPPORTED_EVENT_ZONES as readonly string[]).includes(timezone) ? timezone : PLATFORM_TIME_ZONE
}

/**
 * The instant this event stops appearing on discovery surfaces.
 *
 * This is the single definition of the rule. The SQL predicate below and
 * `isStillListed` must agree with it, and the tests pin that they do.
 */
export function listingUntil(event: {
  start_date: string
  end_date?: string | null
  timezone?: string | null
}): Date {
  if (event.end_date) {
    const ends = new Date(event.end_date)
    if (!Number.isNaN(ends.getTime())) return ends
  }
  const starts = new Date(event.start_date)
  if (Number.isNaN(starts.getTime())) {
    // An unparseable start date must not silently remove the event from the
    // platform. Treat it as listed and let the data be fixed.
    return new Date(8640000000000000)
  }
  return endOfLocalDayUtc(starts, eventZone(event.timezone))
}

/**
 * A PUBLIC LIST DROPS A NIGHT A LITTLE BEFORE ITS END (the CONTROLLER's 11:55 of 4 November 2026: the health sentinel
 * read three ended library sessions on /city/geelong and one on /city/bendigo at 11:40, two days running, from an edge
 * cached render made before they ended: 'Age: 717, X-Vercel-Cache: STALE'). A rendered list carries a night only while
 * it has at least this long to run, and the five minute cron (src/lib/events/ending-purge.ts) purges every page that
 * lists a night inside this lead before that night ends, so no cached copy, however old, can still show it ended.
 * The lead is longer than the cron's interval on purpose: every night's end has a run inside its lead.
 * The TRUE end stays the judge of the health sentinel and of the event page's own 'past' state (pass 0).
 */
export const LIST_END_LEAD_MS = 6 * 60 * 1000

/** Is this event still listed at `now`, for a public list (with the lead) or for the true end (`leadMs` 0)? */
export function isStillListed(
  event: { start_date: string; end_date?: string | null; timezone?: string | null },
  now: Date = new Date(),
  leadMs: number = LIST_END_LEAD_MS,
): boolean {
  return listingUntil(event).getTime() >= now.getTime() + leadMs
}

/**
 * Build the PostgREST `or` predicate that keeps an event listed until it has
 * ended. Pass the result to `query.or(...)`.
 *
 * Shape, with one branch per zone:
 *
 *   end_date.gte.<now>,
 *   and(end_date.is.null,timezone.eq.<zone>,start_date.gte.<start of today there>),
 *   ...
 *   and(end_date.is.null,timezone.is.null,start_date.gte.<start of today, platform zone>),
 *   and(end_date.is.null,timezone.not.in.(<zones>),start_date.gte.<start of today, platform zone>)
 *
 * The last two branches are what make an unrecognised or absent zone list for
 * longer rather than vanish.
 */
export function listingWindowOrPredicate(now: Date = new Date(), leadMs: number = LIST_END_LEAD_MS): string {
  // The lead (LIST_END_LEAD_MS) shifts the instant every branch judges, so the SQL and isStillListed agree.
  now = new Date(now.getTime() + leadMs)
  const nowIso = now.toISOString()
  const branches: string[] = [`end_date.gte.${nowIso}`]

  for (const zone of SUPPORTED_EVENT_ZONES) {
    const boundary = startOfLocalDayUtc(now, zone).toISOString()
    branches.push(`and(end_date.is.null,timezone.eq.${zone},start_date.gte.${boundary})`)
  }

  const platformBoundary = startOfLocalDayUtc(now, PLATFORM_TIME_ZONE).toISOString()
  branches.push(`and(end_date.is.null,timezone.is.null,start_date.gte.${platformBoundary})`)
  branches.push(
    `and(end_date.is.null,timezone.not.in.(${SUPPORTED_EVENT_ZONES.join(',')}),start_date.gte.${platformBoundary})`,
  )

  return branches.join(',')
}
