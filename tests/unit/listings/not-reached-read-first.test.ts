import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dueSources, readOrder, type RegisteredSource } from '@/lib/listings/collect'

/*
 * ONE NOT REACHED LEADS THE NEXT RUN (lessons register row 134, 6 December 2026). The collection run stops starting
 * sources at its deadline and promised that "one not reached stays due and the next run reads it first", but it read
 * what was due in the register's own order, so the sources leading the register led every run and the tail starved:
 * in production ten of 23 sources went unread from 04:25 UTC on 4 December for 36 hours, each run ending "not reached
 * inside the budget, still due". Lawal's rule of 1 November 2026: every source at least once a day; a source holding
 * nights this week every 6 hours. A run now reads what is due oldest read first, never read before all.
 */

const HOUR = 3_600_000
const source = (id: string, lastCheckedAt: string | null): RegisteredSource => ({
  id, name: id, pageUrl: `https://${id}.example.com.au/whats-on`, collection: 'read', changes: 'weekly',
  lastCheckedAt, lastSuccessAt: lastCheckedAt,
  permits: { facts: true, descriptions: false, images: false, links: true }, verified: true, partner: false, partnerVenue: null,
})

describe('the order a run reads what is due in', () => {
  it('never read first, then the longest since its last read; equals keep the register order', () => {
    const due = [
      source('read-an-hour-ago', '2026-12-05T15:25:00Z'),
      source('never-read', null),
      source('read-two-days-ago', '2026-12-03T16:25:00Z'),
      source('read-yesterday-a', '2026-12-04T16:25:00Z'),
      source('read-yesterday-b', '2026-12-04T16:25:00Z'),
    ]
    expect(readOrder(due).map((s) => s.id)).toEqual(['never-read', 'read-two-days-ago', 'read-yesterday-a', 'read-yesterday-b', 'read-an-hour-ago'])
  })

  it("the hunt's own order stands: its sources come with no last read, and keep the order they came in", () => {
    const hunt = [source('c', null), source('a', null), source('b', null)]
    expect(readOrder(hunt).map((s) => s.id)).toEqual(['c', 'a', 'b'])
  })

  it('production\'s shape: 23 sources, 6 with nights this week leading the register, 5 read a run, runs six hours apart: once due, no source waits more than ceil(23 / 5) runs, and every source is read, over three days', () => {
    const CAP = 5
    const ids = Array.from({ length: 23 }, (_, i) => `s${String(i + 1).padStart(2, '0')}`)
    const thisWeek = new Set(ids.slice(0, 6))
    // Every source read at 22:25 UTC on 3 December (09:25 in Melbourne on 4 December).
    const reads = new Map<string, number[]>(ids.map((id) => [id, [Date.parse('2026-12-03T22:25:45.500Z')]]))
    let register = ids.map((id) => source(id, '2026-12-03T22:25:45.500Z'))
    // Runs at 04:25, 10:25, 16:25 and 22:25 UTC, each starting at its own second, for three days.
    const jitter = [0.619, 0.399, 0.539, 0.543, 0.667, 0.434, 0.532, 0.41, 0.8, 0.3, 0.75, 0.2]
    const runs = jitter.map((s, k) => new Date(Date.parse('2026-12-04T04:25:45Z') + k * 6 * HOUR + s * 1000))
    let notReached: string | null = null
    const lastRead = (id: string) => Date.parse(register.find((s) => s.id === id)?.lastCheckedAt ?? '1970-01-01T00:00:00Z')
    // The run at which each source fell due and was not yet read, and the longest it then waited, in runs.
    const dueSince = new Map<string, number>()
    const waited = new Map<string, number>(ids.map((id) => [id, 0]))
    for (const [k, now] of runs.entries()) {
      const order = readOrder(dueSources(register, now, thisWeek))
      for (const s of order) if (!dueSince.has(s.id)) dueSince.set(s.id, k)
      if (notReached !== null) {
        // The one not reached is still due, and nothing read more recently than it comes before it.
        const at = order.findIndex((s) => s.id === notReached)
        expect(at, `${notReached}, not reached before, is still due at ${now.toISOString()}`).toBeGreaterThanOrEqual(0)
        for (const s of order.slice(0, at)) expect(lastRead(s.id), `${s.id} before ${notReached}`).toBeLessThanOrEqual(lastRead(notReached))
      }
      const taken = new Set(order.slice(0, CAP).map((s) => s.id))
      notReached = order[CAP]?.id ?? null
      register = register.map((s) => (taken.has(s.id) ? source(s.id, now.toISOString()) : s))
      for (const id of taken) {
        reads.get(id)?.push(now.getTime())
        waited.set(id, Math.max(waited.get(id) ?? 0, k - (dueSince.get(id) ?? k)))
        dueSince.delete(id)
      }
    }
    // Still due at the end counts its wait so far: a source never reached fails here.
    for (const [id, k] of dueSince) waited.set(id, Math.max(waited.get(id) ?? 0, runs.length - k))
    for (const [id, w] of waited) expect(w, `${id}: runs it waited once due`).toBeLessThanOrEqual(Math.ceil(ids.length / CAP))
    for (const [id, at] of reads) expect(at.length, `${id}: read in the three days`).toBeGreaterThan(1)
  })

  it('the collection run reads what is due in this order', () => {
    const run = readFileSync(join(process.cwd(), 'src/lib/listings/collect-run.ts'), 'utf8')
    expect(run).toMatch(/const due = readOrder\(dueSources\(await store\.sources\(\), now, thisWeek\)\)/)
  })
})
