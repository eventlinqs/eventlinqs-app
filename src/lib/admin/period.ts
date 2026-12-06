import { midnightIn } from '@/lib/dates/zone-midnight'

/**
 * THE ONE PERIOD EVERY ADMIN PAGE WITH DATES READS (Lawal, 5 December 2026, 20:53, section 4: "previous and next
 * dates, calendar selection, daily, weekly, monthly and appropriate custom-period views ... after refresh, direct
 * navigation and movement between relevant sections ... the correct business timezone and date boundaries").
 * The period lives in the address (?period=day|week|month|custom&date=YYYY-MM-DD&from=&to=), so a refresh, a shared
 * link and a move between sections keep it; its days are Melbourne's business days (midnight to midnight on
 * Melbourne's clock, true on a daylight saving day through midnightIn); a week runs Monday to Sunday. Pure.
 */
export const BUSINESS_ZONE = 'Australia/Melbourne'

export type PeriodKind = 'day' | 'week' | 'month' | 'custom'

export interface Period {
  kind: PeriodKind
  /** First day, inclusive, as YYYY-MM-DD on Melbourne's calendar. */
  from: string
  /** Last day, inclusive. */
  to: string
  /** Today on Melbourne's calendar. */
  today: string
  /** The instant the period starts (Melbourne midnight of `from`). */
  start: Date
  /** The instant after it ends (Melbourne midnight after `to`), exclusive. */
  end: Date
  /** Whether today falls inside the period. */
  includesToday: boolean
  /** Whether the whole period is after today. */
  future: boolean
  /** Whether the whole period is before today. */
  past: boolean
}

const KEY = /^\d{4}-\d{2}-\d{2}$/

/** Today's date on Melbourne's calendar, YYYY-MM-DD. */
export function businessDayKey(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
}

function parts(key: string): [number, number, number] {
  const [y, m, d] = key.split('-').map(Number)
  return [y, m, d]
}

/** A valid calendar date key, or null. */
export function validKey(value: string | undefined | null): string | null {
  if (!value || !KEY.test(value)) return null
  const [y, m, d] = parts(value)
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? value : null
}

export function shiftDays(key: string, n: number): string {
  const [y, m, d] = parts(key)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

function shiftMonths(key: string, n: number): string {
  const [y, m] = parts(key)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10)
}

/** Monday of the week the day falls in. */
export function mondayOf(key: string): string {
  const [y, m, d] = parts(key)
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 Sunday
  return shiftDays(key, -((weekday + 6) % 7))
}

function lastOfMonth(key: string): string {
  return shiftDays(shiftMonths(key, 1), -1)
}

/** Melbourne midnight at the start of a day key. Noon UTC of the date is the same date in Melbourne, then midnight. */
export function startOfDay(key: string): Date {
  const [y, m, d] = parts(key)
  return midnightIn(new Date(Date.UTC(y, m - 1, d, 12)), BUSINESS_ZONE)
}

/** The period the address asks for, defaulting to today; an invalid or reversed range falls back to the day. */
export function readPeriod(params: { period?: string; date?: string; from?: string; to?: string }, now: Date, fallback: PeriodKind = 'day'): Period {
  const today = businessDayKey(now)
  const asked = (['day', 'week', 'month', 'custom'] as const).find((k) => k === params.period) ?? fallback
  const date = validKey(params.date) ?? today
  let kind: PeriodKind = asked
  let from = date
  let to = date
  if (asked === 'week') {
    from = mondayOf(date)
    to = shiftDays(from, 6)
  } else if (asked === 'month') {
    from = `${date.slice(0, 7)}-01`
    to = lastOfMonth(from)
  } else if (asked === 'custom') {
    const f = validKey(params.from)
    const t = validKey(params.to)
    if (f && t && f <= t) {
      from = f
      to = t
    } else {
      kind = 'day'
    }
  }
  return {
    kind,
    from,
    to,
    today,
    start: startOfDay(from),
    end: startOfDay(shiftDays(to, 1)),
    includesToday: from <= today && today <= to,
    future: from > today,
    past: to < today,
  }
}

/** The period one step before or after: a day, a week, a month, or a custom range of the same length. */
export function stepPeriod(p: Period, direction: -1 | 1): Period {
  const anchor = p.kind === 'month' ? shiftMonths(p.from, direction) : p.kind === 'week' ? shiftDays(p.from, 7 * direction) : p.kind === 'custom' ? null : shiftDays(p.from, direction)
  if (anchor !== null) return readPeriod({ period: p.kind, date: anchor }, new Date(startOfDay(p.today).getTime() + 12 * 3_600_000))
  const span = Math.round((startOfDay(p.to).getTime() - startOfDay(p.from).getTime()) / 86_400_000) + 1
  const from = shiftDays(p.from, span * direction)
  const to = shiftDays(p.to, span * direction)
  return readPeriod({ period: 'custom', from, to }, new Date(startOfDay(p.today).getTime() + 12 * 3_600_000))
}

/** The query string that asks for a period (empty for today's day, the default). */
export function periodQuery(p: Pick<Period, 'kind' | 'from' | 'to' | 'today'>): string {
  if (p.kind === 'day') return p.from === p.today ? '' : `?date=${p.from}`
  if (p.kind === 'custom') return `?period=custom&from=${p.from}&to=${p.to}`
  return `?period=${p.kind}&date=${p.from}`
}

/*
 * A LIST PAGE'S PERIOD (section 11 (d)). A list such as Orders shows all dates until the address names a period, as
 * Stripe's payments list does, so a search still finds a record of any date; once a period is named, only that
 * period's records. Its address always names the period in full, because on a list page no period means all dates,
 * never today.
 */

/**
 * The period a list page's address names, or null for all dates (no period, or period=all). An older address's from
 * and to with no period (the audit log's own fields until 7 December 2026) is that custom range; from alone runs to
 * today; a reversed or broken pair is all dates, never a guess.
 */
export function readListPeriod(params: { period?: string; date?: string; from?: string; to?: string }, now: Date): Period | null {
  if (params.period === 'all') return null
  if (!params.period && !validKey(params.date)) {
    const f = validKey(params.from)
    if (!f) return null
    const t = validKey(params.to) ?? businessDayKey(now)
    return f <= t ? readPeriod({ period: 'custom', from: f, to: t }, now) : null
  }
  return readPeriod(params, now)
}

const EXACT_FMT = new Intl.DateTimeFormat('en-AU', { timeZone: BUSINESS_ZONE, dateStyle: 'medium', timeStyle: 'medium' })

/** A record's exact time in Melbourne, to the second, as an audit trail needs it: "6 Dec 2026, 9:14:42 pm". */
export function formatBusinessTime(iso: string): string {
  return EXACT_FMT.format(new Date(iso))
}

/** The address parameters that name a list page's period in full (none for all dates). */
export function listParams(p: Pick<Period, 'kind' | 'from' | 'to'> | null): Record<string, string> {
  if (p === null) return {}
  if (p.kind === 'custom') return { period: 'custom', from: p.from, to: p.to }
  return { period: p.kind, date: p.from }
}

/** A list page's query string: its period in full, then the page's own filters that have a value. */
export function listQuery(p: Pick<Period, 'kind' | 'from' | 'to'> | null, keep: Readonly<Record<string, string>> = {}): string {
  const q = new URLSearchParams(listParams(p))
  for (const [k, v] of Object.entries(keep)) if (v) q.set(k, v)
  const s = q.toString()
  return s ? `?${s}` : ''
}

const DAY_FMT = new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const SHORT_FMT = new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })
const MONTH_FMT = new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', month: 'long', year: 'numeric' })

function asUtc(key: string): Date {
  const [y, m, d] = parts(key)
  return new Date(Date.UTC(y, m - 1, d, 12))
}

/** The period in words, Australian style: "Sunday 6 December 2026", "Week of 30 Nov 2026 to 6 Dec 2026", "December 2026". */
export function periodLabel(p: Pick<Period, 'kind' | 'from' | 'to'>): string {
  if (p.kind === 'day') return DAY_FMT.format(asUtc(p.from)).replace(',', '')
  if (p.kind === 'month') return MONTH_FMT.format(asUtc(p.from))
  if (p.kind === 'week') return `Week of ${SHORT_FMT.format(asUtc(p.from))} to ${SHORT_FMT.format(asUtc(p.to))}`
  return `${SHORT_FMT.format(asUtc(p.from))} to ${SHORT_FMT.format(asUtc(p.to))}`
}
