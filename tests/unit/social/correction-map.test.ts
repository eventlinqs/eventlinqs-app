import { describe, expect, it } from 'vitest'
import { briefIdOf, storyBriefIdOf } from '@/lib/social/carousel-make'
import { CORRECTION_MARK, correctionPlan, correctRefusedPieces, failureOf, MAX_CORRECTIONS, serverBrief } from '@/lib/social/correction'

/*
 * A REFUSAL IS NEVER THE END (spec of 5 December 2026, sections 13 and 14; directive 0817 section 3). Red on c7841aa6b, where
 * nothing acted on the standing policy's refusals: production's dry run refused the same pieces six times a day from 23
 * November to 5 December 2026 (EVIDENCE/EL-5DEC/part2/social-refusals.txt). The reasons below are production's own words.
 */
const PROD = {
  unread: 'Slide 1 is the approved file melbourne-week-2026-12-07-01.jpg, not yet looked at and passed as printing no photo credit.',
  language: 'The code in force would draw it again: [language] "MWIJF- Annwen Roberts Quintet + The MW" is not correct English; write it again.',
  destination: 'Mozart & Murphy: /city/melbourne does not list it, so the post would send people to a page without it.',
  dayOver: '[night] It prints "Thu 3 Dec", a day already over; draw it again for the day it posts.',
  expired: '[intake] [timing] EXPIRED: its expiry, 2026-12-04T05:00:00+00:00, has passed; it is never published.',
  licence: "The cover's photograph has no approved, unexpired licence for its night.",
  odd: 'Something nobody has seen before.',
}

describe('every refusal production gave has a code and a correction', () => {
  it('reads each one', () => {
    expect(failureOf(PROD.unread)).toEqual({ code: 'ASSET_UNREAD', action: 'wait' })
    expect(failureOf(PROD.language)).toEqual({ code: 'TITLE_FORMAT_INVALID', action: 'redraw' })
    expect(failureOf(PROD.destination)).toEqual({ code: 'DESTINATION_INVALID', action: 'redraw' })
    expect(failureOf(PROD.dayOver)).toEqual({ code: 'CODE_CHANGED', action: 'redraw' })
    expect(failureOf(PROD.expired)).toEqual({ code: 'EVENT_EXPIRED', action: 'expire' })
    expect(failureOf(PROD.licence)).toEqual({ code: 'ASSET_PERMISSION_MISSING', action: 'redraw' })
    expect(failureOf(PROD.odd)).toEqual({ code: 'UNKNOWN_FAILURE', action: 'wait' })
  })
})

describe('the plan for one refused piece', () => {
  const base = { pieceId: 'p', serverMade: true, correctionsSoFar: 0 }
  it('expired wins over everything, so a passed night is never made again', () => {
    expect(correctionPlan({ ...base, reasons: [PROD.language, PROD.expired] }).action).toBe('expire')
  })
  it("the server's own piece, every refusal correctable, is made again", () => {
    const p = correctionPlan({ ...base, reasons: [PROD.language, PROD.destination] })
    expect(p).toMatchObject({ action: 'redraw', codes: ['TITLE_FORMAT_INVALID', 'DESTINATION_INVALID'] })
  })
  it('a studio piece is never made again here; it waits with its codes', () => {
    expect(correctionPlan({ ...base, serverMade: false, reasons: [PROD.language] }).action).toBe('wait')
  })
  it('one refusal with no automatic correction keeps the piece waiting, said', () => {
    const p = correctionPlan({ ...base, reasons: [PROD.language, PROD.unread] })
    expect(p.action).toBe('wait')
    expect(p.why).toContain('ASSET_UNREAD')
  })
  it(`bounded: after ${MAX_CORRECTIONS} corrections the brief is isolated, never made again by the same path`, () => {
    expect(correctionPlan({ ...base, correctionsSoFar: MAX_CORRECTIONS - 1, reasons: [PROD.destination] }).action).toBe('redraw')
    const p = correctionPlan({ ...base, correctionsSoFar: MAX_CORRECTIONS, reasons: [PROD.destination] })
    expect(p.action).toBe('wait')
    expect(p.why).toContain('isolated')
  })
})

describe("the server's own briefs", () => {
  it('names the carousel of a week and the story of a day for a city it makes, never another', () => {
    expect(serverBrief(briefIdOf('melbourne', '2026-12-07'), ['2026-12-07'], [])).toBe(true)
    expect(serverBrief(storyBriefIdOf('melbourne', '2026-12-05'), [], ['2026-12-05'])).toBe(true)
    expect(serverBrief(briefIdOf('geelong', '2026-12-07'), ['2026-12-07'], [])).toBe(false)
    expect(serverBrief('5b1f0c2a-9d8e-4f7a-b6c5-d4e3f2a1b0c9', ['2026-12-07'], ['2026-12-05'])).toBe(false)
  })
})

/** A store holding pieces and intake records, recording every write. */
function fakeDb(pieces: { id: string; kind: string }[], records: { id: string; brief_id: string; piece_id: string; state: string; check_reasons: string[] }[]) {
  const updates: { id: string; values: Record<string, unknown> }[] = []
  const from = (table: string) => {
    const rows = table === 'social_pieces' ? pieces : records
    const q = {
      filters: [] as ((r: Record<string, unknown>) => boolean)[],
      values: null as Record<string, unknown> | null,
      select() {
        return q
      },
      in(col: string, vals: string[]) {
        q.filters.push((r) => vals.includes(String(r[col])))
        return q
      },
      eq(col: string, val: string) {
        q.filters.push((r) => r[col] === val)
        if (q.values) {
          updates.push({ id: val, values: q.values })
          return Promise.resolve({ error: null })
        }
        return q
      },
      update(values: Record<string, unknown>) {
        q.values = values
        return q
      },
      then(res: (v: { data: unknown[]; error: null }) => unknown) {
        return Promise.resolve({ data: (rows as Record<string, unknown>[]).filter((r) => q.filters.every((f) => f(r))), error: null }).then(res)
      },
    }
    return q
  }
  return { db: { from } as never, updates }
}

describe('the correction acts, and only on what it may', () => {
  const NOW = new Date('2026-12-05T00:00:00Z')
  const WEEK = '2026-12-07'
  const pieces = [
    { id: 'carousel', kind: 'creative' },
    { id: 'studio', kind: 'creative' },
    { id: 'old', kind: 'creative' },
    { id: 'planned', kind: 'tonight' },
  ]
  const records = [
    { id: 'r1', brief_id: briefIdOf('melbourne', WEEK), piece_id: 'carousel', state: 'handed_off', check_reasons: [] },
    { id: 'r2', brief_id: '5b1f0c2a-9d8e-4f7a-b6c5-d4e3f2a1b0c9', piece_id: 'studio', state: 'handed_off', check_reasons: [] },
    { id: 'r3', brief_id: storyBriefIdOf('melbourne', '2026-12-04'), piece_id: 'old', state: 'handed_off', check_reasons: [] },
  ]
  const refused = [
    { id: 'carousel', reasons: [PROD.language, PROD.destination] },
    { id: 'studio', reasons: [PROD.language] },
    { id: 'old', reasons: [PROD.expired] },
    { id: 'planned', reasons: [PROD.language] },
  ]

  it('makes the carousel again, expires the passed story, leaves the studio piece and a planner piece', async () => {
    const { db, updates } = fakeDb(pieces, records)
    const rejected: string[] = []
    const out = await correctRefusedPieces(db, { refused, now: NOW, by: 'founder', apply: true, reject: async (id) => (rejected.push(id), { state: 'done' }) })
    expect(rejected.sort()).toEqual(['carousel', 'old'])
    expect(out).toMatchObject({ redrawn: 1, expired: 1, waiting: 1 })
    expect(updates.find((u) => u.id === 'r1')?.values).toMatchObject({ state: 'held' })
    expect(String((updates.find((u) => u.id === 'r1')?.values.check_reasons as string[])[0])).toMatch(new RegExp(`^\\${CORRECTION_MARK} redraw`))
    expect(updates.find((u) => u.id === 'r3')?.values).toMatchObject({ state: 'expired' })
    expect(updates.find((u) => u.id === 'r2')).toBeUndefined()
  })

  it('a dry run writes nothing', async () => {
    const { db, updates } = fakeDb(pieces, records)
    const rejected: string[] = []
    const out = await correctRefusedPieces(db, { refused, now: NOW, by: 'founder', apply: false, reject: async (id) => (rejected.push(id), { state: 'done' }) })
    expect(rejected).toEqual([])
    expect(updates).toEqual([])
    expect(out.lines.filter((l) => l.endsWith('(dry)'))).toHaveLength(2)
  })

  it('a brief already corrected twice is isolated', async () => {
    const twice = [
      ...records,
      { id: 'r0', brief_id: briefIdOf('melbourne', WEEK), piece_id: 'gone-1', state: 'held', check_reasons: [`${CORRECTION_MARK} redraw TITLE_FORMAT_INVALID`] },
      { id: 'r00', brief_id: briefIdOf('melbourne', WEEK), piece_id: 'gone-2', state: 'held', check_reasons: [`${CORRECTION_MARK} redraw DESTINATION_INVALID`] },
    ]
    const { db } = fakeDb(pieces, twice)
    const rejected: string[] = []
    const out = await correctRefusedPieces(db, { refused: [refused[0]], now: NOW, by: 'founder', apply: true, reject: async (id) => (rejected.push(id), { state: 'done' }) })
    expect(rejected).toEqual([])
    expect(out.lines[0]).toContain('isolated')
  })
})
