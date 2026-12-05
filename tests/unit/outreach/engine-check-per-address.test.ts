import { describe, expect, it } from 'vitest'
import { engineRecheckStore } from '@/lib/outreach/engine-recheck'

/*
 * THE ENGINE'S OWN RECORDED CHECK, PER ADDRESS (Lawal, 5 December 2026, 19:42 (1): "The engine's own recorded check
 * against Spam Act 2003 Schedule 2 clause 4, per address, automatically"). Read on production at 21:42 that night
 * (EVIDENCE/EL-5DEC/acquisition/person-ticked-out.txt): 60 addresses ticked by a person carried no engine check at all,
 * because the engine's turn read only addresses nobody had ticked. The turn now reads every address the engine has not
 * cleared itself: unticked, or ticked by a person only.
 */
type Call = { table: string; filters: [string, unknown][] }
function fakeDb() {
  const calls: Call[] = []
  const chain = (call: Call) => {
    const b: Record<string, unknown> = {}
    for (const m of ['select', 'order', 'limit', 'range']) b[m] = () => b
    for (const m of ['eq', 'neq', 'in', 'is', 'gte', 'lte', 'ilike']) b[m] = (col: string, val: unknown) => (call.filters.push([`${m}:${col}`, val]), b)
    b.not = (col: string, op: string, val: unknown) => (call.filters.push([`not:${col}:${op}`, val]), b)
    b.or = (expr: string) => (call.filters.push(['or', expr]), b)
    b.maybeSingle = async () => ({ data: null, error: null })
    b.single = async () => ({ data: null, error: null })
    b.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null })
    return b
  }
  const db = { from: (table: string) => { const call: Call = { table, filters: [] }; calls.push(call); return chain(call) } }
  return { db: db as never, calls }
}

describe("the engine's turn reads every address it has not cleared itself", () => {
  it('unticked addresses and addresses only a person ticked, never one the engine already cleared', async () => {
    const { db, calls } = fakeDb()
    expect(await engineRecheckStore(db).unticked()).toEqual([])
    const read = calls.find((c) => c.table === 'organiser_contacts')
    expect(read).toBeDefined()
    const filters = read?.filters ?? []
    expect(filters).toEqual(expect.arrayContaining([['eq:channel', 'email'], ['eq:basis', 'conspicuous_publication']]))
    // Not the old read of unticked addresses alone, which left every person's tick unchecked by the engine.
    expect(filters.some(([k]) => k === 'eq:no_marketing_statement_checked')).toBe(false)
    const or = filters.find(([k]) => k === 'or')?.[1]
    expect(or).toBe('no_marketing_statement_checked.eq.false,page_checked_by.is.null,page_checked_by.neq.engine')
  })
})
