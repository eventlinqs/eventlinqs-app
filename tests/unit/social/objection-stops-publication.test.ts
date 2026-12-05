import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { approvalStands, objectionTo, objectionWords } from '@/lib/social/objection'

/*
 * AN OBJECTION STOPS ITS PENDING ACTION (Lawal's command of 5 December 2026, 10:14, section 8: "An explicit founder
 * objection must prevent the relevant pending action. Recheck the latest authority and cancellation state immediately
 * before external execution"; Part H: "The founder explicitly rejects a pending publication, and it does not publish").
 * Read from the code on 5 December: /admin/social offered Reject on an approved piece and answered that it would not post,
 * but the rejection was a history line only. scheduleApprovedPieces gave the approval its moments, publishDuePieces
 * posted it without reading decisions, and the piece still read approved (store.ts: approvals.includes(newest.version)
 * ahead of the rejection; lessons register row 43). Red before this change (no objection module, none of the wiring), green after.
 */
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
const APPROVED = { revision: 2, approvedAt: '2026-12-04T19:30:00.000Z' }
const rejection = (at: string, revision = 2, reason: string | null = 'Not this week') => ({ revision, decision: 'rejected', reason, at })

describe('a rejection stands against the approval it follows', () => {
  it('a rejection of the approved version, after the approval, stands; the database spelling of a time reads the same', () => {
    expect(objectionTo(APPROVED, [rejection('2026-12-04 21:00:00.5+00')])).toMatchObject({ reason: 'Not this week' })
    expect(objectionTo(APPROVED, [rejection('2026-12-05T08:00:00Z', 3)])).not.toBeNull()
  })
  it('a rejection before the approval, or of an older version, does not', () => {
    expect(objectionTo(APPROVED, [rejection('2026-12-04T18:00:00Z')])).toBeNull()
    expect(objectionTo(APPROVED, [rejection('2026-12-05T08:00:00Z', 1)])).toBeNull()
    expect(objectionTo(APPROVED, [{ ...rejection('2026-12-05T08:00:00Z'), decision: 'edited' }])).toBeNull()
  })
  it('a version is approved only while no rejection stands against its newest approval', () => {
    expect(approvalStands(2, [APPROVED], [])).toBe(true)
    expect(approvalStands(2, [APPROVED], [rejection('2026-12-05T08:00:00Z')])).toBe(false)
    expect(approvalStands(2, [APPROVED, { revision: 2, approvedAt: '2026-12-05T09:00:00Z' }], [rejection('2026-12-05T08:00:00Z')])).toBe(true)
    expect(approvalStands(3, [APPROVED], [])).toBe(false)
  })
  it('says why it is withdrawn, with the reason, in plain words', () => {
    expect(objectionWords(rejection('2026-12-05T08:00:30Z'))).toBe(
      'Withdrawn: rejected by a person at 2026-12-05 08:00 UTC: "Not this week". An objection stops its pending publication; edit or regenerate it to bring it back.',
    )
    expect(() => objectionTo(APPROVED, [rejection('not a time')])).toThrow('not a time')
  })
})

describe('every path that could post a rejected piece reads the rejection', () => {
  const store = read('src/lib/social/store.ts')
  const fn = (name: string, next: string) => store.slice(store.indexOf(`export async function ${name}(`), store.indexOf(next, store.indexOf(`export async function ${name}(`) + 10))
  it('the rejection withdraws every waiting publication of the piece at once', () => {
    const reject = fn('rejectPiece', '\nexport ')
    expect(reject).toContain(".from('social_piece_schedules').update({ state: 'held', held_reason: objectionWords(")
    expect(reject).toContain(".eq('piece_id', input.pieceId).eq('state', 'scheduled')")
  })
  it('the scheduler never gives a moment to an approval a rejection stands against, nor when the rejections cannot be read', () => {
    const scheduler = fn('scheduleApprovedPieces', '\nexport ')
    expect(scheduler).toContain('if (against === null || objectionTo({ revision: a.revision as number, approvedAt: a.approved_at as string }, against) !== null) continue')
  })
  it('the publishing run reads it again immediately before the provider is called, and holds on a failed read', () => {
    const run = fn('publishDuePieces', '\nexport ')
    const check = run.indexOf('const stands = await approvalStillStands(db, r.approval_id as string, pieceId)')
    expect(check).toBeGreaterThan(run.indexOf('const lateNow = latestAt ? pastLatest(latestAt, clock()) : null'))
    expect(check).toBeLessThan(run.indexOf('await opts.publisher({'))
    expect(store).toContain("if (error || !approval || against === null) return 'Not published: whether a person has objected could not be read just before posting, so it is held, never posted unchecked.'")
  })
  it('the admin reads a piece rejected after its approval as rejected, and the press says only what is true', () => {
    expect(store).toContain("approvalStands(newest.version, approvalRows, decisions) ? 'approved' : rejected ? 'rejected' : 'drafted'")
    expect(store).toContain('social_piece_approvals(revision, approved_at)')
    expect(read('src/app/admin/(authed)/social/actions.ts')).toContain('Any waiting publication is withdrawn, and the publishing run checks again just before it posts, so it will not post.')
  })
})
