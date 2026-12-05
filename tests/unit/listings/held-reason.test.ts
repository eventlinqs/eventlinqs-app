import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PARTNER_TYPES } from '@/lib/listings/collect-store'

/*
 * A HOLD'S REASON. The PM's 02:40 of 19 November 2026 (gap 1, check c) narrowed the day judge's 'held without a reason' to
 * partner sources, as a high confidence find from any other source then waited for a person by design. SUPERSEDED by
 * Lawal's 19:42 (2) of 5 December 2026, "no 'held for a person'; a held item carries its next check time and owner" (LAW
 * 56: the founder's latest explicit decision over an older project rule; lessons register row 89): narrowed, the check
 * never counted the 143 waiting rows production held with no reason that evening. This test asserted the narrowed query
 * and is updated to the newer ruling, as the commit says; every waiting find with no reason is counted, whatever its source.
 */
describe("the day judge's held without a reason", () => {
  const store = readFileSync(join(process.cwd(), 'src/lib/listings/discovery-day-store.ts'), 'utf8').replace(/\r\n/g, '\n')
  const at = store.indexOf("'the nights held without a reason'")
  // The whole count( call, to its closing line: a filter chained after the reasons would otherwise go unread (the break
  // drill of 21:18 on 5 December 2026 put the partner filter back after it and this test passed until it read this far).
  const query = store.slice(at, store.indexOf('\n    )', at))

  it('counts every waiting find with no reason named, from any source', () => {
    expect(at).toBeGreaterThan(-1)
    expect(query).toMatch(/\.eq\('status', 'waiting'\)/)
    expect(query).toMatch(/\.eq\('reasons', '\{\}'\)/)
    expect(query).not.toMatch(/source_type/)
    expect(query).not.toMatch(/PARTNER_TYPES/)
  })

  it("the partner types are the partner rule's own", () => {
    expect([...PARTNER_TYPES].sort()).toEqual(['organiser_submission', 'venue_partnership'])
  })
})
