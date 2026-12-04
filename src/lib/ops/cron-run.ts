import 'server-only'
import type { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * EVERY SCHEDULED JOB RECORDS ITS OWN RUN (founder directive of 5 December 2026, sections 10, 18, 19 and 20).
 *
 * Read on production on 5 December 2026 (EVIDENCE/EL-5DEC/state): of the 34 jobs vercel.json schedules, 6 wrote a run
 * record and 28 wrote nothing, so a missed or failing run of those 28 was invisible and the daily report could only
 * stay silent about them. Every cron route's handler is now wrapped here, once: the job's name, when it started and
 * ended, the HTTP status it answered, whether that was a success, and the first part of what it said, into cron_runs.
 * The daily checklist (src/lib/ops/cron-schedule.ts, the morning report) compares these rows with each schedule.
 *
 * A 401 is not recorded: it is a caller without the cron secret, never Vercel's own call, and recording it would let a
 * stranger write rows. A missing secret on production therefore shows as every run MISSED, which is what it is.
 * A record that cannot be written is said in the log and never changes the job's answer: the work is already done.
 * tests/unit/ops/every-cron-records-its-run.test.ts fails the build if a scheduled route is not wrapped.
 */

export type CronRunRow = {
  job: string
  started_at: string
  ended_at: string
  http_status: number
  ok: boolean
  summary: string
}

/** The row a finished run writes. Pure. */
export function cronRunRow(job: string, startedAt: Date, endedAt: Date, status: number, body: string): CronRunRow {
  return {
    job,
    started_at: startedAt.toISOString(),
    ended_at: endedAt.toISOString(),
    http_status: status,
    ok: status < 400,
    summary: body.replace(/\s+/g, ' ').trim().slice(0, 500) || `HTTP ${status}`,
  }
}

type Handler = (request: NextRequest) => Promise<Response> | Response

export function withCronRun(job: string, handler: Handler): (request: NextRequest) => Promise<Response> {
  return async (request: NextRequest) => {
    const startedAt = new Date()
    let response: Response
    try {
      response = await handler(request)
    } catch (fault) {
      await write(cronRunRow(job, startedAt, new Date(), 500, `threw: ${fault instanceof Error ? fault.message : String(fault)}`))
      throw fault
    }
    if (response.status !== 401) {
      let body = ''
      try {
        body = await response.clone().text()
      } catch {
        body = ''
      }
      await write(cronRunRow(job, startedAt, new Date(), response.status, body))
    }
    return response
  }
}

async function write(row: CronRunRow): Promise<void> {
  try {
    const { error } = await createAdminClient().from('cron_runs').insert(row)
    if (error) console.error(`[cron-run] the run of ${row.job} was not recorded: ${error.code ?? ''} ${error.message}`)
  } catch (fault) {
    console.error(`[cron-run] the run of ${row.job} was not recorded:`, fault)
  }
}
