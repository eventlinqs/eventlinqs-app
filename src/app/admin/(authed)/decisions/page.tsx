import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { readTodayQueue } from '@/lib/admin/today'
import { CLASS_LABEL, CLASS_NOTE, opensByDefault, sortDecisions, type CauseGroup, type DecisionClass } from '@/lib/admin/decisions'
import { formatPlatformDateTime } from '@/lib/dates/event-time'
import { EmptyState, PageHeader, SummaryCard } from '@/components/admin/ui/admin-kit'
import { AdminToast } from '@/components/admin/ui/admin-toast'
import { approvePieceAction, approveWeekAction } from '../social/actions'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Decisions | EventLinqs Admin',
  robots: { index: false, follow: false },
}

/**
 * /admin/decisions: EVERY ITEM THAT USED TO WAIT ON TODAY, SORTED (Lawal, 5 December 2026, 20:53, section 8). The six
 * classes as cards, then each class with its causes, each cause with its own records (what, why, since, and where it is
 * acted on). Only genuine owner decisions count as waiting for Lawal; nothing is hidden, every item read is here once
 * (src/lib/admin/decisions.ts). A cause shows its first five records; "Show all" opens that cause alone, from the
 * address, so it survives a refresh.
 */
const FIRST = 5
const TONE: Record<DecisionClass, 'waits' | 'fault' | 'off' | 'info' | 'ok'> = {
  owner: 'waits',
  external: 'fault',
  hold: 'off',
  recovering: 'info',
  engine: 'info',
  done: 'ok',
}

const APPROVE =
  'inline-flex min-h-[44px] items-center rounded-full bg-[var(--brand-accent)] px-4 text-sm font-semibold text-[var(--admin-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)] focus-visible:ring-offset-2'

export default async function AdminDecisionsPage({ searchParams }: { searchParams: Promise<{ cause?: string; said?: string; tone?: string }> }) {
  const { cause: onlyCause, said, tone } = await searchParams
  const session = await requireAdminSession()
  if (!can(session, 'admin.dashboard.view')) redirect('/admin')
  await recordAuditEvent({ action: 'admin.decisions.view', session })

  const now = new Date()
  const decisions = sortDecisions(await readTodayQueue(now))
  const focus = onlyCause ? decisions.classes.flatMap((c) => c.groups).find((g) => g.cause.key === onlyCause) ?? null : null

  return (
    <div>
      <AdminToast said={said ?? null} tone={tone === 'refused' ? 'refused' : 'ok'} />
      <PageHeader
        eyebrow="Decisions"
        title={decisions.waitingForOwner === 0 ? 'Nothing waits for you' : `${decisions.waitingForOwner} ${decisions.waitingForOwner === 1 ? 'decision waits' : 'decisions wait'} for you`}
        description={`Every open item, sorted by who holds it and grouped by its cause: ${decisions.total} read at ${formatPlatformDateTime(now.toISOString())}. Only genuine owner decisions wait for you; the engine owns the rest on its own path.`}
      />

      <section aria-label="By class" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {decisions.classes.map((c) => (
          <SummaryCard key={c.klass} label={CLASS_LABEL[c.klass]} value={c.count} tone={TONE[c.klass]} sub={CLASS_NOTE[c.klass]} href={c.count > 0 ? `#class-${c.klass}` : null} linkLabel="See them" />
        ))}
      </section>

      {decisions.failed.length > 0 ? (
        <div role="status" className="mt-4 rounded-xl border border-amber-300 bg-[var(--admin-paper)] p-4 text-sm text-amber-900">
          <p className="font-semibold">Not every source could be read just now, so these counts may be short:</p>
          <ul className="mt-1 list-disc pl-5">
            {decisions.failed.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {decisions.neverKept.length > 0 ? (
        <div className="mt-4 text-sm text-[var(--admin-soft)]">
          <p>Never kept as records here, so not counted on this page:</p>
          <ul className="mt-1 list-disc pl-5">
            {decisions.neverKept.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {focus ? (
        <div className="mt-6">
          <Link prefetch={false} href="/admin/decisions" className="inline-flex min-h-[40px] items-center text-sm font-semibold text-[var(--brand-accent-strong)] hover:underline">
            <span aria-hidden className="mr-1">←</span> All decisions
          </Link>
          <CauseBlock group={focus} all />
        </div>
      ) : (
        decisions.classes.map((c) => (
          <section key={c.klass} id={`class-${c.klass}`} aria-label={CLASS_LABEL[c.klass]} className="mt-8 scroll-mt-20">
            <h2 className="font-display text-base font-bold uppercase tracking-[0.08em] text-[var(--admin-ink)]">
              {CLASS_LABEL[c.klass]} <span className="ml-1 text-sm font-semibold text-[var(--admin-muted)]">{c.count}</span>
            </h2>
            <p className="mt-0.5 text-sm text-[var(--admin-muted)]">{CLASS_NOTE[c.klass]}</p>
            {c.groups.length === 0 ? (
              <div className="mt-3">
                <EmptyState title="Nothing in this class now." />
              </div>
            ) : opensByDefault(c.klass) ? (
              c.groups.map((g) => <CauseBlock key={g.cause.key} group={g} all={false} />)
            ) : (
              <details data-fold={c.klass} className="mt-2">
                <summary className="inline-flex min-h-[40px] cursor-pointer items-center text-sm font-semibold text-[var(--brand-accent-strong)] underline-offset-4 hover:underline">
                  Show the {c.count} {c.count === 1 ? 'item' : 'items'}
                </summary>
                {c.groups.map((g) => <CauseBlock key={g.cause.key} group={g} all={false} />)}
              </details>
            )}
          </section>
        ))
      )}
    </div>
  )
}

function CauseBlock({ group, all }: { group: CauseGroup; all: boolean }) {
  const shown = all ? group.items : group.items.slice(0, FIRST)
  const pieces = group.cause.key === 'pieces' && group.items.length > 1
  return (
    <div data-cause={group.cause.key} className="mt-3 overflow-hidden rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)]">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--admin-line)] px-4 py-3">
        <div className="min-w-0">
          <h3 className="font-display text-sm font-bold text-[var(--admin-ink)]">
            {group.cause.label} <span className="ml-1 font-semibold text-[var(--admin-muted)]">{group.items.length}</span>
          </h3>
          <p className="mt-0.5 text-xs text-[var(--admin-muted)]">{group.cause.why}</p>
        </div>
        {pieces ? (
          <form action={approveWeekAction}>
            <input type="hidden" name="from" value="decisions" />
            <button type="submit" data-approve-all className={APPROVE}>
              Approve all {group.items.length} (optional)
            </button>
          </form>
        ) : null}
      </div>
      <ul className="divide-y divide-[var(--admin-line)]">
        {shown.map((item) => (
          <li key={item.id} data-item={item.id} className="flex flex-col gap-1 px-4 py-3 md:flex-row md:items-start md:justify-between md:gap-6">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--admin-ink)]">{item.what}</p>
              <p className="mt-0.5 text-sm text-[var(--admin-soft)]">{item.why}</p>
              <p className="mt-0.5 text-xs text-[var(--admin-muted)]">Since {formatPlatformDateTime(item.since)}</p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              {item.href ? (
                <Link prefetch={false} href={item.href} className="inline-flex min-h-[40px] items-center text-sm font-semibold text-[var(--brand-accent-strong)] underline-offset-4 hover:underline">
                  Open
                </Link>
              ) : (
                <span className="text-xs text-[var(--admin-muted)]">No page acts on this yet</span>
              )}
              {item.approvePiece ? (
                <form action={approvePieceAction}>
                  <input type="hidden" name="piece" value={item.approvePiece} />
                  <input type="hidden" name="from" value="decisions" />
                  <button type="submit" data-approve={item.approvePiece} className={APPROVE}>
                    Approve
                  </button>
                </form>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {!all && group.items.length > FIRST ? (
        <div className="border-t border-[var(--admin-line)] px-4 py-2">
          <Link prefetch={false} href={`/admin/decisions?cause=${group.cause.key}`} className="inline-flex min-h-[40px] items-center text-sm font-semibold text-[var(--brand-accent-strong)] hover:underline">
            Show all {group.items.length}
            <span aria-hidden className="ml-1">→</span>
          </Link>
        </div>
      ) : null}
    </div>
  )
}
