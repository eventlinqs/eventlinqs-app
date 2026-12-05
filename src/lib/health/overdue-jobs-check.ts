import type { HealthResult } from '@/lib/health/result'
import type { createAdminClient } from '@/lib/supabase/admin'
import vercelConfig from '../../../vercel.json'
import { dueAt, parseCron, type CronSpec } from '@/lib/ops/cron-schedule'

/**
 * ABNORMAL SILENCE, CAUGHT WITHIN THE JOB'S OWN CADENCE (automation architecture of 5 December 2026, section 28: "The
 * system must not require several days of silence before recognising an operational problem"; section 26: "A workflow
 * with successful invocations but no intended output must be detectable"; master order item 6).
 *
 * The 08:00 report judges every job over the last day (src/lib/ops/job-checklist.ts), so a job that stopped was seen the
 * next morning at the earliest. This check runs in the five minute sentinel: for each job vercel.json schedules, the
 * latest time it was due, once OVERDUE_GRACE_MINUTES have passed, and whether cron_runs holds a run that started since.
 * None is OVERDUE, a failed check, so the sentinel's run lands in the day view's Exceptions within minutes
 * (src/lib/admin/ops-day-read.ts, health_sentinel_runs where ok is false) and in the next heartbeat. A warning, not an
 * email to Lawal: the engine and the admin read it (LAW 54).
 *
 * THE GRACE. A run's row is written when it ends (src/lib/ops/cron-run.ts), the longest a cron route may run is 300
 * seconds (the routes that declare a maxDuration declare 300 or 60; the rest take the platform's default of 300), and
 * Vercel's Pro plan schedules "Per-minute" (https://vercel.com/docs/cron-jobs/usage-and-pricing, fetched 5 December
 * 2026). Ten minutes covers both with room. A run killed at its limit writes no row and so reads overdue, which it is.
 *
 * WHAT IT DOES NOT JUDGE. A job whose latest due time is more than OVERDUE_LOOKBACK_HOURS back (a weekly job between its
 * days) is left to the 08:00 report; a due time before the ledger's first row cannot have a record, so it is not judged;
 * whether a run that ran succeeded is the report's question, not silence. One read per job, through the (job,
 * started_at desc) index of migration 20261205020001: a whole day of cron_runs is about 6,400 rows, too many to read
 * every five minutes.
 */
export const OVERDUE_GRACE_MINUTES = 10
export const OVERDUE_LOOKBACK_HOURS = 24
/** A run that started this long before its due minute still counts for it: two clocks, one platform. */
const START_SLACK_MS = 30_000

const BASE = { id: 'jobs_overdue', label: 'Scheduled jobs ran when due', severity: 'warning' as const }

type Cron = { readonly path: string; readonly schedule: string }
export type JobDue = { readonly job: string; readonly dueAt: Date }
export type JobRead = (JobDue & { readonly ran: boolean }) | (JobDue & { readonly error: string })

/** The latest whole UTC minute at or before t when the schedule was due, looking back at most lookbackMinutes. Pure. */
export function latestDueAtOrBefore(spec: CronSpec, t: Date, lookbackMinutes: number): Date | null {
  const start = Math.floor(t.getTime() / 60_000) * 60_000
  for (let i = 0; i <= lookbackMinutes; i++) {
    const at = new Date(start - i * 60_000)
    if (dueAt(spec, at)) return at
  }
  return null
}

/** Each job whose latest due time is at least the grace old, within the lookback and on or after the ledger began. Pure. */
export function jobsToCheck(crons: readonly Cron[], now: Date, ledgerSince: Date | null): JobDue[] {
  if (!ledgerSince) return []
  const judgedAt = new Date(now.getTime() - OVERDUE_GRACE_MINUTES * 60_000)
  const out: JobDue[] = []
  for (const c of crons) {
    const job = c.path.split('/').filter(Boolean).pop() ?? c.path
    const due = latestDueAtOrBefore(parseCron(c.schedule), judgedAt, OVERDUE_LOOKBACK_HOURS * 60)
    if (due && due.getTime() >= ledgerSince.getTime()) out.push({ job, dueAt: due })
  }
  return out
}

const melbourne = (d: Date) =>
  new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'medium', timeStyle: 'short', hour12: false }).format(d)

/** The verdict from each job's read. Overdue and unreadable jobs fail it, each named; nothing due is a pass. Pure. */
export function overdueVerdict(reads: readonly JobRead[], now: Date): HealthResult {
  const ago = (d: Date) => Math.max(0, Math.round((now.getTime() - d.getTime()) / 60_000))
  const failedReads = reads.filter((r): r is JobDue & { error: string } => 'error' in r)
  const overdue = reads.filter((r): r is JobDue & { ran: boolean } => 'ran' in r && !r.ran)
  if (failedReads.length === 0 && overdue.length === 0) {
    return { ...BASE, ok: true, detail: `${reads.length} job${reads.length === 1 ? '' : 's'} due in the last ${OVERDUE_LOOKBACK_HOURS} hours ran after ${reads.length === 1 ? 'its' : 'each'} latest due time.` }
  }
  const parts: string[] = []
  if (overdue.length > 0) parts.push(`overdue: ${overdue.map((r) => `${r.job} (due ${melbourne(r.dueAt)} Melbourne, ${ago(r.dueAt)} minutes ago, no run recorded since)`).join('; ')}`)
  if (failedReads.length > 0) parts.push(`could not be read: ${failedReads.map((r) => `${r.job} (${r.error.slice(0, 120)})`).join('; ')}`)
  return {
    ...BASE,
    ok: false,
    detail: `${parts.join('. ')}.`,
    probableCause: overdue.length > 0
      ? 'The job was not invoked at its time (its schedule in vercel.json, the deployment, the platform), or it ran and was stopped before it recorded its run.'
      : 'The cron_runs read failed, so silence could not be told apart from a run.',
    action: 'Read cron_runs for the job named, newest first, and the deployment\'s function logs for its route; if it was not invoked, call the route once with the cron secret and watch its row arrive.',
  }
}

type Admin = ReturnType<typeof createAdminClient>
type Rows = PromiseLike<{ data: { started_at: string }[] | null; error: { message: string } | null }>

const SCHEDULED: readonly Cron[] = (vercelConfig as { crons?: Cron[] }).crons ?? []

/** Every scheduled job judged against production's cron_runs. A read that fails is a failed check, never a pass. */
export async function checkOverdueJobs(admin: Admin, now: Date = new Date(), crons: readonly Cron[] = SCHEDULED): Promise<HealthResult> {
  try {
    const first = await (admin.from('cron_runs').select('started_at').order('started_at', { ascending: true }).limit(1) as unknown as Rows)
    if (first.error) return overdueVerdict([{ job: 'cron_runs', dueAt: now, error: first.error.message }], now)
    const since = first.data?.[0]?.started_at
    if (!since) return { ...BASE, ok: true, skipped: true, detail: 'cron_runs has no run recorded yet, so no job can be judged overdue.' }
    const due = jobsToCheck(crons, now, new Date(since))
    const reads = await Promise.all(
      due.map(async (d): Promise<JobRead> => {
        try {
          const q = admin
            .from('cron_runs')
            .select('started_at')
            .eq('job', d.job)
            .gte('started_at', new Date(d.dueAt.getTime() - START_SLACK_MS).toISOString())
            .order('started_at', { ascending: false })
            .limit(1) as unknown as Rows
          const { data, error } = await q
          if (error) return { ...d, error: error.message }
          return { ...d, ran: (data ?? []).length > 0 }
        } catch (fault) {
          return { ...d, error: fault instanceof Error ? fault.message : String(fault) }
        }
      }),
    )
    return overdueVerdict(reads, now)
  } catch (fault) {
    return overdueVerdict([{ job: 'cron_runs', dueAt: now, error: fault instanceof Error ? fault.message : String(fault) }], now)
  }
}
