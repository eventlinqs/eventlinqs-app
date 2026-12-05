import { describe, expect, it } from 'vitest'
import { applyPublicEventVisibility, isPublicEventRow, type PublicEventRowFields, type VisibilityQuery } from '@/lib/events/public-visibility'
import { LIST_END_LEAD_MS } from '@/lib/events/listing-window'

/*
 * ONE RULE, TWO EXPRESSIONS, HELD TOGETHER ROW BY ROW. applyPublicEventVisibility filters a query; isPublicEventRow
 * judges a row already read (the event page's claim line, route-sweep on TEST, 5 December 2026: a stale listing's page
 * offered "Claim it" to a claim page that answered 404). This drives the builder through a recorder, evaluates the
 * PostgREST filters it actually wrote against each row, exactly as PostgREST would (eq, is.null, gte on timestamps,
 * not.in, and(...) groups, two or groups ANDed), and requires the row predicate to give the same answer for every row
 * of a grid built around the boundaries: each zone's midnight, the six minute lead, an end or none, freshness at now.
 */

type Row = PublicEventRowFields & Record<string, string | null | undefined>

function splitTop(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '(') depth += 1
    if (ch === ')') depth -= 1
    if (ch === ',' && depth === 0) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out
}

function term(row: Row, t: string): boolean {
  if (t.startsWith('and(') && t.endsWith(')')) return splitTop(t.slice(4, -1)).every((x) => term(row, x))
  const dot = t.indexOf('.')
  const col = t.slice(0, dot)
  const rest = t.slice(dot + 1)
  const v = row[col] ?? null
  if (rest === 'is.null') return v === null
  if (rest.startsWith('not.in.(') && rest.endsWith(')')) return v !== null && !rest.slice(8, -1).split(',').includes(v)
  if (rest.startsWith('gte.')) return v !== null && Date.parse(v) >= Date.parse(rest.slice(4))
  if (rest.startsWith('eq.')) return v === rest.slice(3)
  throw new Error(`a filter this evaluator does not read: ${t}`)
}

/**
 * The builder's own filters, recorded ONCE for a query, then evaluated against each row as PostgREST would: one query,
 * many rows. Recording them per row rebuilt the listing window's eight zone boundaries for every row of the grid, and
 * the file took 58.8 s on heavy run 47483973306, its second agreement test past the 30 s limit.
 */
function builderFor(now: Date, includeExternal: boolean): (row: Row) => boolean {
  const checks: Array<(r: Row) => boolean> = []
  const q: VisibilityQuery = {
    eq(col: string, val: unknown) { checks.push((r) => (r[col] ?? null) === val); return q },
    is(col: string, val: null) { checks.push((r) => (r[col] ?? null) === val); return q },
    or(filters: string) {
      const terms = splitTop(filters)
      checks.push((r) => terms.some((t) => term(r, t)))
      return q
    },
  }
  applyPublicEventVisibility(q, { now, includeExternal })
  return (row) => checks.every((c) => c(row))
}

function builderKeeps(row: Row, now: Date, includeExternal: boolean): boolean {
  return builderFor(now, includeExternal)(row)
}

const NOW = new Date('2026-12-05T04:38:00.000Z')
const iso = (ms: number) => new Date(ms).toISOString()
const at = (h: number) => NOW.getTime() + h * 3_600_000

function grid(): Row[] {
  const rows: Row[] = []
  const zones = ['Australia/Melbourne', 'Australia/Perth', 'Australia/Darwin', null, 'Europe/London']
  // Starts from two days back to two days ahead in hours, so each zone's midnight falls between two of them.
  const starts = [-48, -30, -20, -14, -13, -10, -6, -1, 0, 1, 6, 10, 13, 14, 20, 30, 48].map(at)
  const ends = [null, -1, 0.05, 0.11, 0.2, 2].map((h) => (h === null ? null : at(h)))
  const fresh = [null, at(-24 * 20), NOW.getTime() - 1, NOW.getTime(), at(24 * 3)]
  for (const timezone of zones)
    for (const s of starts)
      for (const e of ends)
        for (const f of fresh)
          rows.push({
            status: 'published', visibility: 'public', external_ticket_url: null, timezone,
            start_date: iso(s), end_date: e === null ? null : iso(Math.max(e, s)), listing_fresh_until: f === null ? null : iso(f),
          })
  const one = rows[0]
  rows.push({ ...one, status: 'draft' }, { ...one, status: 'cancelled' }, { ...one, visibility: 'private' }, { ...one, visibility: 'unlisted' })
  rows.push({ ...one, external_ticket_url: 'https://tickets.example.test/x' })
  return rows
}

describe('isPublicEventRow agrees with applyPublicEventVisibility on every row', () => {
  for (const includeExternal of [false, true]) {
    it(`includeExternal ${includeExternal}: the same answer, row for row`, () => {
      const rows = grid()
      const keeps = builderFor(NOW, includeExternal)
      const disagree = rows.filter((r) => isPublicEventRow(r, NOW, { includeExternal }) !== keeps(r))
      expect(disagree).toEqual([])
      // The grid reaches both answers, so agreement is not two functions that always say no.
      const kept = rows.filter((r) => keeps(r)).length
      expect(kept).toBeGreaterThan(0)
      expect(kept).toBeLessThan(rows.length)
    })
  }

  it('the lead and the freshness edge, named', () => {
    const base: Row = { status: 'published', visibility: 'public', external_ticket_url: null, timezone: 'Australia/Melbourne', start_date: iso(at(-2)), end_date: null, listing_fresh_until: null }
    const inLead = { ...base, end_date: iso(NOW.getTime() + LIST_END_LEAD_MS - 1) }
    const pastLead = { ...base, end_date: iso(NOW.getTime() + LIST_END_LEAD_MS + 1) }
    expect([isPublicEventRow(inLead, NOW), builderKeeps(inLead, NOW, false)]).toEqual([false, false])
    expect([isPublicEventRow(pastLead, NOW), builderKeeps(pastLead, NOW, false)]).toEqual([true, true])
    const freshNow = { ...pastLead, listing_fresh_until: iso(NOW.getTime()) }
    const staleByOne = { ...pastLead, listing_fresh_until: iso(NOW.getTime() - 1) }
    expect([isPublicEventRow(freshNow, NOW), builderKeeps(freshNow, NOW, false)]).toEqual([true, true])
    expect([isPublicEventRow(staleByOne, NOW), builderKeeps(staleByOne, NOW, false)]).toEqual([false, false])
  })
})
