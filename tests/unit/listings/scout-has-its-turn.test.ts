import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { POOL_HOUR } from '@/lib/outreach/basis-pool'
import { isScoutTurn, SCOUT_HOURS } from '@/lib/listings/scout-engine'

/*
 * THE SCOUT'S TURN IS ONE THE SCHEDULE HAS (lessons register row 151; the PM's 05:40 of 6 December 2026, (2)). The scout
 * is the one engine path that enters new organisers. It ran only when a collection turn started at 23 in Melbourne
 * (route.ts "const scoutTurn = melbourneHour(new Date(started)) === SCOUT_HOUR", SCOUT_HOUR = 23), and since #313 of 20
 * November 2026 the schedule ("25 4,10,16,22 * * *" UTC) has no 23:25 turn: the scout never ran again, no organiser
 * entered after 26 November, and the basis pool read the same sites every night. These cases read the schedule itself.
 */
const melbourneHour = (at: Date) => Number(new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: 'numeric', hourCycle: 'h23' }).format(at))

/** The collection run's schedule, read from vercel.json. */
const schedule = (): string => {
  const crons = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { path: string; schedule: string }[] }).crons.filter((c) => c.path === '/api/cron/collection-run')
  expect(crons).toHaveLength(1)
  return crons[0].schedule
}

// Every turn a schedule of a minute and listed hours, or a minute and every N hours, makes on one UTC day. Any other
// shape fails, so a new shape is read again before it is trusted.
const turnsOn = (day: string, cron: string): Date[] => {
  const m = cron.match(/^(\d{1,2}) (\d{1,2}(?:,\d{1,2})*|\*\/\d{1,2}|\*) \* \* \*$/)
  if (!m) throw new Error(`the collection run's schedule is not of a shape this test reads: ${cron}`)
  const step = m[2] === '*' ? 1 : m[2].startsWith('*/') ? Number(m[2].slice(2)) : 0
  const hours = step > 0 ? Array.from({ length: Math.ceil(24 / step) }, (_, i) => i * step) : m[2].split(',').map(Number)
  return hours.map((h) => new Date(`${day}T${String(h).padStart(2, '0')}:${m[1].padStart(2, '0')}:00Z`))
}

// A summer time day and a winter day in Melbourne (UTC+11 and UTC+10).
const DAYS = ['2026-12-06', '2027-06-06']

describe("the scout's turn is one the schedule has", () => {
  it("the collection run's own schedule gives the scout exactly one turn a night, in summer time and in winter", () => {
    for (const day of DAYS) expect(turnsOn(day, schedule()).filter((t) => isScoutTurn(t)), day).toHaveLength(1)
  })

  it('its turn is the night\'s, before the basis pool reads, so an organiser it enters is read the same night', () => {
    for (const day of DAYS) {
      const [turn] = turnsOn(day, schedule()).filter((t) => isScoutTurn(t))
      expect(melbourneHour(turn), day).toBeGreaterThanOrEqual(18)
      expect(melbourneHour(turn), day).toBeLessThan(POOL_HOUR)
    }
    expect([...SCOUT_HOURS].every((h) => h >= 18 && h < POOL_HOUR)).toBe(true)
  })

  it("the run asks the scout's own rule for its turn, never an hour of its own", () => {
    const route = readFileSync('src/app/api/cron/collection-run/route.ts', 'utf8')
    expect(route).toMatch(/const scoutTurn = isScoutTurn\(new Date\(started\)\)/)
    expect(route).not.toMatch(/SCOUT_HOUR\b|melbourneHour\(/)
  })
})
