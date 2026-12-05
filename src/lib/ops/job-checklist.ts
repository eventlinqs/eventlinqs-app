import { parseCron, dueBetween, classifyJob, jobLine, type JobVerdict } from './cron-schedule'
import { combineDeclared, declaredOutcome } from './declared-outcome'

/**
 * THE DAILY OPERATIONAL CHECKLIST, EVERY SCHEDULED JOB (founder directive of 5 December 2026, section 19): for each job
 * vercel.json schedules, the runs due in the last 24 hours against the runs it recorded in cron_runs, its failures, its
 * newest success and its verdict. Read by the morning report (src/app/api/cron/health-heartbeat/route.ts), which the
 * founder receives by email without opening the admin. Built only from recorded runs: a job with nothing recorded is
 * FAIL when the ledger covered the window and UNVERIFIED when it did not, never PASS. The spec's statuses (section 30):
 * NO_ELIGIBLE_INPUT, BLOCKED_EXTERNAL and BLOCKED_AUTHORITY come only from what the runs declared (./declared-outcome.ts).
 */

export type JobRunRow = { readonly job: string; readonly started_at: string; readonly ok: boolean; readonly summary?: string | null }

export type JobChecklist = {
  readonly summary: string
  /** Jobs needing attention first (FAIL, PARTIAL, UNVERIFIED, BLOCKED_EXTERNAL, BLOCKED_AUTHORITY), each with its line. */
  readonly attention: readonly string[]
  /** The jobs that passed, had nothing eligible, or were not due, by name, in one line. */
  readonly quiet: string
  readonly counts: Readonly<Record<JobVerdict, number>>
}

const ORDER: readonly JobVerdict[] = ['FAIL', 'PARTIAL', 'UNVERIFIED', 'BLOCKED_EXTERNAL', 'BLOCKED_AUTHORITY', 'NO_ELIGIBLE_INPUT', 'PASS', 'NOT_DUE']
const ATTENTION: ReadonlySet<JobVerdict> = new Set(['FAIL', 'PARTIAL', 'UNVERIFIED', 'BLOCKED_EXTERNAL', 'BLOCKED_AUTHORITY'])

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
  const counts = Object.fromEntries(ORDER.map((v) => [v, 0])) as Record<JobVerdict, number>
  const judged: { verdict: JobVerdict; job: string; line: string }[] = []
  for (const c of input.crons) {
    const job = c.path.split('/').filter(Boolean).pop() ?? c.path
    const due = dueBetween(parseCron(c.schedule), windowStart, input.now)
    const runs = (byJob.get(job) ?? []).slice().sort((a, b) => a.started_at.localeCompare(b.started_at))
    const failed = runs.filter((r) => !r.ok).length
    const last = runs.at(-1)
    const lastSuccess = runs.filter((r) => r.ok).at(-1)
    const declared = combineDeclared(runs.filter((r) => r.ok).map((r) => declaredOutcome(r.summary)))
    const verdict = classifyJob({ due, runs: runs.length, failed, lastOk: last ? last.ok : null, ledgerSince: input.ledgerSince, windowStart, declared })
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
  const attention = judged.filter((j) => ATTENTION.has(j.verdict)).map((j) => j.line)
  const quiet = ORDER.filter((v) => !ATTENTION.has(v))
    .map((v) => [v, judged.filter((j) => j.verdict === v).map((j) => j.job)] as const)
    .filter(([, jobs]) => jobs.length > 0)
    .map(([v, jobs]) => `${v}: ${jobs.join(', ')}`)
    .join('. ')
  return { summary, attention, quiet, counts }
}
