import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseCron } from '@/lib/ops/cron-schedule'
import {
  OVERDUE_GRACE_MINUTES,
  checkOverdueJobs,
  jobsToCheck,
  latestDueAtOrBefore,
  overdueVerdict,
} from '@/lib/health/overdue-jobs-check'

/*
 * ABNORMAL SILENCE, WITHIN THE JOB'S OWN CADENCE (automation architecture of 5 December 2026, sections 26 and 28; master
 * order item 6; register 18.1: "Missed runs cannot be detected"). The 08:00 report judges every job over a day, so a job
 * that stopped was seen the next morning at the earliest. The five minute sentinel now asks, for each job vercel.json
 * schedules, whether a run is recorded since the latest time it was due, once that time is OVERDUE_GRACE_MINUTES past.
 */

const at = (iso: string) => new Date(iso)

describe('latestDueAtOrBefore walks back whole UTC minutes to the schedule', () => {
  it('a minute job is due at the minute itself; a five minute job at the last multiple of five', () => {
    expect(latestDueAtOrBefore(parseCron('* * * * *'), at('2026-12-05T05:07:30Z'), 60)?.toISOString()).toBe('2026-12-05T05:07:00.000Z')
    expect(latestDueAtOrBefore(parseCron('*/5 * * * *'), at('2026-12-05T05:07:30Z'), 60)?.toISOString()).toBe('2026-12-05T05:05:00.000Z')
  })

  it('a daily job is found up to a day back, and nothing beyond the lookback', () => {
    expect(latestDueAtOrBefore(parseCron('0 21 * * *'), at('2026-12-05T05:00:00Z'), 24 * 60)?.toISOString()).toBe('2026-12-04T21:00:00.000Z')
    expect(latestDueAtOrBefore(parseCron('0 21 * * 1'), at('2026-12-05T05:00:00Z'), 24 * 60)).toBeNull()
  })
})

describe('jobsToCheck: what was due long enough ago to have run', () => {
  const crons = [
    { path: '/api/cron/queue-admit', schedule: '* * * * *' },
    { path: '/api/cron/health-heartbeat', schedule: '0 21 * * *' },
    { path: '/api/cron/weekly-digest', schedule: '0 20 * * 2' },
  ]

  it('each job at its latest due time no later than now less the grace; one not due within the day is left to the 08:00 report', () => {
    const now = at('2026-12-05T05:07:30Z')
    const jobs = jobsToCheck(crons, now, at('2026-12-01T00:00:00Z'))
    expect(jobs.map((j) => [j.job, j.dueAt.toISOString()])).toEqual([
      ['queue-admit', new Date(Date.UTC(2026, 11, 5, 5, 7 - OVERDUE_GRACE_MINUTES)).toISOString()],
      ['health-heartbeat', '2026-12-04T21:00:00.000Z'],
    ])
  })

  it('a due time before the ledger began is not judged: no record could exist', () => {
    const jobs = jobsToCheck(crons, at('2026-12-05T05:07:30Z'), at('2026-12-05T02:00:00Z'))
    expect(jobs.map((j) => j.job)).toEqual(['queue-admit'])
  })
})

describe('overdueVerdict: a job with no run since it was due is named, a failed read is never a pass', () => {
  const now = at('2026-12-05T05:30:00Z')
  const due = at('2026-12-04T21:00:00Z')

  it('every job ran: ok, with how many were judged', () => {
    const r = overdueVerdict([{ job: 'health-heartbeat', dueAt: due, ran: true }], now)
    expect(r).toMatchObject({ id: 'jobs_overdue', severity: 'warning', ok: true })
    expect(r.detail).toContain('1 job')
  })

  it('a job with no recorded run since its due time is overdue, named with that time in Melbourne', () => {
    const r = overdueVerdict(
      [
        { job: 'health-heartbeat', dueAt: due, ran: false },
        { job: 'queue-admit', dueAt: at('2026-12-05T05:20:00Z'), ran: true },
      ],
      now,
    )
    expect(r.ok).toBe(false)
    expect(r.detail).toContain('health-heartbeat')
    expect(r.detail).toContain('5 Dec 2026, 08:00')
    expect(r.detail).toContain('510 minutes ago')
    expect(r.detail).not.toContain('queue-admit')
    expect(r.action).toContain('cron_runs')
  })

  it('a read that failed fails the check and says which', () => {
    const r = overdueVerdict([{ job: 'queue-admit', dueAt: due, error: 'timeout' }], now)
    expect(r.ok).toBe(false)
    expect(r.detail).toContain('could not be read')
    expect(r.detail).toContain('queue-admit')
  })

  it('nothing due in the lookback is ok, and says so', () => {
    expect(overdueVerdict([], now)).toMatchObject({ ok: true })
  })
})

/** A client that answers the two reads the check makes: the ledger's first row, and one job's runs since a time. */
function fakeAdmin(opts: { first: string | null; ranSince: Record<string, string | null>; failJob?: string }) {
  const asked: string[] = []
  const admin = {
    from(table: string) {
      expect(table).toBe('cron_runs')
      const filters: Record<string, string> = {}
      const q = {
        select() { return q },
        eq(col: string, v: string) { filters[col] = v; return q },
        gte(col: string, v: string) { filters[`${col}>=`] = v; return q },
        order() { return q },
        limit() {
          if (!filters.job) return Promise.resolve({ data: opts.first ? [{ started_at: opts.first }] : [], error: null })
          asked.push(`${filters.job} since ${filters['started_at>=']}`)
          if (filters.job === opts.failJob) return Promise.resolve({ data: null, error: { message: 'canceling statement due to statement timeout' } })
          const last = opts.ranSince[filters.job] ?? null
          return Promise.resolve({ data: last && last >= filters['started_at>='] ? [{ started_at: last }] : [], error: null })
        },
      }
      return q
    },
  }
  return { admin, asked }
}

describe('checkOverdueJobs reads one row per job through the job and start index', () => {
  const crons = [
    { path: '/api/cron/queue-admit', schedule: '* * * * *' },
    { path: '/api/cron/health-heartbeat', schedule: '0 21 * * *' },
  ]
  const now = at('2026-12-05T05:30:00Z')

  it('a job silent since its due time is overdue; one that ran is not; each read asks from its own due time', async () => {
    const { admin, asked } = fakeAdmin({ first: '2026-12-01T00:00:00Z', ranSince: { 'queue-admit': '2026-12-05T05:20:05Z', 'health-heartbeat': '2026-12-04T20:59:00Z' } })
    const r = await checkOverdueJobs(admin as never, now, crons)
    expect(r.ok).toBe(false)
    expect(r.detail).toContain('health-heartbeat')
    expect(r.detail).not.toContain('queue-admit')
    expect(asked).toEqual(['queue-admit since 2026-12-05T05:19:30.000Z', 'health-heartbeat since 2026-12-04T20:59:30.000Z'])
  })

  it('a job whose read fails fails the check; the other jobs are still judged', async () => {
    const { admin } = fakeAdmin({ first: '2026-12-01T00:00:00Z', ranSince: { 'health-heartbeat': '2026-12-04T21:00:04Z' }, failJob: 'queue-admit' })
    const r = await checkOverdueJobs(admin as never, now, crons)
    expect(r.ok).toBe(false)
    expect(r.detail).toContain('could not be read')
    expect(r.detail).toContain('queue-admit')
    expect(r.detail).not.toContain('overdue: health-heartbeat')
  })

  it('the five minute battery runs it, so the sentinel records it every five minutes', () => {
    const src = readFileSync(join(process.cwd(), 'src/lib/health/checks.ts'), 'utf8')
    const body = src.slice(src.indexOf('export async function runAllChecks('))
    expect(body).toContain("timed('jobs_overdue', () => checkOverdueJobs(createAdminClient()))")
  })

  it('an empty ledger judges nothing and says so, never a pass on no evidence', async () => {
    const { admin } = fakeAdmin({ first: null, ranSince: {} })
    const r = await checkOverdueJobs(admin as never, now, crons)
    expect(r.ok).toBe(true)
    expect(r.skipped).toBe(true)
    expect(r.detail).toContain('no run recorded yet')
  })
})
