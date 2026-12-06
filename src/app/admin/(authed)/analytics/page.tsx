import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { AdminStatTile } from '@/components/admin/admin-stat-tile'
import { getAnalyticsDashboard, ANALYTICS_CURRENCY } from '@/lib/admin/analytics'
import { formatMoneyDisplay } from '@/lib/money/format'
import { PLATFORM_TIME_ZONE } from '@/lib/dates/event-time'
import { periodLabel, readPeriod } from '@/lib/admin/period'
import { DateControl } from '@/components/admin/ui/date-control'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Analytics | EventLinqs Admin',
  robots: { index: false, follow: false },
}

// Exact-cents display (item 9 fix): never round revenue to whole dollars.
function money(cents: number): string {
  return formatMoneyDisplay(cents, ANALYTICS_CURRENCY)
}
function monthLabel(ym: string): string {
  const [y, m] = ym.split('-')
  const d = new Date(Number(y), Number(m) - 1, 1)
  return d.toLocaleDateString('en-AU', { month: 'short', year: '2-digit', timeZone: PLATFORM_TIME_ZONE })
}

export default async function AdminAnalyticsPage({ searchParams }: { searchParams: Promise<{ period?: string; date?: string; from?: string; to?: string }> }) {
  const params = await searchParams
  const session = await requireAdminSession()
  if (!can(session, 'admin.pricing.manage')) redirect('/admin')

  await recordAuditEvent({ action: 'admin.analytics.view', session })

  // The selected period only, a month unless another is chosen, on Melbourne's business days (section 11 (d) and (i)).
  const now = new Date()
  const period = readPeriod(params, now, 'month')
  const { summary, byMonth, topOrganisers } = await getAnalyticsDashboard({ start: period.start, end: period.end })
  const maxMonth = Math.max(1, ...byMonth.map(p => p.gmvCents))

  return (
    <div>
      <header className="mb-8">
        <p className="font-display text-xs uppercase tracking-[0.2em] text-[var(--admin-muted)]">Finance</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">Analytics, {periodLabel(period)}</h1>
        <p className="mt-2 max-w-2xl text-sm text-[var(--admin-soft)]">
          Gross merchandise value and platform revenue of the orders made in this period, test orders left out. GMV counts
          sold orders (confirmed, partially refunded, refunded); a paid order is one above $0; net GMV subtracts the
          completed refunds of these orders.
        </p>
      </header>
      <div className="mb-6">
        <DateControl path="/admin/analytics" period={{ kind: period.kind, from: period.from, to: period.to, today: period.today }} />
      </div>

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <AdminStatTile label="Gross GMV" value={money(summary.grossGmvCents)} hint={`${summary.paidOrders} paid orders`} status="ok" />
        <AdminStatTile label="Platform revenue" value={money(summary.platformRevenueCents)} status="ok" />
        <AdminStatTile label="Refunded" value={money(summary.refundedCents)} status={summary.refundedCents > 0 ? 'warn' : 'pending'} />
        <AdminStatTile label="Net GMV" value={money(summary.netGmvCents)} status="ok" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-6">
          <h2 className="font-display text-lg font-semibold text-[var(--admin-ink)]">GMV by month, Melbourne time</h2>
          {byMonth.length === 0 ? (
            <p className="mt-3 text-sm text-[var(--admin-soft)]">No sold orders in this period.</p>
          ) : (
            <ul className="mt-5 space-y-3">
              {byMonth.map(p => (
                <li key={p.month} className="flex items-center gap-3">
                  <span className="w-12 shrink-0 text-xs uppercase tracking-[0.12em] text-[var(--admin-muted)]">{monthLabel(p.month)}</span>
                  <span className="relative h-6 flex-1 overflow-hidden rounded bg-[var(--admin-tint)]">
                    <span
                      className="absolute inset-y-0 left-0 rounded bg-[var(--brand-accent)]/70"
                      style={{ width: `${Math.max(2, Math.round((p.gmvCents / maxMonth) * 100))}%` }}
                    />
                  </span>
                  <span className="w-20 shrink-0 text-right text-xs text-[var(--admin-soft)]">{money(p.gmvCents)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-6">
          <h2 className="font-display text-lg font-semibold text-[var(--admin-ink)]">Top organisers by GMV</h2>
          {topOrganisers.length === 0 ? (
            <p className="mt-3 text-sm text-[var(--admin-soft)]">No organiser sales in this period.</p>
          ) : (
            <ol className="mt-4 space-y-2">
              {topOrganisers.map((o, i) => (
                <li key={o.organisationId} className="flex items-center justify-between gap-3 rounded-md border border-[var(--admin-line)] px-3 py-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="text-[var(--admin-muted)]">{i + 1}</span>
                    <Link prefetch={false} href={`/admin/organisers/${o.organisationId}`} className="truncate text-[var(--brand-accent-strong)] hover:underline">{o.name}</Link>
                  </span>
                  <span className="shrink-0 text-[var(--admin-soft)]">{money(o.gmvCents)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  )
}
