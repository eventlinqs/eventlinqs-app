/**
 * Every scheduled job has its catalogue entry, and nothing else does (founder directive of 5 December 2026, sections 8
 * and 10): a job added to vercel.json without its purpose and dependencies fails here, as does an entry for a job no
 * longer scheduled.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { JOB_CATALOGUE, SCHEDULED_JOBS, jobOfPath } from '@/lib/ops/job-catalogue'

const crons = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { path: string; schedule: string }[] }).crons

describe('the job catalogue', () => {
  it('lists exactly the jobs vercel.json schedules, with their schedules', () => {
    expect(SCHEDULED_JOBS.map((j) => j.job).sort()).toEqual(crons.map((c) => jobOfPath(c.path)).sort())
    expect(Object.keys(JOB_CATALOGUE).sort()).toEqual(crons.map((c) => jobOfPath(c.path)).sort())
    for (const c of crons) expect(SCHEDULED_JOBS.find((j) => j.path === c.path)?.schedule).toBe(c.schedule)
  })
  it('each entry says what the job is for, what it needs and what reads it, in plain words', () => {
    for (const [job, e] of Object.entries(JOB_CATALOGUE)) {
      expect(e.purpose.length, job).toBeGreaterThan(30)
      expect(e.needs.length, job).toBeGreaterThan(0)
      expect(e.feeds.length, job).toBeGreaterThan(3)
      expect(`${e.purpose} ${e.feeds}`, job).not.toMatch(/[\u2013\u2014]| - /)
    }
  })
  it('a job is named by the last part of its route', () => {
    expect(jobOfPath('/api/cron/social-publish')).toBe('social-publish')
  })
})
