/**
 * A MELBOURNE DAY HAS THE SAME BOUNDS WHEREVER IT IS ASKED (5 December 2026). melbourneDayBounds parsed toLocaleString
 * text in the runtime's own zone: right on a Melbourne laptop, an hour out under UTC, the zone Vercel runs in, on the
 * days the clocks change (2026-04-05 gave from 2026-04-04T14:00Z, not 13:00Z). The bounds are asserted here under three
 * runtime zones, and no source file may build a Date from printed local text again (law 4: the class, with its guard).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { melbourneDayBounds } from '@/lib/listings/discovery-day'

const original = process.env.TZ
afterEach(() => {
  if (original === undefined) delete process.env.TZ
  else process.env.TZ = original
})

const EXPECTED: Record<string, { from: string; to: string }> = {
  // 25 hours: clocks go back an hour at 03:00 on 5 April 2026 (AEDT +11 to AEST +10).
  '2026-04-05': { from: '2026-04-04T13:00:00.000Z', to: '2026-04-05T14:00:00.000Z' },
  // 23 hours: clocks go forward an hour at 02:00 on 4 October 2026 (AEST +10 to AEDT +11).
  '2026-10-04': { from: '2026-10-03T14:00:00.000Z', to: '2026-10-04T13:00:00.000Z' },
  '2026-07-01': { from: '2026-06-30T14:00:00.000Z', to: '2026-07-01T14:00:00.000Z' },
  '2026-12-05': { from: '2026-12-04T13:00:00.000Z', to: '2026-12-05T13:00:00.000Z' },
}

describe('a Melbourne day bounded the same in any runtime zone', () => {
  for (const zone of ['UTC', 'Australia/Melbourne', 'America/Los_Angeles']) {
    it(`under TZ=${zone}`, () => {
      process.env.TZ = zone
      for (const [day, want] of Object.entries(EXPECTED)) expect(melbourneDayBounds(day), `${day} under ${zone}`).toEqual(want)
    })
  }
  it('the changeover days are 25 and 23 hours long, never 24', () => {
    process.env.TZ = 'UTC'
    const hours = (d: string) => {
      const b = melbourneDayBounds(d)
      return (Date.parse(b.to) - Date.parse(b.from)) / 3600e3
    }
    expect(hours('2026-04-05')).toBe(25)
    expect(hours('2026-10-04')).toBe(23)
  })
})

describe('the guard: no Date is built from printed local text', () => {
  it('src holds no new Date(x.toLocaleString(...)) or its date and time forms', () => {
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name)
        if (e.isDirectory()) walk(p)
        else if (/\.(ts|tsx)$/.test(e.name)) {
          readFileSync(p, 'utf8')
            .split(/\r?\n/)
            .forEach((line, i) => {
              if (/new Date\([^)]*\.toLocale(String|DateString|TimeString)\(/.test(line)) offenders.push(`${p}:${i + 1}`)
            })
        }
      }
    }
    walk(join(process.cwd(), 'src'))
    expect(offenders).toEqual([])
  })
})
