import { Suspense } from 'react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { readTodayQueue } from '@/lib/admin/today'
import { CLASS_LABEL, sortDecisions } from '@/lib/admin/decisions'
import { periodLabel, readPeriod, type Period } from '@/lib/admin/period'
import { clockOf, engineDay, nextPhases, readDayBusiness, type Figure } from '@/lib/admin/today-summary'
import { formatMoneyDisplay } from '@/lib/money/format'
import { formatPlatformDateTime } from '@/lib/dates/event-time'
import { createAdminClient } from '@/lib/supabase/admin'
import { readTimetable } from '@/lib/ops/timetable-read'
import { checkRedisHealth, checkStripeHealth, checkSupabaseHealth, type HealthResult } from '@/lib/admin/health'
import { readClock, readTimesLine } from '@/lib/admin/read-timing'
import { PageHeader, Section, SummaryCard } from '@/components/admin/ui/admin-kit'
import { AdminToast } from '@/components/admin/ui/admin-toast'
import { DateControl } from '@/components/admin/ui/date-control'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Today | EventLinqs Admin',
  robots: { index: false, follow: false },
}

/**
 * /admin/today: TODAY MEANS TODAY (Lawal, 5 December 2026, 20:53, section 3: "a concise, prioritised overview of the
 * selected day's business performance, operational outcomes, engine execution, upcoming activities, genuine decisions
 * and platform health ... summaries with direct drill-down"; 6 December 2026, 15:56: it was 35,943 px of everything).
 * Five short blocks, each a row of even cards that opens its full page: the day's business, the engine's day, the
 * decisions that genuinely wait for him, the next activities, and health. The full lists moved whole to their own pages
 * (Decisions, Calendar, Outreach letters, This week's posts, Plan and tasks, Figures), nothing deleted. A past day reads
 * that day's own records; what is only known now (decisions, health) says so. Every read starts at once and none holds
 * the page (law 41); each is timed (src/lib/admin/read-timing.ts).
 */
export default async function AdminTodayPage({ searchParams }: { searchParams: Promise<{ date?: string; said?: string; tone?: string }> }) {
  const { date, said, tone } = await searchParams
  const session = await requireAdminSession()
  if (!can(session, 'admin.dashboard.view')) redirect('/admin')
  await recordAuditEvent({ action: 'admin.today.view', session })

  const now = new Date()
  const day = readPeriod({ date }, now)
  const asOf = day.includesToday ? now : day.future ? day.start : new Date(day.end.getTime() - 1)
  const clock = readClock('/admin/today')
  const { timed } = clock
  const businessP = timed('business', readDayBusiness(day.start, day.includesToday ? now : day.end))
  const timetableP = timed('timetable', readTimetable(createAdminClient(), asOf)).catch((err: unknown) => ({ unread: `the timetable could not be read: ${err instanceof Error ? err.message : String(err)}` }))
  const queueP = timed('queue', readTodayQueue(now))
  void Promise.allSettled([businessP, timetableP, queueP]).then(() => console.log(readTimesLine(clock.report())))

  return (
    <div>
      <AdminToast said={said ?? null} tone={tone === 'refused' ? 'refused' : 'ok'} />
      <PageHeader
        eyebrow={day.includesToday ? 'Today' : day.future ? 'A day ahead' : 'A past day'}
        title={periodLabel(day)}
        description={`The day at a glance, read at ${formatPlatformDateTime(now.toISOString())}. Every card opens its full page.`}
      />
      <DateControl path="/admin/today" period={{ kind: 'day', from: day.from, to: day.to, today: day.today }} kinds={['day']} />

      <div className="mt-6 flex flex-col gap-7">
        <Section title="Business" note={day.future ? 'The day has not happened yet.' : 'Orders, sales, organisers and events of this day only, test accounts left out.'} href="/admin/analytics" linkLabel="Sales">
          <Suspense fallback={<CardsShape n={4} />}>
            <Business businessP={businessP} day={day} />
          </Suspense>
        </Section>

        <Section title="Engine" note="The day's phases from the engine's own run records." href={`/admin/calendar${day.includesToday ? '' : `?date=${day.from}`}`} linkLabel="The day's timetable">
          <Suspense fallback={<CardsShape n={4} />}>
            <Engine timetableP={timetableP} day={day} />
          </Suspense>
        </Section>

        <div className="grid grid-cols-1 gap-7 xl:grid-cols-2">
          <Section title="Needs your decision" note={day.includesToday ? 'Only genuine owner decisions; the engine owns the rest.' : "Decisions are read as they stand now; a day's past queue was not kept."} href="/admin/decisions" linkLabel="All decisions">
            <Suspense fallback={<CardsShape n={1} />}>
              <Decisions queueP={queueP} />
            </Suspense>
          </Section>
          <Section title="Next activities" note={day.includesToday ? 'What the engine runs next today.' : day.future ? 'The plan for this day.' : 'This day is over; its runs are in its timetable.'} href="/admin/calendar" linkLabel="Calendar">
            <Suspense fallback={<CardsShape n={1} />}>
              <Next timetableP={timetableP} day={day} />
            </Suspense>
          </Section>
        </div>

        <Section title="Health" note={day.includesToday ? 'Each service checked now.' : 'Health is checked now; past health was not recorded.'} href="/admin/health" linkLabel="Platform health">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Suspense fallback={<CardsShape n={1} bare />}>
              <HealthCard label="Payments (Stripe)" check={checkStripeHealth} />
            </Suspense>
            <Suspense fallback={<CardsShape n={1} bare />}>
              <HealthCard label="Database (Supabase)" check={checkSupabaseHealth} />
            </Suspense>
            <Suspense fallback={<CardsShape n={1} bare />}>
              <HealthCard label="Cache (Redis)" check={checkRedisHealth} />
            </Suspense>
          </div>
        </Section>

        <Section title="More for the day" note="The full pages Today summarises.">
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {MORE.map((m) => (
              <li key={m.href}>
                <Link prefetch={false} href={m.href} className="flex h-full flex-col rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4 transition hover:bg-[var(--admin-tint-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]">
                  <span className="font-display text-sm font-bold text-[var(--admin-ink)]">
                    {m.label} <span aria-hidden>→</span>
                  </span>
                  <span className="mt-1 text-xs text-[var(--admin-muted)]">{m.what}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  )
}

const MORE = [
  { label: 'Outreach letters', href: '/admin/outreach', what: 'The next letters with their basis, and what came back' },
  { label: "This week's posts", href: '/admin/social/week', what: 'The three posts of the week and their state' },
  { label: 'Plan and tasks', href: '/admin/plan', what: "The plan's gates and every open task" },
  { label: 'Figures', href: '/admin/figures', what: 'Every figure once, daily, weekly and monthly' },
] as const

const count = new Intl.NumberFormat('en-AU')
const shown = (f: Figure, as: (n: number) => string = (n) => count.format(n)) => (f.ok ? as(f.value) : 'Not read')
const note = (f: Figure, words: string) => (f.ok ? words : `Could not be read: ${f.why}`)

async function Business({ businessP, day }: { businessP: ReturnType<typeof readDayBusiness>; day: Period }) {
  const b = await businessP
  const q = day.includesToday ? '' : `?date=${day.from}`
  return (
    <div data-section="business" className="grid grid-cols-1 gap-3 min-[375px]:grid-cols-2 lg:grid-cols-4">
      <SummaryCard label="Paid orders" value={shown(b.paidOrders)} sub={note(b.paidOrders, 'Orders paid this day')} href="/admin/orders" linkLabel="Orders" />
      <SummaryCard label="Net sales" value={shown(b.netSalesCents, (c) => formatMoneyDisplay(c, 'AUD'))} sub={note(b.netSalesCents, 'Paid orders less completed refunds, AUD')} href={`/admin/analytics${q}`} linkLabel="Sales" />
      <SummaryCard label="New organisers" value={shown(b.newOrganisers)} sub={note(b.newOrganisers, 'Organisations created this day')} href={day.includesToday ? '/admin/organisers?created=today' : '/admin/organisers'} linkLabel="Organisers" />
      <SummaryCard label="Events published" value={shown(b.eventsPublished)} sub={note(b.eventsPublished, 'Events whose publish time falls this day')} href="/admin/events" linkLabel="Events" />
    </div>
  )
}

type TimetableRead = Awaited<ReturnType<typeof readTimetable>>

async function Engine({ timetableP, day }: { timetableP: Promise<TimetableRead>; day: Period }) {
  const read = await timetableP
  if ('unread' in read) return <p className="text-sm text-amber-800">The engine&apos;s day could not be read: {read.unread}.</p>
  const e = engineDay(read.rows)
  const href = `/admin/calendar${day.includesToday ? '' : `?date=${day.from}`}`
  return (
    <div data-section="engine" className="grid grid-cols-1 gap-3 min-[375px]:grid-cols-2 lg:grid-cols-4">
      <SummaryCard label="Completed" value={e.done} tone="ok" sub={`Of ${read.rows.length} phases`} href={href} linkLabel="Timetable" />
      <SummaryCard label={day.past ? 'Never ran' : 'Still to run'} value={e.toRun} tone="off" sub={day.past ? 'Phases with no run that day' : 'Phases not yet due or running'} href={href} linkLabel="Timetable" />
      <SummaryCard label="Late or missed" value={e.lateOrMissed} tone={e.lateOrMissed > 0 ? 'waits' : 'ok'} sub="Finished after their cutoff, or not run in their window" href={href} linkLabel="Timetable" />
      <SummaryCard label="Failed runs" value={e.failed} tone={e.failed > 0 ? 'fault' : 'ok'} sub="Runs that recorded a failure" href={href} linkLabel="Timetable" />
    </div>
  )
}

async function Decisions({ queueP }: { queueP: ReturnType<typeof readTodayQueue> }) {
  const d = sortDecisions(await queueP)
  const owner = d.classes.find((c) => c.klass === 'owner')
  const others = d.classes.filter((c) => c.klass !== 'owner' && c.count > 0)
  return (
    <div data-section="decisions" className="flex h-full flex-col rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4">
      <p className="font-display text-2xl font-bold text-[var(--admin-ink)]">
        {d.waitingForOwner === 0 ? 'Nothing waits for you' : `${d.waitingForOwner} ${d.waitingForOwner === 1 ? 'decision waits' : 'decisions wait'}`}
      </p>
      {owner && owner.groups.length > 0 ? (
        <ul className="mt-2 divide-y divide-[var(--admin-line)]">
          {owner.groups.slice(0, 4).map((g) => (
            <li key={g.cause.key} className="flex items-center justify-between gap-3 py-2">
              <Link prefetch={false} href={`/admin/decisions?cause=${g.cause.key}`} className="text-sm font-semibold text-[var(--admin-ink)] hover:underline">
                {g.cause.label}
              </Link>
              <span className="rounded-full bg-[var(--admin-tint-strong)] px-2 py-0.5 text-xs font-semibold text-[var(--admin-ink)]">{g.items.length}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {others.length > 0 ? (
        <p className="mt-auto pt-3 text-xs text-[var(--admin-muted)]">Not yours: {others.map((c) => `${c.count} ${CLASS_LABEL[c.klass].toLowerCase()}`).join(', ')}.</p>
      ) : null}
      {d.failed.length > 0 ? <p className="mt-2 text-xs text-amber-800">{d.failed.length} source{d.failed.length === 1 ? '' : 's'} could not be read just now; the counts may be short.</p> : null}
    </div>
  )
}

async function Next({ timetableP, day }: { timetableP: Promise<TimetableRead>; day: Period }) {
  const read = await timetableP
  if ('unread' in read) return <p className="text-sm text-amber-800">The plan could not be read: {read.unread}.</p>
  const next = day.past ? [] : nextPhases(read.rows, 4)
  return (
    <div data-section="next" className="flex h-full flex-col rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4">
      {next.length === 0 ? (
        <p className="text-sm text-[var(--admin-soft)]">{day.past ? 'Nothing is left to run on a past day.' : 'Every phase of the day has run.'}</p>
      ) : (
        <ul className="divide-y divide-[var(--admin-line)]">
          {next.map((r) => (
            <li key={r.phase.key} className="flex items-center justify-between gap-3 py-2">
              <span className="text-sm font-semibold text-[var(--admin-ink)]">{r.phase.label}</span>
              <span className="shrink-0 text-sm text-[var(--admin-muted)]">{r.state === 'running' ? 'Running' : clockOf(r.plannedStartMinutes)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

async function HealthCard({ label, check }: { label: string; check: () => Promise<HealthResult> }) {
  const r = await check()
  const value = r.ok ? (r.latencyMs != null ? `${r.latencyMs} ms` : 'OK') : 'Down'
  return <SummaryCard label={label} value={value} tone={r.ok ? (r.status === 'warn' ? 'waits' : 'ok') : 'fault'} sub={r.ok ? (r.status === 'warn' ? 'Slower than usual' : 'Healthy') : `Unreachable: ${r.detail}`} />
}

function CardsShape({ n, bare = false }: { n: number; bare?: boolean }) {
  const cards = Array.from({ length: n }, (_, i) => <div key={i} aria-busy="true" className="h-[120px] animate-pulse rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)]" />)
  if (bare) return <>{cards}</>
  return <div className={`grid grid-cols-1 gap-3 ${n === 4 ? 'min-[375px]:grid-cols-2 lg:grid-cols-4' : ''}`}>{cards}</div>
}
