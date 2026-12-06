// THE COLLECTION RUN ALWAYS WRITES ITS ONE ROW (lessons register row 172, 6 December 2026). On production the run of
// 04:25 UTC that day read six sources and wrote no phase row, no day line turn and no record of its seventh source: the
// route wrote its row only at its end, and a function the platform stops at its maximum duration runs no further line.
// The turn is now raced against its own limit, 8 s before the platform's: a turn still running then writes its row at
// once, failed and saying why, and a turn that finishes later writes no second one. Every step the turn calls is a
// stand-in; the route, its limit and its record are the real ones, on a fake clock.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({
  collection: null as null | (() => Promise<unknown>),
  rows: [] as { result: string; failed: boolean; units: number }[],
}))

vi.mock('@/lib/cron/auth', () => ({ requireCronAuth: () => null }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }))
vi.mock('@/lib/listings/collect-run', () => ({
  COLLECT_READERS: 4,
  runCollection: () => (h.collection ? h.collection() : new Promise(() => undefined)),
}))
vi.mock('@/lib/listings/collect-store', () => ({ collectionStore: () => ({}) }))
vi.mock('@/lib/listings/scout-engine', () => ({ isScoutTurn: () => false, runScout: async () => [] }))
vi.mock('@/lib/listings/scout-store', () => ({ scoutStore: () => ({}) }))
vi.mock('@/lib/listings/discovery-organisers', () => ({ attachOrganisers: async () => ({ attached: 0, entered: 0, left: 0, failed: [] }) }))
vi.mock('@/lib/listings/discovery-day-store', () => ({ discoveryDayStore: () => ({ judgeYesterday: async () => null, recordTurn: async () => undefined }) }))
vi.mock('@/lib/listings/hold-walk-run', () => ({ walkHolds: async () => ({ due: 0, walked: 0, released: 0, cancelled: 0, next: 0, failed: [], said: [] }) }))
vi.mock('@/lib/listings/false-changes', () => ({ closeFalseChanges: async () => ({ closed: 0, read: 0 }) }))
vi.mock('@/lib/ops/phase-runs', () => ({
  recordPhaseRun: async (_db: unknown, row: { result: string; failed: boolean; units: number }) => {
    h.rows.push({ result: row.result, failed: row.failed, units: row.units })
  },
}))

import { GET, maxDuration } from '@/app/api/cron/collection-run/route'

const req = {} as NextRequest
const RESULT = { read: 6, skipped: 0, landed: 1, acceptedByRule: 1, queued: 0, expired: 0, notReached: 0, sources: [] }
const LIMIT_MS = (maxDuration - 8) * 1000

describe('the collection run writes exactly one row, whatever runs long', () => {
  beforeEach(() => {
    h.collection = null
    h.rows = []
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-06T04:25:47Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('a turn still running 8 s before the platform ends the function writes its row then, failed, saying why', async () => {
    const answer = GET(req)
    await vi.advanceTimersByTimeAsync(LIMIT_MS - 1)
    expect(h.rows).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect((await answer).status).toBe(500)
    expect(h.rows).toHaveLength(1)
    expect(h.rows[0].failed).toBe(true)
    expect(h.rows[0].result).toMatch(/reached its own limit/)
  })

  it('a turn done in its time writes its one row, as before, and leaves no timer running', async () => {
    h.collection = async () => RESULT
    const answer = await GET(req)
    expect(answer.status).toBe(200)
    expect(h.rows).toHaveLength(1)
    expect(h.rows[0]).toMatchObject({ failed: false, units: 6 })
    expect(h.rows[0].result).toMatch(/^6 source\(s\) read/)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a turn that ends after its limit writes no second row', async () => {
    let finish: (r: unknown) => void = () => undefined
    h.collection = () => new Promise((r) => (finish = r))
    const answer = GET(req)
    await vi.advanceTimersByTimeAsync(LIMIT_MS)
    expect((await answer).status).toBe(500)
    finish(RESULT)
    await vi.advanceTimersByTimeAsync(0)
    expect(h.rows).toHaveLength(1)
    expect(h.rows[0].failed).toBe(true)
  })
})
