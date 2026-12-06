import { beforeEach, describe, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * ANALYTICS READS THE SELECTED PERIOD (Lawal, 5 December 2026, 20:53, section 11 (d): "dates everywhere they apply ...
 * each period reads that period's own records ... in Melbourne's business day"; (i): "bounded queries that stay fast at
 * many times today's volume"). The analytics page read every order and every refund ever made, on every load, with no
 * date control, and put each order in its UTC month. It now reads the selected period's orders (Melbourne's business
 * day, a month unless another period is chosen), the refunds of those orders only, and puts each order in its Melbourne
 * month.
 */
const from = vi.fn()
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from }) }))
const { getAnalyticsDashboard, monthKeyIn } = await import('@/lib/admin/analytics')

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n')

type Row = Record<string, unknown>
function database(orders: Row[], refunds: Row[]) {
  const filters: Record<string, [string, string, unknown][]> = {}
  from.mockImplementation((table: string) => ({
    select: () => {
      const seen: [string, string, unknown][] = (filters[table] ??= [])
      let inIds: string[] | null = null
      const chain: Record<string, unknown> = {}
      for (const op of ['eq', 'gte', 'lt']) chain[op] = (col: string, v: unknown) => (seen.push([op, col, v]), chain)
      chain.in = (col: string, v: string[]) => {
        seen.push(['in', col, v])
        if (col === 'order_id') inIds = v
        return chain
      }
      chain.limit = async () => ({ data: [{ id: 'org-a', name: 'A' }], error: null })
      chain.order = () => ({
        range: async (s: number, e: number) => {
          const rows = table === 'orders' ? orders : table === 'refunds' ? refunds.filter((r) => inIds === null || inIds.includes(r.order_id as string)) : []
          return { data: rows.slice(s, e + 1), error: null }
        },
      })
      return chain
    },
  }))
  return filters
}

beforeEach(() => from.mockReset())

describe('analytics reads the selected period', () => {
  test("an order is in its Melbourne month, not its UTC month", () => {
    // 31 August 2026, 15:00 UTC is 1 September, 01:00 in Melbourne (AEST, UTC+10).
    expect(monthKeyIn('2026-08-31T15:00:00Z')).toBe('2026-09')
    expect(monthKeyIn('2026-08-31T13:00:00Z')).toBe('2026-08')
  })

  test("reads the period's orders only, and the refunds of those orders only", async () => {
    const start = new Date('2026-11-30T13:00:00Z')
    const end = new Date('2026-12-31T13:00:00Z')
    const filters = database(
      [{ id: 'o1', total_cents: 5000, platform_fee_cents: 300, status: 'confirmed', created_at: '2026-12-02T01:00:00Z', organisation_id: 'org-a' }],
      [
        { order_id: 'o1', amount_cents: 1000, status: 'completed' },
        { order_id: 'o-from-another-period', amount_cents: 9999, status: 'completed' },
      ],
    )
    const dash = await getAnalyticsDashboard({ start, end })
    expect(filters.orders).toContainEqual(['gte', 'created_at', start.toISOString()])
    expect(filters.orders).toContainEqual(['lt', 'created_at', end.toISOString()])
    expect(filters.orders).toContainEqual(['eq', 'is_test', false])
    expect(filters.refunds).toContainEqual(['in', 'order_id', ['o1']])
    expect(dash.summary.refundedCents).toBe(1000)
    expect(dash.summary.netGmvCents).toBe(4000)
    expect(dash.byMonth).toEqual([{ month: '2026-12', gmvCents: 5000 }])
  })

  test('the page has the one date control, a month unless another period is chosen', () => {
    const page = read('src/app/admin/(authed)/analytics/page.tsx')
    expect(page).toContain('<DateControl path="/admin/analytics"')
    expect(page).toContain("readPeriod(params, now, 'month')")
    expect(page).toContain('getAnalyticsDashboard({ start: period.start, end: period.end })')
  })
})
