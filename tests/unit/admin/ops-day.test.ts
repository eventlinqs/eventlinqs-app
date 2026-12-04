/**
 * The operations calendar's pure part (src/lib/admin/ops-day.ts): which day, tab, view and page a link asks for, the
 * week and month around a day, and the links it builds.
 */
import { describe, it, expect } from 'vitest'
import { calendarHref, cleanQuery, dayWords, monthGrid, pagesOf, parseDay, parsePage, parseTab, parseView, rangeBounds, shiftDay, weekOf } from '@/lib/admin/ops-day'

const now = new Date('2026-12-04T20:00:00Z') // 07:00 on Saturday 5 December in Melbourne

describe('parsing what a link asks for', () => {
  it('a real date is kept; anything else is today in Melbourne', () => {
    expect(parseDay('2026-11-30', now)).toBe('2026-11-30')
    expect(parseDay(undefined, now)).toBe('2026-12-05')
    expect(parseDay('2026-02-30', now)).toBe('2026-12-05')
    expect(parseDay('2026-12-5', now)).toBe('2026-12-05')
    expect(parseDay('1999-01-01', now)).toBe('2026-12-05')
    expect(parseDay("2026-12-05' or 1=1", now)).toBe('2026-12-05')
  })
  it('an unknown tab is the overview, an unknown view the day, a bad page the first', () => {
    expect(parseTab('social')).toBe('social')
    expect(parseTab('nope')).toBe('overview')
    expect(parseView('month')).toBe('month')
    expect(parseView('year')).toBe('day')
    expect(parsePage('3')).toBe(3)
    for (const bad of ['0', '-1', '2.5', 'x', '999999', undefined]) expect(parsePage(bad)).toBe(1)
  })
  it('a search keeps words and drops what a filter would read as syntax', () => {
    expect(cleanQuery('  Afro  night ')).toBe('Afro night')
    expect(cleanQuery('a,b(c)*%d"e\'f:g\\h')).toBe('a b c d e f g h')
    expect(cleanQuery('x'.repeat(200))).toHaveLength(80)
  })
})

describe('the days around a day', () => {
  it('moves by days across a month and a year', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28')
  })
  it('a week runs Monday to Sunday', () => {
    expect(weekOf('2026-12-05')).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    expect(weekOf('2026-11-30')[0]).toBe('2026-11-30')
    expect(weekOf('2026-12-06')[6]).toBe('2026-12-06')
  })
  it('a month is laid out in Monday-first weeks with the days outside it empty', () => {
    const g = monthGrid('2026-12-17')
    expect(g.first).toBe('2026-12-01')
    expect(g.last).toBe('2026-12-31')
    expect(g.weeks[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    expect(g.weeks.at(-1)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null])
    expect(g.weeks.every((w) => w.length === 7)).toBe(true)
    expect(monthGrid('2027-02-10').last).toBe('2027-02-28')
  })
  it('a range runs from the first midnight to the midnight after the last, in Melbourne', () => {
    expect(rangeBounds('2026-11-30', '2026-12-06')).toEqual({ from: '2026-11-29T13:00:00.000Z', to: '2026-12-06T13:00:00.000Z' })
  })
  it('a day in words', () => {
    expect(dayWords('2026-12-05')).toBe('Saturday 5 December 2026')
  })
})

describe('links and pages', () => {
  it('a link carries only what differs from the defaults', () => {
    expect(calendarHref({ day: '2026-12-05' })).toBe('/admin/calendar?date=2026-12-05')
    expect(calendarHref({ day: '2026-12-05', tab: 'social', view: 'day', page: 1 })).toBe('/admin/calendar?date=2026-12-05&tab=social')
    expect(calendarHref({ day: '2026-12-05', view: 'week', tab: 'overview', q: 'jazz', page: 2 })).toBe('/admin/calendar?date=2026-12-05&view=week&q=jazz&page=2')
  })
  it('one page prints no pager', () => {
    expect(pagesOf(0)).toEqual({ pages: 1, showPager: false })
    expect(pagesOf(50)).toEqual({ pages: 1, showPager: false })
    expect(pagesOf(51)).toEqual({ pages: 2, showPager: true })
  })
})
