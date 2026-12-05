import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dueSources, type RegisteredSource } from '@/lib/listings/collect'

/*
 * EVERY 6 HOURS, WHATEVER SECOND EACH RUN STARTS (lessons register row 130, 6 December 2026). Lawal's schedule of
 * 1 November 2026: a source holding nights in the next seven days is read every 6 hours. The collection run is
 * scheduled exactly six hours apart and stamps each source's read with its own start, so a run that starts even a moment
 * earlier in its minute than the run before it found every this-week source just under 6 hours old and passed it by;
 * production's runs of the 14 days to 6 December missed the read in 28 of 55 six hour pairs, by 0.004 to 1.413
 * seconds. A run six hours on reads them, whatever second each starts; nothing is read more often than that.
 */

// Production's own case: Geelong Regional Libraries read at 04:25:45.667 UTC on 5 December 2026, then the 10:25 run
// started at 10:25:45.434, 0.233 seconds earlier in its minute (21:25 in Melbourne, after that day's 04:00 morning run).
const LAST = '2026-12-05T04:25:45.667Z'
const RUN = new Date('2026-12-05T10:25:45.434Z')
const HOUR = 3_600_000

const source = (id: string, lastCheckedAt: string): RegisteredSource => ({
  id, name: id, pageUrl: `https://${id}.example.com.au/whats-on`, collection: 'read', changes: 'weekly',
  lastCheckedAt, lastSuccessAt: lastCheckedAt,
  permits: { facts: true, descriptions: false, images: false, links: true }, verified: true, partner: false, partnerVenue: null,
})
const due = (lastCheckedAt: string, now: Date, thisWeek = true) =>
  dueSources([source('library', lastCheckedAt)], now, new Set(thisWeek ? ['library'] : [])).map((s) => s.id)
const before = (now: Date, ms: number) => new Date(now.getTime() - ms).toISOString()

describe('a this-week source is read in the run six hours on, whatever second each starts', () => {
  it('production case: read at 04:25:45.667, due in the run that starts at 10:25:45.434', () => {
    expect(due(LAST, RUN)).toEqual(['library'])
  })

  it('due at six hours less one second, and less any second in the minute', () => {
    expect(due(before(RUN, 6 * HOUR - 1000), RUN)).toEqual(['library'])
    for (let s = 0; s < 60; s += 1) {
      for (const t of [0, 30, 59]) {
        // The run before started at second s of its minute, this one at second t, six scheduled hours on.
        const was = new Date(Date.UTC(2026, 11, 5, 4, 25, s, 500))
        const now = new Date(Date.UTC(2026, 11, 5, 10, 25, t, 0))
        expect(due(was.toISOString(), now), `the run before at second ${s}.5, this one at ${t}`).toEqual(['library'])
      }
    }
  })

  it('a run delayed by up to half an hour still leaves the next run on time its sources', () => {
    expect(due(before(RUN, 6 * HOUR - 29 * 60_000), RUN)).toEqual(['library'])
  })

  it('never more often: at 5 hours, and at 2 hours, not due', () => {
    expect(due(before(RUN, 5 * HOUR), RUN)).toEqual([])
    expect(due(before(RUN, 2 * HOUR), RUN)).toEqual([])
  })

  it('a source with no nights this week keeps its daily floor: just under 6 hours, read after this morning, not due', () => {
    expect(due(LAST, RUN, false)).toEqual([])
  })

  it('the allowance is less than the time between two collection runs, so no run reads a source its last run read', () => {
    const vercel = JSON.parse(readFileSync(join(process.cwd(), 'vercel.json'), 'utf8')) as { crons: { path: string; schedule: string }[] }
    const hours = (vercel.crons.find((c) => c.path === '/api/cron/collection-run')?.schedule ?? '').split(' ')[1].split(',').map(Number)
    const gaps = hours.map((h, i) => (hours[(i + 1) % hours.length] - h + 24) % 24)
    expect(Math.min(...gaps)).toBe(6)
    // The shortest gap less the allowance still finds a just read source not due.
    expect(due(before(RUN, Math.min(...gaps) * HOUR - 31 * 60_000), RUN)).toEqual([])
  })
})
