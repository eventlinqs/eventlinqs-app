import type { ReactNode } from 'react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { nextRun } from '@/lib/admin/automation-math'
import { melbourneDay, melbourneDayBounds } from '@/lib/listings/discovery-day'
import { calendarHref, dayWords, melbourneStamp, melbourneTime, pagesOf, parseDay, parsePage, shiftDay, PAGE_SIZE } from '@/lib/admin/ops-day'
import { readJobsOfDay, readLedgerSince, sourcesOf, readSourcePage } from '@/lib/admin/ops-day-read'
import { JOB_CATALOGUE, SCHEDULED_JOBS } from '@/lib/ops/job-catalogue'
import { dueBetween, parseCron } from '@/lib/ops/cron-schedule'
import { PageHeader, StatusChip, type ChipTone } from '@/components/admin/ui/admin-kit'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Scheduled job | EventLinqs Admin',
  robots: { index: false, follow: false },
}

/**
 * /admin/automation/jobs/[job], ONE SCHEDULED JOB IN FULL (founder directive of 5 December 2026, section 8: "workflow
 * purpose, trigger, execution schedule, last execution, next expected execution, actual result, failure information,
 * recovery status, dependencies, supporting evidence"). Everything is read now: the schedule from vercel.json as
 * deployed, the purpose and dependencies from src/lib/ops/job-catalogue.ts, and every figure from the job's own runs in
 * cron_runs (src/lib/ops/cron-run.ts writes one row per run). A job with no recorded run is never shown as working.
 */

type Run = { id: string; started_at: string; ended_at: string; http_status: number; ok: boolean; summary: string }

const LINE = 'border-[var(--admin-line)]'

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className={`grid grid-cols-1 gap-1 border-b ${LINE} py-3 last:border-b-0 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-4`}>
      <dt className="text-sm font-semibold text-[var(--admin-ink)]">{term}</dt>
      <dd className="min-w-0 break-words text-sm text-[var(--admin-soft)]">{children}</dd>
    </div>
  )
}

function stamp(iso: string | null, day: string): string {
  return iso ? melbourneStamp(iso, day) : 'none recorded'
}

export default async function ScheduledJobPage({ params, searchParams }: { params: Promise<{ job: string }>; searchParams: Promise<{ date?: string; page?: string }> }) {
  const session = await requireAdminSession()
  if (!can(session, 'admin.dashboard.view')) redirect('/admin')
  const { job: raw } = await params
  const job = decodeURIComponent(raw)
  const cron = SCHEDULED_JOBS.find((c) => c.job === job)
  if (!cron) notFound()
  const sp = await searchParams
  const now = new Date()
  const today = melbourneDay(now)
  const day = parseDay(sp.date, now)
  const page = parsePage(sp.page)
  await recordAuditEvent({ action: 'admin.automation.job.view', targetType: 'cron_job', targetId: job, session, metadata: { day } })

  const entry = JOB_CATALOGUE[job]
  const db = createAdminClient()
  const runsSource = sourcesOf('automation').find((s) => s.key === 'runs')
  const weekDays = Array.from({ length: 7 }, (_, i) => shiftDay(today, i - 6))

  const [jobsRead, newestRead, newestFailRead, newestOkRead, ledgerRead, weekRead, pageRead] = await Promise.allSettled([
    readJobsOfDay(db, day, now),
    db.from('cron_runs').select('id, started_at, ended_at, http_status, ok, summary').eq('job', job).order('started_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('cron_runs').select('id, started_at, ended_at, http_status, ok, summary').eq('job', job).eq('ok', false).order('started_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('cron_runs').select('started_at').eq('job', job).eq('ok', true).order('started_at', { ascending: false }).limit(1).maybeSingle(),
    readLedgerSince(db),
    Promise.all(
      weekDays.map(async (d) => {
        const { from, to } = melbourneDayBounds(d)
        const [all, bad] = await Promise.all([
          db.from('cron_runs').select('id', { count: 'exact', head: true }).eq('job', job).gte('started_at', from).lt('started_at', to),
          db.from('cron_runs').select('id', { count: 'exact', head: true }).eq('job', job).eq('ok', false).gte('started_at', from).lt('started_at', to),
        ])
        if (all.error || bad.error) throw new Error((all.error ?? bad.error)?.message)
        const end = new Date(Math.min(Date.parse(to), now.getTime()))
        return { day: d, runs: all.count ?? 0, failed: bad.count ?? 0, due: end > new Date(from) ? dueBetween(parseCron(cron.schedule), new Date(from), end) : 0 }
      }),
    ),
    runsSource ? readSourcePage(db, { ...runsSource, where: (q) => q.eq('job', job) }, day, page, '') : Promise.resolve({ rows: [], total: 0, failed: 'no runs source' }),
  ])

  const value = <T,>(r: PromiseSettledResult<T>): T | null => (r.status === 'fulfilled' ? r.value : null)
  const why = (r: PromiseSettledResult<unknown>): string | null => (r.status === 'rejected' ? (r.reason instanceof Error ? r.reason.message : String(r.reason)) : null)
  const asRun = (r: PromiseSettledResult<{ data: unknown; error: { message: string } | null }>): Run | null => {
    const v = value(r)
    return v && !v.error ? (v.data as Run | null) : null
  }
  const ofDay = value(jobsRead)?.find((j) => j.job === job) ?? null
  const newest = asRun(newestRead as PromiseSettledResult<{ data: unknown; error: { message: string } | null }>)
  const newestFail = asRun(newestFailRead as PromiseSettledResult<{ data: unknown; error: { message: string } | null }>)
  const newestOk = value(newestOkRead as PromiseSettledResult<{ data: unknown; error: { message: string } | null }>)?.data as { started_at: string } | null
  const ledgerSince = value(ledgerRead)
  const week = value(weekRead)
  const runs = value(pageRead)
  const next = nextRun(cron.schedule, now)
  const recovered = newestFail ? (newestOk ? Date.parse(newestOk.started_at) > Date.parse(newestFail.started_at) : false) : null
  const verdictTone: Record<string, ChipTone> = { PASS: 'ok', FAIL: 'fault', PARTIAL: 'waits', NOT_DUE: 'off', NO_ELIGIBLE_INPUT: 'off', BLOCKED_EXTERNAL: 'waits', BLOCKED_AUTHORITY: 'waits', UNVERIFIED: 'info' }
  const { pages, showPager } = pagesOf(runs?.total ?? 0)
  const unread = [why(jobsRead), why(weekRead), why(pageRead), why(ledgerRead)].filter(Boolean)

  return (
    <div>
      <nav aria-label="Where this page sits" className="mb-4 text-sm text-[var(--admin-muted)]">
        <ol className="flex flex-wrap items-center gap-1">
          <li>
            <Link prefetch={false} href={calendarHref({ day, tab: 'automation' })} className="underline-offset-2 hover:underline">
              Automation, {dayWords(day)}
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li aria-current="page" className="font-semibold text-[var(--admin-ink)]">
            {job}
          </li>
        </ol>
      </nav>
      <PageHeader
        eyebrow={entry?.area ?? 'Scheduled job'}
        title={job}
        description={entry?.purpose ?? 'This job is scheduled in vercel.json but has no entry in the job catalogue.'}
        action={ofDay ? <StatusChip tone={verdictTone[ofDay.verdict]}>{`${ofDay.verdict} on ${day === today ? 'today' : dayWords(day)}`}</StatusChip> : undefined}
      />
      {unread.length > 0 ? (
        <p role="status" className="mb-6 rounded-xl border border-rose-300/60 bg-rose-50 p-4 text-sm text-rose-900">
          Not read: {unread.join('; ')}
        </p>
      ) : null}

      <section aria-labelledby="job-facts" className={`mb-8 rounded-xl border ${LINE} bg-[var(--admin-paper)] px-5`}>
        <h2 id="job-facts" className="sr-only">
          The job
        </h2>
        <dl>
          <Row term="Trigger">Vercel&rsquo;s scheduler calls {cron.path} with the cron secret; any other caller is refused (HTTP 401) and not recorded.</Row>
          <Row term="Schedule">
            <span className="font-mono">{cron.schedule}</span> in UTC (Vercel: &ldquo;The timezone is always UTC&rdquo;)
          </Row>
          <Row term="Next expected run">{next ? `${melbourneStamp(next.toISOString(), today)} Melbourne` : 'not computable from the schedule'}</Row>
          <Row term="Last run">
            {newest ? (
              <>
                {stamp(newest.started_at, today)}, HTTP {newest.http_status}, {newest.ok ? 'succeeded' : 'failed'}, took {Math.max(0, Math.round((Date.parse(newest.ended_at) - Date.parse(newest.started_at)) / 1000))} s
              </>
            ) : ledgerSince ? (
              'no run recorded since the run ledger began'
            ) : (
              'no run recorded yet: the run ledger has no rows'
            )}
          </Row>
          <Row term="Its result">{newest ? <span className="font-mono text-xs">{newest.summary}</span> : 'none recorded'}</Row>
          <Row term="Last failure">{newestFail ? `${stamp(newestFail.started_at, today)}, HTTP ${newestFail.http_status}: ${newestFail.summary}` : 'none recorded'}</Row>
          <Row term="Recovered">{recovered === null ? 'no failure to recover from' : recovered ? `yes, a successful run followed at ${stamp(newestOk?.started_at ?? null, today)}` : 'no successful run since the last failure'}</Row>
          <Row term="Needs">{entry ? entry.needs.join(', ') : 'not catalogued'}</Row>
          <Row term="What depends on it">{entry?.feeds ?? 'not catalogued'}</Row>
          <Row term="Where it lives">
            <span className="font-mono text-xs">src/app/api/cron/{job}/route.ts</span>, scheduled in vercel.json
          </Row>
          <Row term="If a run fails">
            Vercel does not run it again (&ldquo;Vercel will not retry an invocation if a cron job fails&rdquo;, vercel.com/docs/cron-jobs/manage-cron-jobs, read 5 December 2026): the next scheduled run is the retry, and each job reprocesses what is still outstanding. A failed run is recorded here with its status and first 500 characters.
          </Row>
          <Row term="How it is watched">Every run records itself in cron_runs; the 08:00 report names every job that failed, partly completed or did not run when due, and this page and Scheduled jobs read the same records.</Row>
          <Row term="Runs recorded since">{ledgerSince ? stamp(ledgerSince.toISOString(), today) : 'no runs recorded yet'}</Row>
        </dl>
      </section>

      <section aria-labelledby="job-week" className="mb-8">
        <h2 id="job-week" className="mb-3 font-display text-base font-semibold text-[var(--admin-ink)]">
          The last seven days
        </h2>
        {week ? (
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {week.map((w) => {
              const tone: ChipTone = w.failed > 0 ? 'fault' : w.due === 0 ? 'off' : w.runs >= w.due ? 'ok' : ledgerSince && ledgerSince <= new Date(melbourneDayBounds(w.day).from) ? 'waits' : 'info'
              return (
                <li key={w.day}>
                  <Link prefetch={false} href={`/admin/automation/jobs/${encodeURIComponent(job)}?date=${w.day}`} aria-current={w.day === day ? 'date' : undefined} className={`block min-h-[44px] rounded-xl border ${LINE} bg-[var(--admin-paper)] p-3 text-sm hover:bg-[var(--admin-tint-strong)] ${w.day === day ? 'ring-2 ring-[var(--brand-accent)]' : ''}`}>
                    <span className="block font-semibold text-[var(--admin-ink)]">{dayWords(w.day).split(' ').slice(0, 3).join(' ')}</span>
                    <span className="mt-1 block text-xs text-[var(--admin-soft)]">
                      due {w.due}, ran {w.runs}, failed {w.failed}
                    </span>
                    <span className="mt-2 block">
                      <StatusChip tone={tone}>{tone === 'ok' ? 'All ran' : tone === 'fault' ? 'Failures' : tone === 'off' ? 'Not due' : tone === 'waits' ? 'Runs missing' : 'Before the ledger'}</StatusChip>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ol>
        ) : null}
      </section>

      <section aria-labelledby="job-runs">
        <h2 id="job-runs" className="mb-3 font-display text-base font-semibold text-[var(--admin-ink)]">
          Its runs on {dayWords(day)} ({runs?.total ?? 0})
        </h2>
        {runs && runs.rows.length > 0 ? (
          <ul className={`divide-y divide-[var(--admin-line)] rounded-xl border ${LINE} bg-[var(--admin-paper)]`}>
            {runs.rows.map((r) => (
              <li key={r.key} className="px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[var(--admin-ink)]">{r.times[0]?.at ? melbourneTime(r.times[0].at) : ''}</span>
                  <StatusChip tone={r.chip.tone}>{r.chip.words}</StatusChip>
                </div>
                {r.detail ? <p className="mt-1 break-words font-mono text-xs text-[var(--admin-soft)]">{r.detail}</p> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className={`rounded-xl border border-dashed ${LINE} p-6 text-sm text-[var(--admin-soft)]`}>No run of this job is recorded on {dayWords(day)}.</p>
        )}
        {showPager ? (
          <nav aria-label={`Pages, ${page} of ${pages}`} className="mt-4 flex items-center justify-between text-sm">
            {page > 1 ? <Link prefetch={false} href={`/admin/automation/jobs/${encodeURIComponent(job)}?date=${day}&page=${page - 1}`} rel="prev" className="underline">Previous</Link> : <span />}
            <span className="text-[var(--admin-muted)]">Page {page} of {pages}, {PAGE_SIZE} to a page</span>
            {page < pages ? <Link prefetch={false} href={`/admin/automation/jobs/${encodeURIComponent(job)}?date=${day}&page=${page + 1}`} rel="next" className="underline">Next</Link> : <span />}
          </nav>
        ) : null}
      </section>
    </div>
  )
}
