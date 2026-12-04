/**
 * THE COMMUNICATIONS CENTRE READS ITS TABLES TOGETHER (founder directive of 5 December 2026, section 9). One after
 * another, its 69 requests took a median 6.7 seconds on TEST; at once, 3.8 seconds, the figures unchanged
 * (C:/dev/EVIDENCE/EL-5DEC/part2/centre-before.txt and centre-after.txt). A fake database answers every query after a
 * delay and records how many were in flight at once: the sixteen tables and the platform's own organisers must be.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const { readCentre } = await import('@/lib/comms/centre')

function fakeDb() {
  let inFlight = 0
  let peak = 0
  const tables = new Set<string>()
  const builder = (): unknown => {
    const chain: unknown = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === 'then') {
            return (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => {
              inFlight++
              peak = Math.max(peak, inFlight)
              return new Promise((r) => setTimeout(r, 10))
                .then(() => {
                  inFlight--
                  return { data: [], error: null }
                })
                .then(resolve, reject)
            }
          }
          return () => chain
        },
      },
    )
    return chain
  }
  const db = {
    from: (table: string) => {
      tables.add(table)
      return builder()
    },
  }
  return { db, peak: () => peak, tables }
}

describe('the communications centre', () => {
  it('sends its independent reads together and still gives every section', async () => {
    const { db, peak, tables } = fakeDb()
    const centre = await readCentre(db as never, new Date('2026-12-05T00:00:00Z'))
    expect(centre.sections.length).toBe(7)
    expect(peak()).toBeGreaterThanOrEqual(17)
    for (const t of ['outreach_touches', 'platform_notifications', 'notifications', 'social_piece_schedules', 'organiser_night_reports', 'organisations']) expect(tables.has(t), t).toBe(true)
  })

  it('a table that cannot be read still fails the whole read, naming it', async () => {
    const { db } = fakeDb()
    const failing = {
      from: (table: string) =>
        table === 'platform_notifications'
          ? { select: () => ({ order: () => ({ range: () => Promise.resolve({ data: null, error: { message: 'permission denied' } }) }) }) }
          : db.from(table),
    }
    await expect(readCentre(failing as never, new Date('2026-12-05T00:00:00Z'))).rejects.toThrow(/the platform notices could not be read in full: permission denied/)
  })
})
