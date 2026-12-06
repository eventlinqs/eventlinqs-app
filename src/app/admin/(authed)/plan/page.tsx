import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { readTodayQueue } from '@/lib/admin/today'
import { countOf } from '@/lib/text/plural'
import { dayDate } from '@/lib/dates/admin-dates'
import { createAdminClient } from '@/lib/supabase/admin'
import { isOverdue, readCommandCentre } from '@/lib/crm/command-centre'
import { readPlanGates } from '@/lib/growth/plan-gates'
import { gateNames } from '@/lib/growth/plan-gates-math'
import { PageHeader, SummaryCard } from '@/components/admin/ui/admin-kit'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Plan and tasks | EventLinqs Admin',
  robots: { index: false, follow: false },
}

/**
 * /admin/plan: THE PLAN'S GATES AND THE GROWTH OS'S TASKS, MOVED WHOLE FROM TODAY'S COMMAND CENTRE (Lawal, 5 December
 * 2026, 20:53, section 3; the master plan's gates, the PM's 09:19 of 12 November 2026, item 3; the Growth OS directive,
 * section 5). Each gate with its target, its day and what each week still needs; each kept task, overdue first, with its
 * status, owner, due date and link. A failed read says so, never a zero.
 */
const NUMBER = () => new Intl.NumberFormat('en-AU')

export default async function AdminPlanPage() {
  const session = await requireAdminSession()
  if (!can(session, 'admin.dashboard.view')) redirect('/admin')
  await recordAuditEvent({ action: 'admin.plan.view', session })

  const now = new Date()
  const [gates, centre, queue] = await Promise.all([
    readPlanGates(now).then((g) => ({ ok: true as const, g }), (err: unknown) => ({ ok: false as const, why: err instanceof Error ? err.message : String(err) })),
    readCommandCentre(createAdminClient(), now),
    readTodayQueue(now),
  ])
  const count = NUMBER()
  // Each kept task's link is its queue item's own link, matched by the item's id (the task's source key).
  const hrefOf = new Map(queue.sections.flatMap((s) => s.items.map((i) => [i.id, i.href] as const)))

  return (
    <div>
      <PageHeader eyebrow="Analytics" title="Plan and tasks" description="The master plan's gates against their targets, and every task the Growth OS keeps, overdue first." />

      <section data-section="plan-gates" aria-label="The plan's gates">
        <h2 className="font-display text-base font-bold uppercase tracking-[0.08em] text-[var(--admin-ink)]">The plan&apos;s gates</h2>
        {gates.ok ? (
          <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {gates.g.map((s, _i, all) => (
              <li key={s.gate.key} data-gate={s.gate.key} className="flex h-full flex-col rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4">
                {gateNames(all.map((x) => x.gate)).get(s.gate.key) ? (
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-accent-strong)]">{gateNames(all.map((x) => x.gate)).get(s.gate.key)}</p>
                ) : null}
                <p className="text-sm font-semibold text-[var(--admin-ink)]">{s.gate.label}</p>
                <p className="mt-1 font-display text-xl font-bold text-[var(--admin-ink)]">
                  {count.format(s.value)} <span className="text-sm font-normal text-[var(--admin-soft)]">of {count.format(s.gate.target)}{s.gate.due ? ` by ${dayDate(s.gate.due)}` : ' a day'}</span>
                </p>
                <p className={`mt-1 text-xs ${s.met ? 'text-emerald-800' : s.late ? 'text-amber-800' : 'text-[var(--admin-soft)]'}`}>
                  {s.met ? 'Met' : s.late ? `Past its day by ${countOf(-(s.daysLeft ?? 0), 'day')}` : s.perWeek !== null ? `${s.perWeek} more a week, ${countOf(s.daysLeft ?? 0, 'day')} left` : `${s.gate.target - s.value} more today`}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-amber-800">The plan&apos;s gates could not be read just now ({gates.why}).</p>
        )}
      </section>

      <section data-section="command-centre" aria-label="Tasks" className="mt-8">
        <h2 className="font-display text-base font-bold uppercase tracking-[0.08em] text-[var(--admin-ink)]">Tasks</h2>
        {centre.state === 'not_landed' ? (
          <p className="mt-2 text-sm text-amber-800">The task list is not on this database yet: its migration (20261111230001) has not been applied.</p>
        ) : centre.state === 'failed' ? (
          <p className="mt-2 text-sm text-amber-800">The task list could not be read just now ({centre.reason}). Nothing in it is lost.</p>
        ) : (
          <>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <SummaryCard label="Overdue" value={count.format(centre.overdue)} sub={centre.overdue === 0 ? 'None overdue' : `${countOf(centre.overdue, 'task')} past ${centre.overdue === 1 ? 'its' : 'their'} day`} tone={centre.overdue > 0 ? 'waits' : 'ok'} />
              <SummaryCard label="Failed tasks" value={count.format(centre.failed)} sub="Tasks whose job recorded a failure" tone={centre.failed > 0 ? 'fault' : 'ok'} />
              <SummaryCard label="Done in the last day" value={count.format(centre.doneLastDay)} sub="Tasks closed in the last 24 hours" />
            </div>
            {centre.open.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--admin-soft)]">No task is open.</p>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--admin-line)] rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)]">
                {centre.open.map((t) => {
                  const href = hrefOf.get(t.source_key) ?? null
                  return (
                    <li key={t.id} data-task={t.source_key} className="px-4 py-3">
                      <p className="text-sm font-semibold text-[var(--admin-ink)]">{t.title}</p>
                      <p className="mt-1 text-xs text-[var(--admin-soft)]">
                        {t.status === 'waiting_approval' ? 'Waiting for approval' : t.status === 'failed' ? 'Failed' : 'Open'}
                        {', '}
                        {t.due_on ? (isOverdue(t, now) ? `Overdue since ${t.due_on}` : `Due ${t.due_on}`) : 'No due date'}
                        {', '}
                        Owner: {t.owner_id ? 'a staff member' : 'Lawal'}
                      </p>
                      {t.failure_reason ? <p className="mt-1 text-sm text-amber-800">{t.failure_reason}</p> : t.next_action ? <p className="mt-1 text-sm text-[var(--admin-soft)]">{t.next_action}</p> : null}
                      {href ? (
                        <Link prefetch={false} href={href} className="mt-1 inline-flex min-h-[40px] items-center text-sm font-semibold text-[var(--brand-accent-strong)] underline-offset-4 hover:underline">
                          Open
                        </Link>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  )
}
