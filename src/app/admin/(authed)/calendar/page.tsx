import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { readTimetable } from '@/lib/ops/timetable-read'
import { readLessons } from '@/lib/ops/lessons'
import { periodLabel, readPeriod, shiftDays, startOfDay, type Period } from '@/lib/admin/period'
import { formatPlatformDateTime } from '@/lib/dates/event-time'
import { TimetableBoard } from '@/components/admin/timetable-board'
import { LessonsPanel } from '@/components/admin/lessons-panel'
import { DateControl } from '@/components/admin/ui/date-control'
import { EmptyState, PageHeader, Section, SummaryCard } from '@/components/admin/ui/admin-kit'
import { ADMIN_CELL, ADMIN_CELL_LABEL, ADMIN_CELL_NAME, ADMIN_ROW, ADMIN_ROW_CONTROL, ADMIN_TABLE, ADMIN_TABLE_WRAP, ADMIN_TBODY, ADMIN_THEAD } from '@/components/admin/table-card'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Calendar | EventLinqs Admin',
  robots: { index: false, follow: false },
}

/**
 * /admin/calendar: WHAT THE ENGINE DID ON A DAY, AND WHAT IT HAS PLANNED (Lawal, 5 December 2026, 20:53, sections 3
 * and 4: "Future activities belong in the calendar ... If you select 2 December, you should see what happened on
 * 2 December, not today's information relabelled"). A day shows that day's timetable read from ops_phase_runs as of the
 * day's own end (a future day shows its plan, nothing run yet) and the lessons recorded that day; a week, month or
 * custom range shows each day's runs and failures, each day opening its own page. Melbourne's business days
 * (src/lib/admin/period.ts). Bounded: one day's board reads its fourteen days before; a range reads at most 10,000 runs.
 */
const RANGE_CAP = 10_000

export default async function AdminCalendarPage({ searchParams }: { searchParams: Promise<{ period?: string; date?: string; from?: string; to?: string }> }) {
  const params = await searchParams
  const session = await requireAdminSession()
  if (!can(session, 'admin.dashboard.view')) redirect('/admin')
  await recordAuditEvent({ action: 'admin.calendar.view', session })

  const now = new Date()
  const period = readPeriod(params, now)
  const plain = { kind: period.kind, from: period.from, to: period.to, today: period.today }

  return (
    <div>
      <PageHeader
        eyebrow="Calendar"
        title={periodLabel(period)}
        description="What the engine ran on each day, and what it has planned. Every day is Melbourne's business day, read from the engine's own run records."
      />
      <DateControl path="/admin/calendar" period={plain} />
      {period.kind === 'day' ? <DayView period={period} now={now} /> : <RangeView period={period} now={now} />}
    </div>
  )
}

async function DayView({ period, now }: { period: Period; now: Date }) {
  const db = createAdminClient()
  // A past day is read as of its own last moment; today as of now; a future day as of its first moment (its plan).
  const asOf = period.includesToday ? now : period.future ? period.start : new Date(period.end.getTime() - 1)
  const lessonsTo = period.includesToday ? now : period.end
  const [board, learned, yesterday] = await Promise.all([
    readTimetable(db, asOf).catch((err: unknown) => ({ unread: `the timetable could not be read: ${err instanceof Error ? err.message : String(err)}` })),
    period.future ? Promise.resolve({ lessons: [] }) : readLessons(db, period.start, lessonsTo),
    // Today also shows what the engine learned yesterday and what starts earlier today because of it, as Today did
    // before its long sections moved here (EL ADMIN, 6 December 2026: nothing lost). Read beside the others.
    period.includesToday ? readLessons(db, startOfDay(shiftDays(period.from, -1)), period.start) : Promise.resolve(null),
  ])
  const title = period.includesToday ? "Today's timetable" : period.future ? `Planned for ${periodLabel(period)}` : `Timetable for ${periodLabel(period)}`
  return (
    <div className="mt-6 flex flex-col gap-6">
      {period.future ? (
        <p className="mb-4 rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4 text-sm text-[var(--admin-soft)]">
          This day has not happened yet: the board shows each phase at its planned time, and nothing has run.
        </p>
      ) : null}
      <TimetableBoard read={board} title={title} />
      {yesterday ? <LessonsPanel learned={yesterday} timetable={board} /> : null}
      <Section title="What the engine learned that day" note={period.future ? 'Nothing yet: the day has not happened.' : 'Each lesson the engine recorded on this day.'}>
        {'unread' in learned ? (
          <p className="text-sm text-amber-800">{learned.unread}</p>
        ) : learned.lessons.length === 0 ? (
          <EmptyState title={period.future ? 'Nothing recorded yet.' : 'No lesson was recorded on this day.'} />
        ) : (
          <ul className="divide-y divide-[var(--admin-line)] rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)]">
            {learned.lessons.map((l) => (
              <li key={`${l.learnedAt}-${l.phase ?? ''}`} className="px-4 py-3">
                <p className="text-sm font-semibold text-[var(--admin-ink)]">{l.wentWrong}</p>
                <p className="mt-0.5 text-sm text-[var(--admin-soft)]">Now: {l.nowDoes}</p>
                <p className="mt-0.5 text-xs text-[var(--admin-muted)]">
                  {formatPlatformDateTime(l.learnedAt)}
                  {l.phase ? `, ${l.phase}` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  )
}

async function RangeView({ period, now }: { period: Period; now: Date }) {
  const db = createAdminClient()
  const until = period.end.getTime() > now.getTime() ? now : period.end
  const [runsRead, lessonsRead] = await Promise.all([
    db.from('ops_phase_runs').select('phase, started_at, failed').gte('started_at', period.start.toISOString()).lt('started_at', until.toISOString()).order('started_at', { ascending: true }).limit(RANGE_CAP),
    db.from('ops_lessons').select('learned_at').gte('learned_at', period.start.toISOString()).lt('learned_at', until.toISOString()).limit(RANGE_CAP),
  ])
  if (runsRead.error) return <p className="mt-6 text-sm text-amber-800">The engine&apos;s runs could not be read just now ({runsRead.error.message}).</p>
  const runs = (runsRead.data ?? []) as { phase: string; started_at: string; failed: boolean }[]
  const lessons = lessonsRead.error ? null : ((lessonsRead.data ?? []) as { learned_at: string }[])

  const days: string[] = []
  for (let d = period.from; d <= period.to; d = shiftDays(d, 1)) days.push(d)
  const dayOf = (iso: string) => days.find((d) => new Date(iso).getTime() < startOfDay(shiftDays(d, 1)).getTime()) ?? days[days.length - 1]
  const perDay = new Map(days.map((d) => [d, { runs: 0, failed: 0, phases: new Set<string>(), lessons: 0 }]))
  for (const r of runs) {
    const row = perDay.get(dayOf(r.started_at))
    if (!row) continue
    row.runs += 1
    if (r.failed) row.failed += 1
    row.phases.add(r.phase)
  }
  for (const l of lessons ?? []) {
    const row = perDay.get(dayOf(l.learned_at))
    if (row) row.lessons += 1
  }
  const failed = runs.filter((r) => r.failed).length
  const capped = runs.length >= RANGE_CAP

  return (
    <div className="mt-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <SummaryCard label="Runs" value={runs.length.toLocaleString('en-AU')} sub={capped ? `The first ${RANGE_CAP.toLocaleString('en-AU')} only; choose a shorter range for all` : 'Every phase run recorded in the period'} />
        <SummaryCard label="Failed runs" value={failed.toLocaleString('en-AU')} tone={failed > 0 ? 'fault' : 'ok'} sub="Runs that recorded a failure" />
        <SummaryCard label="Lessons recorded" value={lessons === null ? 'Not read' : lessons.length.toLocaleString('en-AU')} sub="Recorded by the engine in the period" />
        <SummaryCard label="Days" value={days.length} sub={period.future ? 'All in the future: nothing has run' : period.includesToday ? 'Up to now; later days have not happened' : 'Every day of the period'} />
      </div>
      <div className={`mt-6 ${ADMIN_TABLE_WRAP}`}>
        <table className={`${ADMIN_TABLE} lg:min-w-[560px]`}>
          <thead className={ADMIN_THEAD}>
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">Day</th>
              <th scope="col" className="px-4 py-3 font-semibold">Runs</th>
              <th scope="col" className="px-4 py-3 font-semibold">Failed</th>
              <th scope="col" className="px-4 py-3 font-semibold">Phases run</th>
              <th scope="col" className="px-4 py-3 font-semibold">Lessons</th>
            </tr>
          </thead>
          <tbody className={ADMIN_TBODY}>
            {days.map((d) => {
              const row = perDay.get(d)!
              const later = d > period.today
              return (
                <tr key={d} className={ADMIN_ROW}>
                  <td className={ADMIN_CELL_NAME}>
                    <Link prefetch={false} href={`/admin/calendar?date=${d}`} className={`${ADMIN_ROW_CONTROL} font-semibold text-[var(--brand-accent-strong)] hover:underline`}>
                      {periodLabel({ kind: 'day', from: d, to: d })}
                    </Link>
                  </td>
                  <td className={`${ADMIN_CELL} text-[var(--admin-ink)]`}>
                    <span className={ADMIN_CELL_LABEL}>Runs</span>
                    {later ? 'Planned' : row.runs}
                  </td>
                  {later ? null : (
                    <>
                      <td className={`${ADMIN_CELL} ${row.failed > 0 ? 'font-semibold text-rose-800' : 'text-[var(--admin-ink)]'}`}>
                        <span className={ADMIN_CELL_LABEL}>Failed</span>
                        {row.failed}
                      </td>
                      <td className={`${ADMIN_CELL} text-[var(--admin-ink)]`}>
                        <span className={ADMIN_CELL_LABEL}>Phases run</span>
                        {row.phases.size}
                      </td>
                      <td className={`${ADMIN_CELL} text-[var(--admin-ink)]`}>
                        <span className={ADMIN_CELL_LABEL}>Lessons</span>
                        {lessons === null ? 'Not read' : row.lessons}
                      </td>
                    </>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
