import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pieceCounts } from '@/lib/admin/founder-dashboard-math'

/*
 * ONE POST WAITING (Lawal, 5 December 2026, 20:53, section 11 (e): "three posts awaiting approval alongside eight posts
 * awaiting approval"). Three pages counted three ways: the decisions queue took the social store's own state, a piece of
 * this week's campaign whose newest revision is neither approved nor rejected and has not gone ('drafted', readCampaign
 * in src/lib/social/store.ts); the figures page took this week's pieces with no approval row of any revision; Automation
 * took the pieces planned in the last seven days less the approvals given in them. One definition now: the store's.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n')

type P = Parameters<typeof pieceCounts>[0][number]
const piece = (state: P['state'], over: Partial<P> = {}): P => ({ state, kind: 'week_ahead', postUrl: null, schedule: [], ...over })

describe('one post waiting, everywhere the console counts one', () => {
  it("counts the store's states: only a drafted piece waits; approved, rejected and gone do not", () => {
    const c = pieceCounts([
      piece('drafted'),
      piece('drafted', { kind: 'partner_kit' }),
      piece('approved', { schedule: [{ state: 'scheduled' }, { state: 'held' }] }),
      piece('rejected'),
      piece('gone', { postUrl: 'https://www.instagram.com/p/x' }),
      piece('gone', { kind: 'partner_kit', postUrl: 'sent' }),
    ])
    expect(c).toEqual({ pieces: 6, toApprove: 2, scheduled: 1, held: 1, posted: 1, kits: 2 })
  })

  it('the figures page counts from the store, never from approval rows of any revision', () => {
    const src = read('src/lib/admin/founder-dashboard.ts')
    expect(src).toContain('pieceCounts(')
    expect(src).toContain('readCampaign(')
    expect(src).not.toContain("from('social_piece_approvals')")
  })

  it('Automation counts from the store, never planned less approved', () => {
    const src = read('src/lib/admin/automation.ts')
    expect(src).toContain('pieceCounts(')
    expect(src).not.toMatch(/planned - approved/)
  })

  it("the decisions queue keeps the store's drafted state (src/lib/admin/today.ts)", () => {
    expect(read('src/lib/admin/today.ts')).toContain(".filter((p) => p.state === 'drafted')")
  })
})
