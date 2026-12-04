/**
 * The daily operational checklist's judge (founder directive of 5 December 2026, section 19): for each scheduled job,
 * how many runs were due in a window (from its vercel.json schedule, in UTC as Vercel runs them) against the runs it
 * recorded, classified Passed, Failed, Partially completed, Not yet due or Unverified. Never success without evidence,
 * never failure for a job that was not due.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseCron, dueBetween, classifyJob, jobLine } from '@/lib/ops/cron-schedule'

const at = (iso: string) => new Date(iso)

describe('parseCron and dueBetween', () => {
  it('every minute is due 60 times in an hour', () => {
    expect(dueBetween(parseCron('* * * * *'), at('2026-12-04T00:00:00Z'), at('2026-12-04T01:00:00Z'))).toBe(60)
  })
  it('every five minutes is due 288 times in a day', () => {
    expect(dueBetween(parseCron('*/5 * * * *'), at('2026-12-04T00:00:00Z'), at('2026-12-05T00:00:00Z'))).toBe(288)
  })
  it('a daily job is due once in a day and never in an hour that misses its minute', () => {
    const daily = parseCron('0 21 * * *')
    expect(dueBetween(daily, at('2026-12-04T00:00:00Z'), at('2026-12-05T00:00:00Z'))).toBe(1)
    expect(dueBetween(daily, at('2026-12-04T00:00:00Z'), at('2026-12-04T20:59:00Z'))).toBe(0)
  })
  it('lists, ranges and steps: 25 4,10,16,22 and 0 20-23 on Tuesday and Thursday', () => {
    expect(dueBetween(parseCron('25 4,10,16,22 * * *'), at('2026-12-04T00:00:00Z'), at('2026-12-05T00:00:00Z'))).toBe(4)
    const digest = parseCron('0 20-23 * * 2,4')
    // 1 Dec 2026 is a Tuesday (UTC): four runs that day, none on the Wednesday.
    expect(dueBetween(digest, at('2026-12-01T00:00:00Z'), at('2026-12-02T00:00:00Z'))).toBe(4)
    expect(dueBetween(digest, at('2026-12-02T00:00:00Z'), at('2026-12-03T00:00:00Z'))).toBe(0)
  })
  it('a range with a step: 40 */6 is four a day', () => {
    expect(dueBetween(parseCron('40 */6 * * *'), at('2026-12-04T00:00:00Z'), at('2026-12-05T00:00:00Z'))).toBe(4)
  })
  it('refuses what it cannot read rather than guessing', () => {
    expect(() => parseCron('@daily')).toThrow()
    expect(() => parseCron('61 * * * *')).toThrow()
    expect(() => parseCron('* * *')).toThrow()
  })
  it('reads every schedule production runs (vercel.json)', () => {
    const crons = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { schedule: string }[] }).crons
    expect(crons.length).toBeGreaterThan(0)
    for (const c of crons) expect(() => parseCron(c.schedule), c.schedule).not.toThrow()
  })
})

describe('classifyJob', () => {
  const base = { due: 24, runs: 24, failed: 0, lastOk: true as boolean | null, ledgerSince: at('2026-12-01T00:00:00Z'), windowStart: at('2026-12-04T00:00:00Z') }
  it('Passed: every due run recorded and none failed', () => {
    expect(classifyJob(base)).toBe('Passed')
  })
  it('Not yet due: nothing was due in the window, whatever was recorded', () => {
    expect(classifyJob({ ...base, due: 0, runs: 0, lastOk: null })).toBe('Not yet due')
  })
  it('Failed: due and nothing recorded (a missed job)', () => {
    expect(classifyJob({ ...base, runs: 0, lastOk: null })).toBe('Failed')
  })
  it('Failed: the newest run failed', () => {
    expect(classifyJob({ ...base, failed: 1, lastOk: false })).toBe('Failed')
  })
  it('Partially completed: some runs failed or were missed, the newest succeeded', () => {
    expect(classifyJob({ ...base, failed: 2, lastOk: true })).toBe('Partially completed')
    expect(classifyJob({ ...base, runs: 20, lastOk: true })).toBe('Partially completed')
  })
  it('Unverified: the ledger did not exist for the whole window, so absence is not evidence', () => {
    expect(classifyJob({ ...base, runs: 0, lastOk: null, ledgerSince: at('2026-12-04T12:00:00Z') })).toBe('Unverified')
    expect(classifyJob({ ...base, runs: 0, lastOk: null, ledgerSince: null })).toBe('Unverified')
  })
})

describe('jobLine', () => {
  it('says expected, actual, failures and the newest success in one line', () => {
    expect(
      jobLine({ job: 'health-sentinel', due: 288, runs: 287, failed: 1, lastOk: true, lastSuccess: at('2026-12-04T20:55:00Z'), verdict: 'Partially completed' }),
    ).toBe('health-sentinel: Partially completed; due 288, ran 287, failed 1; last success 2026-12-04 20:55 UTC')
  })
  it('names a job that never succeeded in the window', () => {
    expect(jobLine({ job: 'weekly-digest', due: 4, runs: 0, failed: 0, lastOk: null, lastSuccess: null, verdict: 'Failed' })).toBe(
      'weekly-digest: Failed; due 4, ran 0, failed 0; no success recorded',
    )
  })
})
