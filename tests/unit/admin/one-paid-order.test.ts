import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { aggregateGmv, isPaidOrder } from '@/lib/admin/analytics'
import { figuresFor, lastWeeks, type Rows } from '@/lib/growth/weekly-math'
import { sixNumbersFor } from '@/lib/growth/six-numbers'

/*
 * ONE PAID ORDER (Lawal, 5 December 2026, 20:53, section 11 (e): "six paid orders alongside zero paid tickets for
 * apparently similar periods ... reconcile the underlying definitions rather than simply redesign the cards"). The
 * console counted three ways: the growth week's "Paid orders" took every sold order, free registrations at $0 and test
 * orders included; the six numbers' "Paid tickets" took sold orders above $0, test orders included; Today and the
 * analytics page took sold orders, $0 included, test orders left out. One definition now, the one the six numbers'
 * header and Automation already state: a paid order is a sold order (confirmed, partly refunded or refunded) with a total
 * above zero, in AUD, never a test order (the PM's 22:50 of 28 November, fix (d): "test orders never count in sales,
 * revenue or ticket figures").
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n')

describe('one paid order, everywhere the console counts one', () => {
  it('a free registration ($0) is sold but not paid; a pending order is neither', () => {
    expect(isPaidOrder({ status: 'confirmed', total_cents: 4500 })).toBe(true)
    expect(isPaidOrder({ status: 'refunded', total_cents: 3000 })).toBe(true)
    expect(isPaidOrder({ status: 'confirmed', total_cents: 0 })).toBe(false)
    expect(isPaidOrder({ status: 'pending', total_cents: 4500 })).toBe(false)
  })

  it('the GMV summary (the dashboard, analytics and Today) counts paid orders only', () => {
    const s = aggregateGmv(
      [
        { total_cents: 4500, platform_fee_cents: 300, status: 'confirmed' },
        { total_cents: 0, platform_fee_cents: 0, status: 'confirmed' },
        { total_cents: 0, platform_fee_cents: 0, status: 'refunded' },
      ],
      [],
    )
    expect(s.paidOrders).toBe(1)
    expect(s.grossGmvCents).toBe(4500)
  })

  it("the growth week's paid orders are the six numbers' paid orders: a free registration counts in neither", () => {
    const NOW = new Date('2026-10-27T23:00:00Z')
    const { last } = lastWeeks(NOW, 'Australia/Sydney')
    const at = (local: string) => new Date(`${local}+11:00`).toISOString()
    const order = (organisationId: string, totalCents: number, ticketCount: number) => ({
      totalCents, platformFeeCents: totalCents > 0 ? 300 : 0, status: 'confirmed', createdAt: at('2026-10-21T09:00:00'),
      organisationId, eventId: `ev-${organisationId}`, retainedCents: null, processingCents: null, ticketCount,
    })
    const rows: Rows = {
      listings: [], visits: [], demand: [], saves: [], subscribers: [], refunds: [],
      orders: [order('org-paid', 4500, 2), order('org-free-1', 0, 1), order('org-free-2', 0, 3)],
    } as unknown as Rows
    const f = figuresFor(rows, last)
    expect(f.conversion.orders).toBe(1)
    expect(f.health.organisersSold).toBe(1)
    const tickets = sixNumbersFor(rows, last).find((x) => x.key === 'tickets')
    expect(tickets?.value).toBe(2)
  })

  it("the growth week and the plan gates read no test order (each file's orders read)", () => {
    for (const file of ['src/lib/growth/weekly.ts', 'src/lib/growth/plan-gates.ts']) {
      const src = read(file)
      const start = src.indexOf(".from('orders')")
      const ordersRead = src.slice(start, src.indexOf('.range(', start))
      expect(ordersRead, file).toContain(".eq('is_test', false)")
    }
  })

  it("Today's paid orders are the GMV summary's, never the count of rows read", () => {
    const src = read('src/lib/admin/today-summary.ts')
    expect(src).not.toContain('value: orders.length')
    expect(src).toContain('.paidOrders')
  })
})
