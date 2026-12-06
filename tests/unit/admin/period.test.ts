import { describe, expect, it } from 'vitest'
import { businessDayKey, formatBusinessTime, listQuery, mondayOf, periodLabel, periodQuery, readListPeriod, readPeriod, startOfDay, stepPeriod } from '@/lib/admin/period'

/*
 * ONE PERIOD, MELBOURNE'S BUSINESS DAY (Lawal, 5 December 2026, 20:53, section 4): previous and next, day, week, month and
 * custom, carried in the address, true on a daylight saving day.
 */
// 6 December 2026, 16:30 Melbourne (UTC+11) is 05:30 UTC.
const NOW = new Date('2026-12-06T05:30:00Z')

describe('the admin period', () => {
  it("today is Melbourne's date, not UTC's", () => {
    // 23:30 UTC on 5 December is 10:30 on 6 December in Melbourne.
    expect(businessDayKey(new Date('2026-12-05T23:30:00Z'))).toBe('2026-12-06')
    expect(readPeriod({}, NOW).from).toBe('2026-12-06')
  })

  it('a day runs Melbourne midnight to midnight', () => {
    const p = readPeriod({ date: '2026-12-02' }, NOW)
    expect(p.start.toISOString()).toBe('2026-12-01T13:00:00.000Z')
    expect(p.end.toISOString()).toBe('2026-12-02T13:00:00.000Z')
    expect(p.past).toBe(true)
    expect(p.includesToday).toBe(false)
  })

  it('a daylight saving day keeps its own midnight (4 October 2026 has 23 hours)', () => {
    expect(startOfDay('2026-10-04').toISOString()).toBe('2026-10-03T14:00:00.000Z')
    expect(startOfDay('2026-10-05').toISOString()).toBe('2026-10-04T13:00:00.000Z')
  })

  it('a week runs Monday to Sunday, a month its calendar month', () => {
    expect(mondayOf('2026-12-06')).toBe('2026-11-30')
    const w = readPeriod({ period: 'week', date: '2026-12-06' }, NOW)
    expect([w.from, w.to]).toEqual(['2026-11-30', '2026-12-06'])
    const m = readPeriod({ period: 'month', date: '2026-02-14' }, NOW)
    expect([m.from, m.to]).toEqual(['2026-02-01', '2026-02-28'])
  })

  it('a custom range is kept; a reversed or broken one falls back to the day', () => {
    const c = readPeriod({ period: 'custom', from: '2026-11-01', to: '2026-11-15' }, NOW)
    expect([c.kind, c.from, c.to]).toEqual(['custom', '2026-11-01', '2026-11-15'])
    expect(readPeriod({ period: 'custom', from: '2026-11-15', to: '2026-11-01' }, NOW).kind).toBe('day')
    expect(readPeriod({ date: '2026-02-30' }, NOW).from).toBe('2026-12-06')
  })

  it('previous and next step by the period', () => {
    const d = readPeriod({ date: '2026-12-01' }, NOW)
    expect(stepPeriod(d, -1).from).toBe('2026-11-30')
    expect(stepPeriod(d, 1).from).toBe('2026-12-02')
    const m = readPeriod({ period: 'month', date: '2026-12-06' }, NOW)
    expect([stepPeriod(m, -1).from, stepPeriod(m, -1).to]).toEqual(['2026-11-01', '2026-11-30'])
    const c = readPeriod({ period: 'custom', from: '2026-11-01', to: '2026-11-07' }, NOW)
    expect([stepPeriod(c, 1).from, stepPeriod(c, 1).to]).toEqual(['2026-11-08', '2026-11-14'])
    expect(stepPeriod(d, 1).today).toBe('2026-12-06')
  })

  it('the address carries the period and reads back the same', () => {
    const p = readPeriod({ period: 'week', date: '2026-11-20' }, NOW)
    const q = new URLSearchParams(periodQuery(p).slice(1))
    const back = readPeriod({ period: q.get('period') ?? undefined, date: q.get('date') ?? undefined }, NOW)
    expect([back.kind, back.from, back.to]).toEqual([p.kind, p.from, p.to])
    expect(periodQuery(readPeriod({}, NOW))).toBe('')
  })

  it('says the period in Australian words', () => {
    expect(periodLabel({ kind: 'day', from: '2026-12-06', to: '2026-12-06' })).toBe('Sunday 6 December 2026')
    expect(periodLabel({ kind: 'month', from: '2026-12-01', to: '2026-12-31' })).toBe('December 2026')
    expect(periodLabel({ kind: 'week', from: '2026-11-30', to: '2026-12-06' })).toBe('Week of 30 Nov 2026 to 6 Dec 2026')
  })

  /*
   * A LIST PAGE'S PERIOD (section 11 (d): "dates everywhere they apply ... survives refresh and direct links"). A list
   * such as Orders shows all dates until the address names a period, as Stripe's payments list does, so a search still
   * finds an order of any date; once a period is named it is that period's records only. Its address is always explicit,
   * because on a list page no period means all dates, never today.
   */
  it('a list page reads all dates until the address names a period', () => {
    expect(readListPeriod({}, NOW)).toBeNull()
    expect(readListPeriod({ period: 'all' }, NOW)).toBeNull()
    expect(readListPeriod({ date: '2026-12-02' }, NOW)?.kind).toBe('day')
    const m = readListPeriod({ period: 'month', date: '2026-11-15' }, NOW)
    expect([m?.kind, m?.from, m?.to]).toEqual(['month', '2026-11-01', '2026-11-30'])
  })

  it("an older address's from and to (the audit log's own fields until 7 December) read as that custom range", () => {
    const p = readListPeriod({ from: '2026-12-01', to: '2026-12-06' }, NOW)
    expect([p?.kind, p?.from, p?.to]).toEqual(['custom', '2026-12-01', '2026-12-06'])
    // From alone runs to today; a reversed or broken pair is all dates, never a guess.
    expect(readListPeriod({ from: '2026-12-01' }, NOW)?.to).toBe('2026-12-06')
    expect(readListPeriod({ from: '2026-12-06', to: '2026-12-01' }, NOW)).toBeNull()
    expect(readListPeriod({ to: '2026-12-01' }, NOW)).toBeNull()
  })

  it("an exact time is Melbourne's, to the second (6 December 10:14:42 UTC is 9:14:42 pm in Melbourne)", () => {
    expect(formatBusinessTime('2026-12-06T10:14:42Z')).toBe('6 Dec 2026, 9:14:42 pm')
  })

  it("a list page's address names even today's day, and keeps the page's own filters", () => {
    const today = readPeriod({}, NOW)
    expect(listQuery(today, { q: 'abc' })).toBe('?period=day&date=2026-12-06&q=abc')
    expect(listQuery(null, { q: 'abc' })).toBe('?q=abc')
    expect(listQuery(null, {})).toBe('')
    expect(listQuery(readPeriod({ period: 'custom', from: '2026-11-01', to: '2026-11-07' }, NOW), { q: '' })).toBe('?period=custom&from=2026-11-01&to=2026-11-07')
  })
})
