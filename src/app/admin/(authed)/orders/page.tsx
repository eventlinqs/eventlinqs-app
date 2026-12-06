import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { listOrdersForAdmin } from '@/lib/admin/orders'
import { listParams, listQuery, periodLabel, readListPeriod, readPeriod } from '@/lib/admin/period'
import { DateControl } from '@/components/admin/ui/date-control'
import {
  ADMIN_CELL,
  ADMIN_CELL_LABEL,
  ADMIN_CELL_NAME,
  ADMIN_EMPTY_CELL,
  ADMIN_EMPTY_ROW,
  ADMIN_ROW,
  ADMIN_ROW_CONTROL,
  ADMIN_TABLE,
  ADMIN_TABLE_WRAP,
  ADMIN_TBODY,
  ADMIN_THEAD,
} from '@/components/admin/table-card'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Orders | EventLinqs Admin',
  robots: { index: false, follow: false },
}

type SearchParams = Promise<{ q?: string; page?: string; period?: string; date?: string; from?: string; to?: string }>

function money(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-AU', { style: 'currency', currency }).format(cents / 100)
}

export default async function AdminOrdersPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireAdminSession()
  if (!can(session, 'admin.refunds.process')) redirect('/admin')

  const sp = await searchParams
  const search = sp.q?.trim() || undefined
  const page = sp.page ? Math.max(Number(sp.page) || 1, 1) : 1
  // All dates until the address names a period (section 11 (d); src/lib/admin/period.ts, readListPeriod).
  const now = new Date()
  const period = readListPeriod(sp, now)
  const start = period ?? readPeriod({}, now)

  await recordAuditEvent({
    action: 'admin.orders.view',
    session,
    metadata: { search: search ?? null, page, period: period ? listParams(period) : null },
  })

  const { rows, hasMore } = await listOrdersForAdmin({ search, page, range: period ? { start: period.start, end: period.end } : undefined })

  return (
    <div>
      <header className="mb-8">
        <p className="font-display text-xs uppercase tracking-[0.2em] text-[var(--admin-muted)]">Operations</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">Orders</h1>
        <p className="mt-2 max-w-2xl text-sm text-[var(--admin-soft)]">
          Find an order to view its tickets and issue a refund. Search by order number or buyer email.
          Every refund is recorded in the audit log.
        </p>
        <p className="mt-3 text-sm">
          <Link prefetch={false} href="/admin/orders/unfulfilled" className="text-[var(--brand-accent-strong)] hover:underline">
            Money taken, no ticket
          </Link>
          <span className="text-[var(--admin-muted)]">: buyers charged who hold no ticket, checked against Stripe.</span>
        </p>
      </header>

      <div className="mb-4">
        <DateControl path="/admin/orders" period={{ kind: start.kind, from: start.from, to: start.to, today: start.today }} allDates={period ? 'offered' : 'selected'} keep={{ q: search ?? '' }} />
      </div>

      <form method="GET" className="mb-6 flex flex-wrap items-end gap-3 rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4">
        {Object.entries(listParams(period)).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <label className="block flex-1 min-w-[240px]">
          <span className="mb-1.5 block text-xs uppercase tracking-[0.18em] text-[var(--admin-muted)]">Search</span>
          <input
            type="text"
            name="q"
            placeholder="Order number or buyer email"
            defaultValue={search ?? ''}
            className="w-full rounded-md border border-[var(--admin-line)] bg-[var(--admin-tint)] px-3 py-2 text-sm text-[var(--admin-ink)] outline-none focus:border-[var(--brand-accent)] focus:ring-2 focus:ring-[var(--brand-accent)]"
          />
        </label>
        <button
          type="submit"
          className="min-h-[44px] rounded-md bg-[var(--brand-accent)] px-4 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--text-primary)]"
        >
          Search
        </button>
        <Link prefetch={false}
          href="/admin/orders"
          className="min-h-[44px] rounded-md border border-[var(--admin-line)] px-3 py-2 text-xs uppercase tracking-[0.18em] text-[var(--admin-soft)] transition hover:bg-[var(--admin-tint-strong)] hover:text-[var(--admin-ink)]"
        >
          Reset
        </Link>
      </form>

      {/* Below lg this stops being a table and each order becomes a card
          carrying its own headings: src/components/admin/table-card.ts. */}
      <div className={ADMIN_TABLE_WRAP}>
        <table className={`${ADMIN_TABLE} lg:min-w-[720px]`}>
          <thead className={ADMIN_THEAD}>
            <tr>
              <th className="px-4 py-3 font-medium">Order</th>
              <th className="px-4 py-3 font-medium">Event</th>
              <th className="px-4 py-3 font-medium">Buyer</th>
              <th className="px-4 py-3 font-medium">Total</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className={ADMIN_TBODY}>
            {rows.length === 0 ? (
              <tr className={ADMIN_EMPTY_ROW}>
                <td colSpan={5} className={ADMIN_EMPTY_CELL}>
                  {search ? `No orders match this search${period ? ` in ${periodLabel(period)}` : ''}.` : period ? `No orders in ${periodLabel(period)}.` : 'No orders yet.'}
                </td>
              </tr>
            ) : (
              rows.map(o => (
                <tr key={o.id} className={ADMIN_ROW}>
                  <td className={ADMIN_CELL_NAME}>
                    <Link prefetch={false}
                      href={`/admin/orders/${o.id}`}
                      className={`${ADMIN_ROW_CONTROL} font-medium text-[var(--brand-accent-strong)] hover:underline`}
                    >
                      {o.order_number}
                    </Link>
                  </td>
                  <td className={`${ADMIN_CELL} text-[var(--admin-soft)]`}>
                    <span className={ADMIN_CELL_LABEL}>Event</span>
                    {o.event_title ?? '-'}
                  </td>
                  <td className={`${ADMIN_CELL} text-[var(--admin-soft)]`}>
                    <span className={ADMIN_CELL_LABEL}>Buyer</span>
                    {o.buyer_email ?? '-'}
                  </td>
                  <td className={`${ADMIN_CELL} text-[var(--admin-soft)]`}>
                    <span className={ADMIN_CELL_LABEL}>Total</span>
                    {money(o.total_cents, o.currency)}
                  </td>
                  <td className={`${ADMIN_CELL} text-[var(--admin-soft)]`}>
                    <span className={ADMIN_CELL_LABEL}>Status</span>
                    {o.status.replace(/_/g, ' ')}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex items-center justify-between text-xs uppercase tracking-[0.18em] text-[var(--admin-muted)]">
        <span>Page {page}</span>
        <div className="flex gap-2">
          {page > 1 ? (
            <Link prefetch={false}
              href={`/admin/orders${listQuery(period, { q: search ?? '', page: String(page - 1) })}`}
              className="rounded-md border border-[var(--admin-line)] px-3 py-2 hover:bg-[var(--admin-tint-strong)] hover:text-[var(--admin-ink)]"
            >
              Previous
            </Link>
          ) : null}
          {hasMore ? (
            <Link prefetch={false}
              href={`/admin/orders${listQuery(period, { q: search ?? '', page: String(page + 1) })}`}
              className="rounded-md border border-[var(--admin-line)] px-3 py-2 hover:bg-[var(--admin-tint-strong)] hover:text-[var(--admin-ink)]"
            >
              Next
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  )
}
