import Link from 'next/link'
import { requireAdminSession } from '@/lib/admin/auth'
import { assertCan } from '@/lib/admin/rbac'
import { recordAuditEvent, queryAuditLog } from '@/lib/admin/audit'
import { AuditDetailButton } from './audit-detail'
import { formatBusinessTime, listParams, listQuery, periodLabel, readListPeriod, readPeriod } from '@/lib/admin/period'
import { DateControl } from '@/components/admin/ui/date-control'
import {
  ADMIN_CELL,
  ADMIN_CELL_ACTIONS,
  ADMIN_CELL_LABEL,
  ADMIN_CELL_NAME,
  ADMIN_EMPTY_CELL,
  ADMIN_EMPTY_ROW,
  ADMIN_ROW,
  ADMIN_TABLE,
  ADMIN_TABLE_WRAP,
  ADMIN_TBODY,
  ADMIN_THEAD,
} from '@/components/admin/table-card'

export const metadata = {
  title: 'Audit log | EventLinqs Admin',
  robots: { index: false, follow: false },
}

export const dynamic = 'force-dynamic'
export const revalidate = 0

interface PageProps {
  searchParams: Promise<{
    period?: string
    date?: string
    from?: string
    to?: string
    actor?: string
    action?: string
    target?: string
    cursor?: string
  }>
}

const KNOWN_ACTIONS = [
  'admin.session.login.success',
  'admin.session.login.failure',
  'admin.session.logout',
  'admin.totp.enrolled',
  'admin.totp.recovery_used',
  'admin.invite.created',
  'admin.invite.accepted',
  'admin.invite.revoked',
  'admin.dashboard.view',
  'admin.audit.viewed',
  // M7 pricing controls
  'admin.pricing.view',
  'admin.pricing.updated',
  // M7 organiser moderation
  'admin.organisers.view',
  'admin.organiser.approved',
  'admin.organiser.rejected',
  'admin.organiser.suspended',
  'admin.organiser.reinstated',
  // M7 user role management
  'admin.users.view',
  'admin.user.role_changed',
  // M7 event moderation
  'admin.events.view',
  'admin.event.paused',
  'admin.event.resumed',
  'admin.event.cancelled',
  'admin.event.takedown',
  'admin.event.archived',
  'admin.event.restored',
  // The event lifecycle (close-out C13): organiser and admin archive, restore
  // and delete all land here, with the actor's role snapshot.
  'event.archived',
  'event.restored',
  'event.deleted',
  // Trial gate T3: every page Bookedproof's read only connection took.
  'bookedproof.platform_read',
]

const KNOWN_TARGET_TYPES = [
  'admin_user',
  'admin_invite',
  'organisation',
  'profile',
  'pricing_rule',
  'event',
  'order',
  'refund_request',
  'stripe_dispute',
]

export default async function AdminAuditPage({ searchParams }: PageProps) {
  const session = await requireAdminSession()
  assertCan(session, 'admin.audit.read')
  const params = await searchParams

  // All dates until a period is chosen, bounded at Melbourne's midnights (section 11 (d); src/lib/admin/period.ts). The
  // From and To fields this replaced were read as UTC midnight, 11:00 in Melbourne.
  const now = new Date()
  const period = readListPeriod(params, now)
  const start = period ?? readPeriod({}, now)
  const filters = {
    fromIso: period?.start.toISOString(),
    beforeIso: period?.end.toISOString(),
    actorEmail: params.actor || undefined,
    actions: params.action ? [params.action] : undefined,
    targetTypes: params.target ? [params.target] : undefined,
    cursor: params.cursor ? Number(params.cursor) : undefined,
  }

  const result = await queryAuditLog(filters)

  await recordAuditEvent({
    action: 'admin.audit.viewed',
    session,
    metadata: { filters },
  })

  return (
    <div>
      <header className="mb-8">
        <p className="font-display text-xs uppercase tracking-[0.2em] text-[var(--admin-muted)]">Compliance</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">Audit log</h1>
        <p className="mt-2 max-w-2xl text-sm text-[var(--admin-soft)]">
          Append-only record of every admin action, newest first. Choose a period, then filter by actor, action and
          target; every time is Melbourne&apos;s. Each row opens its full metadata.
        </p>
      </header>

      <div className="mb-4">
        <DateControl
          path="/admin/audit"
          period={{ kind: start.kind, from: start.from, to: start.to, today: start.today }}
          allDates={period ? 'offered' : 'selected'}
          keep={{ actor: params.actor ?? '', action: params.action ?? '', target: params.target ?? '' }}
        />
      </div>

      <form method="GET" className="mb-6 grid grid-cols-1 gap-3 rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4 md:grid-cols-3">
        {Object.entries(listParams(period)).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <FilterField label="Actor email" name="actor" placeholder="founder@..." defaultValue={params.actor} />
        <SelectField label="Action" name="action" options={KNOWN_ACTIONS} defaultValue={params.action} />
        <SelectField label="Target type" name="target" options={KNOWN_TARGET_TYPES} defaultValue={params.target} />
        <div className="md:col-span-3 flex items-center justify-end gap-2">
          <Link prefetch={false}
            href="/admin/audit"
            className="rounded-md border border-[var(--admin-line)] px-3 py-1.5 text-xs uppercase tracking-[0.18em] text-[var(--admin-soft)] transition hover:bg-[var(--admin-tint-strong)] hover:text-[var(--admin-ink)]"
          >
            Reset
          </Link>
          <button
            type="submit"
            className="rounded-md bg-[var(--brand-accent)] px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--text-primary)]"
          >
            Apply
          </button>
        </div>
      </form>

      {/*
        THE BOX CLIPPED ITS OWN TABLE, AND FIFTY CONTROLS WITH IT.

        MEASURED, 21 September 2026, signed in as an admin against a served
        build (scripts/verify/admin-tables-fit-drive.mjs): this seven-column
        table renders 1,027px wide inside a box showing 340 of them at 390 and
        718 at 768, and the box was `overflow-hidden`. That is not a scroller,
        it is a CLIP: every View button sat at x 1,274 to 1,326, outside a
        visible 24 to 366, with no scrollbar and no gesture that reaches them.
        Fifty dead controls on the one screen that exists to let somebody read
        what was done and by whom.

        It is the same defect the organiser's discount codes table had on the
        same day, in the same shape, and it is worth noting that this one is
        WORSE at 768 than at 390 in absolute terms: 612 hidden pixels against
        687, on a tablet nobody thinks of as a small screen.

        The scroller closed the clip on that same day. It did NOT close the
        second half, measured by the same drive: swiped to the right edge, the
        timestamp that says WHICH entry this is left the screen, and the seven
        values belonged to nobody. That is what the card presentation below
        closes, on this and on every other admin table
        (src/components/admin/table-card.ts).
      */}
      <div className={ADMIN_TABLE_WRAP}>
        <table className={ADMIN_TABLE}>
          <thead className={ADMIN_THEAD}>
            <tr>
              <th className="px-4 py-3 font-medium">When</th>
              <th className="px-4 py-3 font-medium">Actor</th>
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="px-4 py-3 font-medium">Action</th>
              <th className="px-4 py-3 font-medium">Target</th>
              <th className="px-4 py-3 font-medium">IP</th>
              <th className="px-4 py-3 font-medium">Detail</th>
            </tr>
          </thead>
          <tbody className={ADMIN_TBODY}>
            {result.rows.length === 0 ? (
              <tr className={ADMIN_EMPTY_ROW}>
                <td colSpan={7} className={ADMIN_EMPTY_CELL}>
                  {period ? `No matching entries in ${periodLabel(period)}.` : 'No matching entries.'}
                </td>
              </tr>
            ) : (
              result.rows.map(row => (
                <tr key={row.id} className={ADMIN_ROW}>
                  <td className={`${ADMIN_CELL_NAME} whitespace-nowrap text-[var(--admin-ink)]`}>
                    {formatBusinessTime(row.created_at)}
                  </td>
                  <td className={`${ADMIN_CELL} text-[var(--admin-ink)]`}>
                    <span className={ADMIN_CELL_LABEL}>Actor</span>
                    {row.actor_email_snapshot ?? 'anonymous'}
                  </td>
                  <td className={`${ADMIN_CELL} text-[var(--admin-soft)]`}>
                    <span className={ADMIN_CELL_LABEL}>Role</span>
                    {row.actor_role_snapshot ?? '-'}
                  </td>
                  <td className={`${ADMIN_CELL} font-mono text-xs text-[var(--admin-ink)]`}>
                    <span className={ADMIN_CELL_LABEL}>Action</span>
                    {row.action}
                  </td>
                  <td className={`${ADMIN_CELL} text-[var(--admin-soft)]`}>
                    <span className={ADMIN_CELL_LABEL}>Target</span>
                    {row.target_type ? `${row.target_type}:${row.target_id ?? '-'}` : '-'}
                  </td>
                  <td className={`${ADMIN_CELL} font-mono text-xs text-[var(--admin-soft)]`}>
                    <span className={ADMIN_CELL_LABEL}>IP</span>
                    {row.ip ?? '-'}
                  </td>
                  <td className={ADMIN_CELL_ACTIONS}>
                    <AuditDetailButton row={row} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex items-center justify-end">
        {result.nextCursor ? (
          <Link prefetch={false}
            href={`/admin/audit${listQuery(period, { actor: params.actor ?? '', action: params.action ?? '', target: params.target ?? '', cursor: String(result.nextCursor) })}`}
            className="rounded-md border border-[var(--admin-line)] px-3 py-1.5 text-xs uppercase tracking-[0.18em] text-[var(--admin-soft)] transition hover:bg-[var(--admin-tint-strong)] hover:text-[var(--admin-ink)]"
          >
            Older entries
          </Link>
        ) : (
          <span className="text-xs uppercase tracking-[0.18em] text-[var(--admin-muted)]">End of log</span>
        )}
      </div>
    </div>
  )
}

function FilterField(props: {
  label: string
  name: string
  type?: string
  placeholder?: string
  defaultValue?: string
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs uppercase tracking-[0.18em] text-[var(--admin-muted)]">{props.label}</span>
      <input
        type={props.type ?? 'text'}
        name={props.name}
        placeholder={props.placeholder}
        defaultValue={props.defaultValue ?? ''}
        className="w-full rounded-md border border-[var(--admin-line)] bg-[var(--admin-tint)] px-3 py-2 text-sm text-[var(--admin-ink)] outline-none focus:border-[var(--brand-accent)] focus:ring-2 focus:ring-[var(--brand-accent)]"
      />
    </label>
  )
}

function SelectField(props: { label: string; name: string; options: string[]; defaultValue?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs uppercase tracking-[0.18em] text-[var(--admin-muted)]">{props.label}</span>
      <select
        name={props.name}
        defaultValue={props.defaultValue ?? ''}
        className="w-full rounded-md border border-[var(--admin-line)] bg-[var(--admin-tint)] px-3 py-2 text-sm text-[var(--admin-ink)] outline-none focus:border-[var(--brand-accent)] focus:ring-2 focus:ring-[var(--brand-accent)]"
      >
        <option value="">Any</option>
        {props.options.map(o => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    </label>
  )
}

