import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * ORDERS BY PERIOD (Lawal, 5 December 2026, 20:53; the master order's section 11 (d): "dates everywhere they apply:
 * previous, next, calendar, day, week, month, custom; each period reads that period's own records, ... survives refresh
 * and direct links, in Melbourne's business day"). The Orders list paged through every order ever made with a search
 * and no period. It now carries the one date control: all dates until a period is chosen, then only the orders created
 * in it, the search and the pages kept with the period in the address.
 */
const calls: [string, ...unknown[]][] = []
const from = vi.fn()
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from }) }))
const { listOrdersForAdmin } = await import('@/lib/admin/orders')

function database() {
  from.mockImplementation((table: string) => {
    calls.push(['from', table])
    const chain: Record<string, unknown> = {}
    for (const op of ['select', 'order', 'range', 'or', 'gte', 'lt', 'eq']) chain[op] = (...a: unknown[]) => (calls.push([op, ...a]), chain)
    chain.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok)
    return chain
  })
}

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n')

beforeEach(() => {
  calls.length = 0
  from.mockReset()
  database()
})

describe('the Orders list reads the chosen period', () => {
  it("with a period, only the orders created in it (Melbourne's bounds as given)", async () => {
    const start = new Date('2026-11-30T13:00:00Z')
    const end = new Date('2026-12-31T13:00:00Z')
    await listOrdersForAdmin({ page: 1, range: { start, end } })
    expect(calls).toContainEqual(['gte', 'created_at', start.toISOString()])
    expect(calls).toContainEqual(['lt', 'created_at', end.toISOString()])
  })

  it('with no period, every date, as before', async () => {
    await listOrdersForAdmin({ page: 1 })
    expect(calls.some(([op]) => op === 'gte' || op === 'lt')).toBe(false)
  })

  it('the page carries the one date control, all dates first, and keeps the search and the period in every link', () => {
    const page = read('src/app/admin/(authed)/orders/page.tsx')
    expect(page).toContain('readListPeriod(sp, now)')
    expect(page).toContain('<DateControl path="/admin/orders"')
    expect(page).toContain('allDates=')
    expect(page).toContain('keep={{ q: search ?? \'\' }}')
    expect(page).toContain('range: period ? { start: period.start, end: period.end } : undefined')
    // The pages and the search form carry the period, so neither drops it.
    expect(page).toContain('listQuery(period, { q: search ?? \'\', page: String(page - 1) })')
    expect(page).toContain('listQuery(period, { q: search ?? \'\', page: String(page + 1) })')
    expect(page).toContain('listParams(period)')
  })
})
