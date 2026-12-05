import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { melbourneDay } from '@/lib/listings/discovery-day'
import { calendarHref } from '@/lib/admin/ops-day'
import { readJobsBetween } from '@/lib/admin/ops-day-read'
import type { JobVerdict } from '@/lib/ops/cron-schedule'
import { PageHeader } from '@/components/admin/ui/admin-kit'
import { JobsTable } from '@/components/admin/jobs-table'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Scheduled jobs | EventLinqs Admin',
  robots: { index: false, follow: false },
}

/**
 * /admin/automation/jobs, EVERY SCHEDULED JOB OVER THE LAST 24 HOURS (founder directive of 5 December 2026, sections 10
 * and 19): the same window and the same verdicts the 08:00 report sends, read now from cron_runs, the jobs needing
 * attention first. Each job leads to its own page; any one day is on the operations calendar's automation tab.
 */
export default async function ScheduledJobsPage() {
  const session = await requireAdminSession()
  if (!can(session, 'admin.dashboard.view')) redirect('/admin')
  await recordAuditEvent({ action: 'admin.automation.jobs.view', session })
  const now = new Date()
  const today = melbourneDay(now)
  let jobs: Awaited<ReturnType<typeof readJobsBetween>> | null = null
  let failed: string | null = null
  try {
    jobs = await readJobsBetween(createAdminClient(), new Date(now.getTime() - 24 * 3600e3), now)
  } catch (err) {
    failed = err instanceof Error ? err.message : String(err)
  }
  const by = (v: JobVerdict) => (jobs ?? []).filter((j) => j.verdict === v).length
  return (
    <div>
      <PageHeader
        eyebrow="Automation"
        title="Every scheduled job, last 24 hours"
        description={
          jobs
            ? `${jobs.length} jobs: ${by('FAIL')} FAIL, ${by('PARTIAL')} PARTIAL, ${by('UNVERIFIED')} UNVERIFIED, ${by('BLOCKED_EXTERNAL') + by('BLOCKED_AUTHORITY')} BLOCKED, ${by('PASS')} PASS, ${by('NO_ELIGIBLE_INPUT')} NO_ELIGIBLE_INPUT, ${by('NOT_DUE')} NOT_DUE. Read now from each job's own runs; a job is never called passed without them.`
            : undefined
        }
        action={
          <Link prefetch={false} href={calendarHref({ day: today, tab: 'automation' })} className="text-sm font-semibold text-[var(--admin-ink)] underline underline-offset-2">
            One day at a time
          </Link>
        }
      />
      {failed ? (
        <p role="status" className="rounded-xl border border-rose-300/60 bg-rose-50 p-4 text-sm text-rose-900">
          The scheduled jobs could not be read: {failed}
        </p>
      ) : (
        <JobsTable jobs={jobs ?? []} day={today} caption="Every scheduled job over the last 24 hours" />
      )}
    </div>
  )
}
