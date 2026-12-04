import { parseCron, dueBetween, classifyJob, jobLine, type JobVerdict } from './cron-schedule'

/**
 * THE DAILY OPERATIONAL CHECKLIST, EVERY SCHEDULED JOB (founder directive of 5 December 2026, section 19): for each job
 * vercel.json schedules, the runs due in the last 24 hours against the runs it recorded in cron_runs, its failures, its
 * newest success and its verdict. Read by the morning report (src/app/api/cron/health-heartbeat/route.ts), which the
 * founder receives by email without opening the admin. Built only from recorded runs: a job with nothing recorded is
 * Failed when the ledger covered the window and Unverified when it did not, never Passed.
 */

export type JobRunRow = { readonly job: string; readonly started_at: string; readonly ok: boolean }

export type JobChecklist = {
  readonly summary: string
  /** Jobs needing attention first (Failed, Partially completed, Unverified), each with its line. */
  readonly attention: readonly string[]
  /** The jobs that passed or were not due, by name, in one line. */
  readonly quiet: string
  readonly counts: Readonly<Record<JobVerdict, number>>
}

const ORDER: readonly JobVerdict[] = ['Failed', 'Partially completed', 'Unverified', 'Passed', 'Not yet due']

/** Pure: the checklist from the schedules, the window's recorded runs and when the ledger began. */
export function buildJobChecklist(input: {
  readonly crons: readonly { readonly path: string; readonly schedule: string }[]
  readonly rows: readonly JobRunRow[]
  readonly ledgerSince: Date | null
  readonly now: Date
  readonly windowHours?: number
}): JobChecklist {
  const windowStart = new Date(input.now.getTime() - (input.windowHours ?? 24) * 3600e3)
  const byJob = new Map<string, JobRunRow[]>()
  for (const r of input.rows) {
    const t = new Date(r.started_at)
    if (t < windowStart || t >= input.now) continue
    const list = byJob.get(r.job) ?? []
    list.push(r)
    byJob.set(r.job, list)
  }
  const counts: Record<JobVerdict, number> = { Passed: 0, Failed: 0, 'Partially completed': 0, 'Not yet due': 0, Unverified: 0 }
  const judged: { verdict: JobVerdict; job: string; line: string }[] = []
  for (const c of input.crons) {
    const job = c.path.split('/').filter(Boolean).pop() ?? c.path
    const due = dueBetween(parseCron(c.schedule), windowStart, input.now)
    const runs = (byJob.get(job) ?? []).slice().sort((a, b) => a.started_at.localeCompare(b.started_at))
    const failed = runs.filter((r) => !r.ok).length
    const last = runs.at(-1)
    const lastSuccess = runs.filter((r) => r.ok).at(-1)
    const verdict = classifyJob({ due, runs: runs.length, failed, lastOk: last ? last.ok : null, ledgerSince: input.ledgerSince, windowStart })
    counts[verdict]++
    judged.push({
      verdict,
      job,
      line: jobLine({ job, due, runs: runs.length, failed, lastOk: last ? last.ok : null, lastSuccess: lastSuccess ? new Date(lastSuccess.started_at) : null, verdict }),
    })
  }
  judged.sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) || a.job.localeCompare(b.job))
  const summary =
    `${input.crons.length} scheduled jobs, last ${input.windowHours ?? 24} hours: ` +
    ORDER.filter((v) => counts[v] > 0).map((v) => `${counts[v]} ${v}`).join(', ')
  const attention = judged.filter((j) => j.verdict === 'Failed' || j.verdict === 'Partially completed' || j.verdict === 'Unverified').map((j) => j.line)
  const passed = judged.filter((j) => j.verdict === 'Passed').map((j) => j.job)
  const notDue = judged.filter((j) => j.verdict === 'Not yet due').map((j) => j.job)
  const quiet = [passed.length ? `Passed: ${passed.join(', ')}` : '', notDue.length ? `Not yet due: ${notDue.join(', ')}` : ''].filter(Boolean).join('. ')
  return { summary, attention, quiet, counts }
}
