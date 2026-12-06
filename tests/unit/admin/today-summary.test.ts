import { describe, expect, it } from 'vitest'
import { clockOf, engineDay, nextPhases } from '@/lib/admin/today-summary'

/*
 * TODAY'S ENGINE BLOCK (Lawal, 5 December 2026, 20:53, section 3: "engine execution, upcoming activities"): each phase of
 * the day is counted once, in one of four counts that add up to the whole; the next activities are what is still to run,
 * earliest first.
 */
type Row = { state: 'done' | 'running' | 'late' | 'failed' | 'missed' | 'not yet'; plannedStartMinutes: number; key: string }
const row = (key: string, state: Row['state'], plannedStartMinutes: number): Row => ({ key, state, plannedStartMinutes })

describe("Today's engine block", () => {
  it('counts every phase once, the four counts adding up to the day', () => {
    const rows = [row('a', 'done', 300), row('b', 'done', 330), row('c', 'failed', 360), row('d', 'late', 390), row('e', 'missed', 420), row('f', 'running', 450), row('g', 'not yet', 480)]
    const e = engineDay(rows)
    expect(e).toEqual({ done: 2, toRun: 2, lateOrMissed: 2, failed: 1 })
    expect(e.done + e.toRun + e.lateOrMissed + e.failed).toBe(rows.length)
    expect(engineDay([])).toEqual({ done: 0, toRun: 0, lateOrMissed: 0, failed: 0 })
  })

  it('lists only what is still to run, earliest first, at most n', () => {
    const rows = [row('late', 'not yet', 900), row('done', 'done', 100), row('now', 'running', 600), row('soon', 'not yet', 700), row('fail', 'failed', 50)]
    expect(nextPhases(rows, 2).map((r) => r.key)).toEqual(['now', 'soon'])
    expect(nextPhases(rows, 10).map((r) => r.key)).toEqual(['now', 'soon', 'late'])
    // The rows it was given are not reordered.
    expect(rows.map((r) => r.key)).toEqual(['late', 'done', 'now', 'soon', 'fail'])
  })

  it('says minutes after midnight as a clock time', () => {
    expect(clockOf(0)).toBe('12:00 am')
    expect(clockOf(6 * 60)).toBe('6:00 am')
    expect(clockOf(12 * 60 + 5)).toBe('12:05 pm')
    expect(clockOf(21 * 60 + 40)).toBe('9:40 pm')
  })
})
