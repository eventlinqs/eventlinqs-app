import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * THE AUDIT LOG IN MELBOURNE'S DAYS (the master order's section 11 (d): "each period reads that period's own records ...
 * in Melbourne's business day"). Its From and To fields were read as UTC midnight (new Date('2026-12-06') is
 * 2026-12-06T00:00Z, 11:00 in Melbourne), so "From 6 Dec" missed the day's first eleven hours and "To 6 Dec" its last
 * thirteen; its When column printed UTC. It now carries the one date control, bounds each period at Melbourne's
 * midnights (the end exclusive), keeps the period in its "Older entries" link and prints each time in Melbourne's.
 */
const calls: [string, ...unknown[]][] = []
const from = vi.fn()
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from }) }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ from }) }))
const { queryAuditLog } = await import('@/lib/admin/audit')

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n')

beforeEach(() => {
  calls.length = 0
  from.mockReset()
  from.mockImplementation(() => {
    const chain: Record<string, unknown> = {}
    for (const op of ['select', 'order', 'limit', 'lt', 'gte', 'lte', 'ilike', 'in', 'returns']) chain[op] = (...a: unknown[]) => (calls.push([op, ...a]), chain)
    chain.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok)
    return chain
  })
})

describe('the audit log reads the chosen period', () => {
  it("bounds a period at Melbourne's midnights, the end exclusive", async () => {
    const start = '2026-12-05T13:00:00.000Z'
    const end = '2026-12-06T13:00:00.000Z'
    await queryAuditLog({ fromIso: start, beforeIso: end })
    expect(calls).toContainEqual(['gte', 'created_at', start])
    expect(calls).toContainEqual(['lt', 'created_at', end])
    expect(calls.some(([op]) => op === 'lte')).toBe(false)
  })

  it('the page carries the one date control in place of the UTC fields, and prints Melbourne time', () => {
    const page = read('src/app/admin/(authed)/audit/page.tsx')
    expect(page).toContain('readListPeriod(params, now)')
    expect(page).toMatch(/<DateControl\s+path="\/admin\/audit"/)
    expect(page).not.toContain('new Date(params.from)')
    expect(page).not.toContain('new Date(params.to)')
    expect(page).not.toContain(".toISOString().replace('T', ' ')")
    expect(page).toContain('formatBusinessTime(row.created_at)')
    // "Older entries" keeps the period and the other filters.
    expect(page).toContain('listQuery(period, {')
  })
})
