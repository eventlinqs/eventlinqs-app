import { createAdminClient } from '@/lib/supabase/admin'
import { aggregateGmv, ANALYTICS_CURRENCY, type GmvOrderRow } from '@/lib/admin/analytics'
import type { TimetableRow } from '@/lib/ops/timetable-read'

/**
 * THE SELECTED DAY'S BUSINESS, READ FOR THAT DAY ONLY (Lawal, 5 December 2026, 20:53, sections 3, 4 and 6: "Historical
 * views must retrieve actual records for the selected period ... Every displayed metric must have an identifiable
 * meaning and traceable source"). Each figure is one definition over one table, bounded to [start, end):
 * - paid orders: orders created that day in a paid status (confirmed, partially refunded, refunded) with a total above
 *   zero, AUD, test orders left out: the one definition, isPaidOrder (src/lib/admin/analytics.ts; section 11 (e));
 * - net sales: those orders' totals less their completed refunds (aggregateGmv), never gross sales as revenue (law 2);
 * - new organisers: organisations created that day, test accounts left out;
 * - events published: events whose published_at falls that day, test events left out.
 * A read that fails returns its reason, never a zero.
 */
export type Figure = { ok: true; value: number } | { ok: false; why: string }

export interface DayBusiness {
  paidOrders: Figure
  netSalesCents: Figure
  newOrganisers: Figure
  eventsPublished: Figure
}

const ORDER_CAP = 5_000
const why = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e))

export async function readDayBusiness(start: Date, end: Date): Promise<DayBusiness> {
  const db = createAdminClient()
  const from = start.toISOString()
  const to = end.toISOString()
  const ordersP = (async (): Promise<{ paidOrders: Figure; netSalesCents: Figure }> => {
    const { data, error } = await db
      .from('orders')
      .select('id, total_cents, platform_fee_cents, status, currency')
      .in('status', ['confirmed', 'partially_refunded', 'refunded'])
      .eq('currency', ANALYTICS_CURRENCY)
      .eq('is_test', false)
      .gte('created_at', from)
      .lt('created_at', to)
      .limit(ORDER_CAP)
      .returns<(GmvOrderRow & { id: string; currency: string })[]>()
    if (error) return { paidOrders: { ok: false, why: why(error) }, netSalesCents: { ok: false, why: why(error) } }
    const orders = data ?? []
    let refunds: { amount_cents: number; status: string }[] = []
    if (orders.length > 0) {
      const r = await db.from('refunds').select('amount_cents, status').eq('status', 'completed').in('order_id', orders.map((o) => o.id)).returns<{ amount_cents: number; status: string }[]>()
      if (r.error) return { paidOrders: { ok: true, value: aggregateGmv(orders, []).paidOrders }, netSalesCents: { ok: false, why: why(r.error) } }
      refunds = r.data ?? []
    }
    const gmv = aggregateGmv(orders, refunds)
    return { paidOrders: { ok: true, value: gmv.paidOrders }, netSalesCents: { ok: true, value: gmv.netGmvCents } }
  })().catch((e: unknown) => ({ paidOrders: { ok: false as const, why: why(e) }, netSalesCents: { ok: false as const, why: why(e) } }))
  const organisersP = (async (): Promise<Figure> => {
    const { count, error } = await db.from('organisations').select('id', { count: 'exact', head: true }).gte('created_at', from).lt('created_at', to).eq('is_test', false)
    return error ? { ok: false, why: why(error) } : { ok: true, value: count ?? 0 }
  })().catch((e: unknown): Figure => ({ ok: false, why: why(e) }))
  const eventsP = (async (): Promise<Figure> => {
    const { count, error } = await db.from('events').select('id', { count: 'exact', head: true }).gte('published_at', from).lt('published_at', to).eq('is_test', false)
    return error ? { ok: false, why: why(error) } : { ok: true, value: count ?? 0 }
  })().catch((e: unknown): Figure => ({ ok: false, why: why(e) }))
  const [orders, newOrganisers, eventsPublished] = await Promise.all([ordersP, organisersP, eventsP])
  return { ...orders, newOrganisers, eventsPublished }
}

/** The engine's day from its timetable rows: each phase in exactly one of four counts. Pure. */
export function engineDay(rows: readonly Pick<TimetableRow, 'state'>[]): { done: number; toRun: number; lateOrMissed: number; failed: number } {
  let done = 0
  let toRun = 0
  let lateOrMissed = 0
  let failed = 0
  for (const r of rows) {
    if (r.state === 'done') done += 1
    else if (r.state === 'failed') failed += 1
    else if (r.state === 'late' || r.state === 'missed') lateOrMissed += 1
    else toRun += 1
  }
  return { done, toRun, lateOrMissed, failed }
}

/** The next phases still to run today, earliest first, at most `n`. Pure. */
export function nextPhases<T extends Pick<TimetableRow, 'state' | 'plannedStartMinutes'>>(rows: readonly T[], n: number): T[] {
  return rows
    .filter((r) => r.state === 'not yet' || r.state === 'running')
    .slice()
    .sort((a, b) => a.plannedStartMinutes - b.plannedStartMinutes)
    .slice(0, n)
}

/** Minutes after midnight as a Melbourne clock time, "6:30 am". Pure. */
export function clockOf(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24
  const m = minutes % 60
  const suffix = h < 12 ? 'am' : 'pm'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`
}
