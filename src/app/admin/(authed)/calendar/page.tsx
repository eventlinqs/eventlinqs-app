import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { melbourneDay } from '@/lib/listings/discovery-day'
import {
  DAY_TABS,
  PAGE_SIZE,
  calendarHref,
  cleanQuery,
  dayWords,
  melbourneStamp,
  melbourneTime,
  monthGrid,
  monthWords,
  pagesOf,
  parseDay,
  parsePage,
  parseTab,
  parseView,
  shiftDay,
  weekOf,
  type DayTab,
} from '@/lib/admin/ops-day'
import { readDayCounts, readJobsOfDay, readSourceCounts, readSourcePage, sourcesOf, type DayCounts, type DayRow } from '@/lib/admin/ops-day-read'
import type { JobVerdict } from '@/lib/ops/cron-schedule'
import { PageHeader, SECONDARY, StatCard, StatusChip } from '@/components/admin/ui/admin-kit'
import { JobsTable } from '@/components/admin/jobs-table'
import { ADMIN_CELL, ADMIN_CELL_LABEL, ADMIN_CELL_NAME, ADMIN_ROW, ADMIN_ROW_CONTROL, ADMIN_TABLE, ADMIN_TABLE_WRAP, ADMIN_TBODY, ADMIN_THEAD } from '@/components/admin/table-card'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Operations calendar | EventLinqs Admin',
  robots: { index: false, follow: false },
}

/**
 * /admin/calendar, THE OPERATIONS CALENDAR (founder directive of 5 December 2026, sections 5 to 9). Pick a day; read
 * that day's activity one tab at a time (overview, social posts, email, outreach, events, campaigns, automation,
 * approvals, exceptions), each from its own records for that day only, counted and paged on the server, every item one
 * line with its dates and a link to its full record. Week and month views give each day's counts and lead into the
 * day. Melbourne time throughout. The reads are src/lib/admin/ops-day-read.ts; the research behind the shape is
 * C:/dev/EVIDENCE/EL-5DEC/admin-research/PRINCIPLES.md.
 */

type Params = { date?: string; view?: string; tab?: string; src?: string; q?: string; page?: string }

const LINE = 'border-[var(--admin-line)]'
const PILL = 'inline-flex min-h-[44px] items-center rounded-full px-4 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]'
const PILL_ON = `${PILL} bg-[var(--admin-ink)] text-[var(--admin-paper)]`
const PILL_OFF = `${PILL} border ${LINE} text-[var(--admin-ink)] hover:bg-[var(--admin-tint-strong)]`

function DateBar({ day, view, tab, today }: { day: string; view: 'day' | 'week' | 'month'; tab: DayTab; today: string }) {
  const step = view === 'month' ? 'month' : view === 'week' ? 'week' : 'day'
  const back = view === 'month' ? shiftDay(`${day.slice(0, 8)}01`, -1) : shiftDay(day, view === 'week' ? -7 : -1)
  const fwd = view === 'month' ? shiftDay(monthGrid(day).last, 1) : shiftDay(day, view === 'week' ? 7 : 1)
  return (
    <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <nav aria-label="Move through the calendar" className="flex flex-wrap items-center gap-2">
        <Link prefetch={false} href={calendarHref({ day: back, view, tab })} className={PILL_OFF} data-press="back">
          <span aria-hidden>‹</span>&nbsp;Previous {step}
        </Link>
        <Link prefetch={false} href={calendarHref({ day: today, view, tab })} className={day === today ? PILL_ON : PILL_OFF} aria-current={day === today ? 'date' : undefined} data-press="today">
          Today
        </Link>
        <Link prefetch={false} href={calendarHref({ day: fwd, view, tab })} className={PILL_OFF} data-press="forward">
          Next {step}&nbsp;<span aria-hidden>›</span>
        </Link>
        <form action="/admin/calendar" method="get" className="flex items-center gap-2">
          <label htmlFor="calendar-date" className="sr-only">
            Go to a date
          </label>
          <input id="calendar-date" type="date" name="date" defaultValue={day} className={`min-h-[44px] rounded-full border ${LINE} bg-[var(--admin-paper)] px-4 text-sm text-[var(--admin-ink)]`} />
          {view !== 'day' ? <input type="hidden" name="view" value={view} /> : null}
          {tab !== 'overview' ? <input type="hidden" name="tab" value={tab} /> : null}
          <button type="submit" className={SECONDARY}>
            Go
          </button>
        </form>
      </nav>
      <nav aria-label="Calendar view" className="flex items-center gap-2">
        {(['day', 'week', 'month'] as const).map((v) => (
          <Link prefetch={false} key={v} href={calendarHref({ day, view: v, tab })} className={v === view ? PILL_ON : PILL_OFF} aria-current={v === view ? 'page' : undefined}>
            {v === 'day' ? 'Day' : v === 'week' ? 'Week' : 'Month'}
          </Link>
        ))}
      </nav>
    </div>
  )
}

function Unread({ what, why }: { what: string; why: string }) {
  return (
    <p role="status" className="rounded-xl border border-rose-300/60 bg-rose-50 p-4 text-sm text-rose-900">
      {what} could not be read: {why}
    </p>
  )
}

function Times({ row, day }: { row: DayRow; day: string }) {
  const shown = row.times.filter((t) => t.at)
  if (shown.length === 0) return null
  return (
    <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--admin-muted)]">
      {shown.map((t) => (
        <div key={t.label} className="flex gap-1">
          <dt>{t.label}</dt>
          <dd className="font-medium text-[var(--admin-soft)]">{melbourneDay(new Date(t.at as string)) === day ? melbourneTime(t.at as string) : melbourneStamp(t.at as string, day)}</dd>
        </div>
      ))}
    </dl>
  )
}

function RowList({ rows, day }: { rows: readonly DayRow[]; day: string }) {
  return (
    <ul className={`divide-y rounded-xl border ${LINE} bg-[var(--admin-paper)] [&>li]:border-[var(--admin-line)]`}>
      {rows.map((r) => {
        const body = (
          <>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="min-w-0 font-semibold text-[var(--admin-ink)]">{r.title}</p>
              <StatusChip tone={r.chip.tone}>{r.chip.words}</StatusChip>
            </div>
            {r.detail ? <p className="mt-1 break-words text-sm text-[var(--admin-soft)]">{r.detail}</p> : null}
            <Times row={r} day={day} />
          </>
        )
        return (
          <li key={r.key} data-row={r.key}>
            {r.href ? (
              <Link prefetch={false} href={r.href} className="block min-h-[44px] px-4 py-3 transition hover:bg-[var(--admin-tint-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-accent)]">
                {body}
              </Link>
            ) : (
              <div className="px-4 py-3">{body}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function Pager({ day, tab, src, q, page, total }: { day: string; tab: DayTab; src: string; q: string; page: number; total: number }) {
  const { pages, showPager } = pagesOf(total)
  if (!showPager) return null
  const href = (p: number) => `${calendarHref({ day, tab, q, page: p })}&src=${encodeURIComponent(src)}`
  return (
    <nav aria-label={`Pages, ${page} of ${pages}`} className="mt-4 flex items-center justify-between gap-3 text-sm">
      {page > 1 ? (
        <Link prefetch={false} href={href(page - 1)} className={PILL_OFF} rel="prev">
          ‹ Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="text-[var(--admin-muted)]">
        Page {page} of {pages}
      </span>
      {page < pages ? (
        <Link prefetch={false} href={href(page + 1)} className={PILL_OFF} rel="next">
          Next ›
        </Link>
      ) : (
        <span />
      )}
    </nav>
  )
}

const OVERVIEW_CARDS: readonly { key: keyof DayCounts; label: string; tab: DayTab; src?: string; fault?: boolean }[] = [
  { key: 'posts_due', label: 'Posts due', tab: 'social', src: 'due' },
  { key: 'posts_published', label: 'Posts published', tab: 'social', src: 'published' },
  { key: 'emails_sent', label: 'Emails sent', tab: 'email' },
  { key: 'letters_sent', label: 'Letters sent', tab: 'outreach', src: 'sent' },
  { key: 'replies', label: 'Replies received', tab: 'outreach', src: 'replies' },
  { key: 'events_starting', label: 'Events starting', tab: 'events', src: 'starts' },
  { key: 'events_published', label: 'Events published', tab: 'events', src: 'published' },
  { key: 'approvals', label: 'Approvals given', tab: 'approvals' },
  { key: 'runs', label: 'Job runs', tab: 'automation' },
  { key: 'runs_failed', label: 'Failed job runs', tab: 'exceptions', src: 'runs', fault: true },
  { key: 'checks_failed', label: 'Failed checks', tab: 'exceptions', src: 'checks', fault: true },
  { key: 'phases_failed', label: 'Failed phases', tab: 'exceptions', src: 'phases', fault: true },
]

async function Overview({ day, today, allowed }: { day: string; today: string; allowed: ReadonlySet<DayTab> }) {
  let counts: DayCounts | null = null
  let failed: string | null = null
  try {
    counts = (await readDayCounts(createAdminClient(), day, day))[0] ?? null
  } catch (err) {
    failed = err instanceof Error ? err.message : String(err)
  }
  if (failed) return <Unread what="The day's counts" why={failed} />
  return (
    <div className="space-y-6">
      {day === today ? (
        <p className={`rounded-xl border ${LINE} bg-[var(--admin-paper)] p-4 text-sm text-[var(--admin-soft)]`}>
          What waits for a person right now is on <Link prefetch={false} href="/admin/today" className="font-semibold text-[var(--admin-ink)] underline underline-offset-2">Today</Link>; this page is what the day held.
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {OVERVIEW_CARDS.filter((c) => allowed.has(c.tab)).map((c) => {
          const n = Number(counts?.[c.key] ?? 0)
          return (
            <Link prefetch={false} key={c.key} href={`${calendarHref({ day, tab: c.tab })}${c.src ? `&src=${c.src}` : ''}`} className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]" data-card={c.key}>
              <StatCard label={c.label} value={<span className={c.fault && n > 0 ? 'text-rose-700' : undefined}>{n}</span>} />
            </Link>
          )
        })}
      </div>
    </div>
  )
}

async function TabBody({ day, tab, src, q, page, now }: { day: string; tab: DayTab; src: string | undefined; q: string; page: number; now: Date }) {
  const db = createAdminClient()
  const sources = sourcesOf(tab)
  const isJobs = tab === 'automation' && (!src || src === 'jobs')
  const counts = await readSourceCounts(db, sources, day)
  const chosen = isJobs ? null : (sources.find((s) => s.key === src) ?? sources.find((s, i) => (counts[i].count ?? 0) > 0) ?? sources[0])
  const meta = DAY_TABS.find((t) => t.key === tab)
  const chips = [
    ...(tab === 'automation' ? [{ key: 'jobs', label: 'Every job', count: null as number | null, failed: null as string | null }] : []),
    ...counts,
  ]
  const activeKey = isJobs ? 'jobs' : chosen?.key
  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--admin-soft)]">This tab holds {meta?.holds}.</p>
      <nav aria-label={`${meta?.label} records`} className="flex flex-wrap gap-2">
        {chips.map((c) => (
          <Link prefetch={false} key={c.key} href={`${calendarHref({ day, tab })}&src=${c.key}`} className={c.key === activeKey ? PILL_ON : PILL_OFF} aria-current={c.key === activeKey ? 'page' : undefined} data-src={c.key}>
            {c.label}
            {c.failed ? <span className="ml-2 text-xs">(not read)</span> : c.count !== null ? <span className="ml-2 rounded-full bg-[var(--admin-tint-strong)] px-2 py-0.5 text-xs text-[var(--admin-soft)]">{c.count}</span> : null}
          </Link>
        ))}
      </nav>
      {isJobs ? <JobsPanel day={day} now={now} /> : chosen ? <SourcePanel day={day} tab={tab} srcKey={chosen.key} q={q} page={page} /> : null}
    </div>
  )
}

async function JobsPanel({ day, now }: { day: string; now: Date }) {
  let jobs: Awaited<ReturnType<typeof readJobsOfDay>>
  try {
    jobs = await readJobsOfDay(createAdminClient(), day, now)
  } catch (err) {
    return <Unread what="The scheduled jobs" why={err instanceof Error ? err.message : String(err)} />
  }
  const by = (v: JobVerdict) => jobs.filter((j) => j.verdict === v).length
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--admin-soft)]">
        {jobs.length} scheduled jobs: {by('FAIL')} FAIL, {by('PARTIAL')} PARTIAL, {by('UNVERIFIED')} UNVERIFIED, {by('BLOCKED_EXTERNAL') + by('BLOCKED_AUTHORITY')} BLOCKED, {by('PASS')} PASS, {by('NO_ELIGIBLE_INPUT')} NO_ELIGIBLE_INPUT, {by('NOT_DUE')} NOT_DUE. Due runs are counted from each job&rsquo;s schedule up to now; a job is never called passed without its own recorded runs.
      </p>
      <JobsTable jobs={jobs} day={day} caption={`Every scheduled job on ${dayWords(day)}`} />
    </div>
  )
}

async function SourcePanel({ day, tab, srcKey, q, page }: { day: string; tab: DayTab; srcKey: string; q: string; page: number }) {
  const s = sourcesOf(tab).find((x) => x.key === srcKey)
  if (!s) return null
  const { rows, total, failed } = await readSourcePage(createAdminClient(), s, day, page, q)
  if (failed) return <Unread what={s.label} why={failed} />
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-[var(--admin-soft)]">
          {s.readOn}: {total} {total === 1 ? 'record' : 'records'}
          {q ? ` matching \u201c${q}\u201d` : ''}. Times are Melbourne.
        </p>
        {s.search ? (
          <form action="/admin/calendar" method="get" role="search" className="flex items-center gap-2">
            <input type="hidden" name="date" value={day} />
            <input type="hidden" name="tab" value={tab} />
            <input type="hidden" name="src" value={s.key} />
            <label htmlFor="calendar-q" className="sr-only">
              Search {s.label.toLowerCase()}
            </label>
            <input id="calendar-q" type="search" name="q" defaultValue={q} placeholder="Search" className={`min-h-[44px] w-48 rounded-full border ${LINE} bg-[var(--admin-paper)] px-4 text-sm text-[var(--admin-ink)]`} />
            <button type="submit" className={SECONDARY}>
              Search
            </button>
          </form>
        ) : null}
      </div>
      {rows.length === 0 ? (
        <p className={`rounded-xl border border-dashed ${LINE} p-6 text-sm text-[var(--admin-soft)]`}>
          Nothing {s.readOn.charAt(0).toLowerCase()}{s.readOn.slice(1)}
          {q ? ` matches \u201c${q}\u201d` : ''}. This list fills from the {s.table.replace(/_/g, ' ')} records as they are written.
        </p>
      ) : (
        <RowList rows={rows} day={day} />
      )}
      <Pager day={day} tab={tab} src={s.key} q={q} page={page} total={total} />
      {total > PAGE_SIZE ? <p className="text-xs text-[var(--admin-muted)]">{PAGE_SIZE} to a page, read from the server one page at a time.</p> : null}
    </div>
  )
}

const WEEK_COLUMNS: readonly { key: keyof DayCounts; label: string; fault?: boolean }[] = [
  { key: 'posts_published', label: 'Posts' },
  { key: 'emails_sent', label: 'Emails' },
  { key: 'letters_sent', label: 'Letters' },
  { key: 'replies', label: 'Replies' },
  { key: 'events_starting', label: 'Events' },
  { key: 'approvals', label: 'Approvals' },
  { key: 'runs_failed', label: 'Failed runs', fault: true },
  { key: 'checks_failed', label: 'Failed checks', fault: true },
]

async function WeekView({ day, today }: { day: string; today: string }) {
  const days = weekOf(day)
  let counts: DayCounts[]
  try {
    counts = await readDayCounts(createAdminClient(), days[0], days[6])
  } catch (err) {
    return <Unread what="The week's counts" why={err instanceof Error ? err.message : String(err)} />
  }
  const of = new Map(counts.map((c) => [c.day, c]))
  return (
    <div className={`relative ${ADMIN_TABLE_WRAP}`}>
      <table className={ADMIN_TABLE}>
        <caption className="sr-only">The week of {dayWords(days[0])}, each day&rsquo;s counts</caption>
        <thead className={ADMIN_THEAD}>
          <tr>
            <th scope="col" className="px-4 py-3 font-semibold">
              Day
            </th>
            {WEEK_COLUMNS.map((c) => (
              <th key={c.key} scope="col" className="px-4 py-3 text-right font-semibold">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={ADMIN_TBODY}>
          {days.map((d) => (
            <tr key={d} className={ADMIN_ROW} data-day={d}>
              <th scope="row" className={`${ADMIN_CELL_NAME} font-semibold`}>
                <Link prefetch={false} href={calendarHref({ day: d })} className={`${ADMIN_ROW_CONTROL} text-[var(--admin-ink)] underline-offset-2 hover:underline`} aria-current={d === today ? 'date' : undefined}>
                  {dayWords(d).split(' ').slice(0, 3).join(' ')}
                  {d === today ? <span className="ml-2 rounded-full bg-[var(--admin-tint-strong)] px-2 py-0.5 text-xs font-semibold text-[var(--admin-soft)]">Today</span> : null}
                </Link>
              </th>
              {WEEK_COLUMNS.map((c) => {
                const n = Number(of.get(d)?.[c.key] ?? 0)
                return (
                  <td key={c.key} className={`${ADMIN_CELL} tabular-nums lg:text-right ${c.fault && n > 0 ? 'font-semibold text-rose-700' : ''}`}>
                    <span className={ADMIN_CELL_LABEL}>{c.label}</span>
                    {n}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

async function MonthView({ day, today }: { day: string; today: string }) {
  const grid = monthGrid(day)
  let counts: DayCounts[]
  try {
    counts = await readDayCounts(createAdminClient(), grid.first, grid.last)
  } catch (err) {
    return <Unread what="The month's counts" why={err instanceof Error ? err.message : String(err)} />
  }
  const of = new Map(counts.map((c) => [c.day, c]))
  return (
    <div className={`rounded-xl border ${LINE} bg-[var(--admin-paper)]`}>
      <h2 className="sr-only">{monthWords(day)}, each day&rsquo;s activity</h2>
      <div aria-hidden className={`grid grid-cols-7 border-b ${LINE} text-center text-xs font-semibold uppercase tracking-wide text-[var(--admin-muted)]`}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => (
          <span key={w} className="py-2">
            {w}
          </span>
        ))}
      </div>
      <ol className="grid grid-cols-7">
        {grid.weeks.flat().map((d, i) => {
          if (!d) return <li key={`blank-${i}`} aria-hidden className={`min-h-14 border-b border-r ${LINE} bg-[var(--admin-tint-strong)]/40 sm:min-h-24`} />
          const c = of.get(d)
          const posts = Number(c?.posts_published ?? 0)
          const letters = Number(c?.letters_sent ?? 0)
          const events = Number(c?.events_starting ?? 0)
          const faults = Number(c?.runs_failed ?? 0) + Number(c?.checks_failed ?? 0) + Number(c?.phases_failed ?? 0)
          const busy = posts + letters + events > 0
          return (
            <li key={d} className={`min-w-0 border-b border-r ${LINE} ${d === today ? 'bg-[var(--admin-tint-strong)]' : ''}`}>
              <Link prefetch={false}
                href={calendarHref({ day: d })}
                className="block h-full min-h-14 p-1.5 hover:bg-[var(--admin-tint-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-accent)] sm:min-h-24 sm:p-2"
                aria-label={`${dayWords(d)}: ${posts} posts, ${letters} letters, ${events} events, ${faults} failures`}
                aria-current={d === today ? 'date' : undefined}
                data-day={d}
              >
                <span className="font-display text-sm font-semibold text-[var(--admin-ink)]">{Number(d.slice(8))}</span>
                <span aria-hidden className="mt-1 flex gap-1 sm:hidden">
                  {busy ? <span className="h-1.5 w-1.5 rounded-full bg-[var(--admin-soft)]" /> : null}
                  {faults > 0 ? <span className="h-1.5 w-1.5 rounded-full bg-rose-600" /> : null}
                </span>
                <span aria-hidden className="mt-1 hidden text-xs leading-4 text-[var(--admin-soft)] sm:block">
                  {posts > 0 ? <span className="block truncate">{posts} posts</span> : null}
                  {letters > 0 ? <span className="block truncate">{letters} letters</span> : null}
                  {events > 0 ? <span className="block truncate">{events} events</span> : null}
                  {faults > 0 ? <span className="block truncate font-semibold text-rose-700">{faults} failures</span> : null}
                </span>
              </Link>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

export default async function AdminCalendarPage({ searchParams }: { searchParams: Promise<Params> }) {
  const session = await requireAdminSession()
  if (!can(session, 'admin.dashboard.view')) redirect('/admin')
  const sp = await searchParams
  const now = new Date()
  const today = melbourneDay(now)
  const day = parseDay(sp.date, now)
  const view = parseView(sp.view)
  const allowed = new Set(DAY_TABS.filter((t) => can(session, t.capability)).map((t) => t.key))
  const asked = parseTab(sp.tab)
  const tab: DayTab = allowed.has(asked) ? asked : 'overview'
  const q = cleanQuery(sp.q)
  const page = parsePage(sp.page)
  await recordAuditEvent({ action: 'admin.calendar.view', session, metadata: { day, view, tab } })

  const title = view === 'month' ? monthWords(day) : view === 'week' ? `Week of ${dayWords(weekOf(day)[0])}` : dayWords(day)
  return (
    <div>
      <PageHeader eyebrow="Operations calendar" title={title} description="What each day held: posts, emails, letters, events, campaigns, approvals, every scheduled job and every failure, read now from production's own records. Melbourne time." />
      <DateBar day={day} view={view} tab={tab} today={today} />
      {view === 'week' ? (
        <WeekView day={day} today={today} />
      ) : view === 'month' ? (
        <MonthView day={day} today={today} />
      ) : (
        <>
          <nav aria-label="The day's activities" className={`relative mb-6 flex flex-wrap gap-1 border-b ${LINE} lg:flex-nowrap lg:overflow-x-auto`}>
            {DAY_TABS.filter((t) => allowed.has(t.key)).map((t) => (
              <Link prefetch={false}
                key={t.key}
                href={calendarHref({ day, tab: t.key })}
                aria-current={t.key === tab ? 'page' : undefined}
                data-tab={t.key}
                className={`-mb-px inline-flex min-h-[44px] shrink-0 items-center border-b-2 px-4 text-sm font-semibold transition ${t.key === tab ? 'border-[var(--brand-accent)] text-[var(--admin-ink)]' : 'border-transparent text-[var(--admin-soft)] hover:text-[var(--admin-ink)]'}`}
              >
                {t.label}
              </Link>
            ))}
          </nav>
          {tab === 'overview' ? <Overview day={day} today={today} allowed={allowed} /> : <TabBody day={day} tab={tab} src={sp.src} q={q} page={page} now={now} />}
        </>
      )}
    </div>
  )
}
