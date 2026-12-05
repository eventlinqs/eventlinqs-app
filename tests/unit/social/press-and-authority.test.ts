import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { failureOf } from '@/lib/social/correction'
import { pressRefusalLine, pressRefusalWord, pressRefusalWords } from '@/lib/social/press-words'
import { CHECK_ITEMS, studioPassedFiles } from '@/lib/social/studio-check'
import { heldForADecision, heldForADecisionWords } from '@/lib/ops/plan-check'
import { PIECE_RULES_SINCE } from '@/lib/social/piece-quality'
import { policyRefusals, unpostableReason } from '@/lib/social/store'
import type { Slide } from '@/lib/social/campaign'

/*
 * LAWAL'S COMMAND OF 5 DECEMBER 2026, 10:14 (FOUNDER-COMMAND-EVENTLINQS-PUBLISH-AND-AUTHORITY-5DEC-1014.md, Parts A, B and
 * F). Production that morning, read from its own rows:
 *   - his Check and approve press on the weekend carousel (9a7ea5ed) answered only in a line at the top of the page, in the
 *     checks' own words: '[intake] [facts] Vince Jones- JL Room: not read as a public night still to come (...)'
 *     (EVIDENCE/EL-5DEC/admin-social-check-and-approve-failed-5dec-1014.png); the correction map read that line as
 *     UNKNOWN, so nothing acted on it;
 *   - the standing policy refused every studio piece for its files ('Slide 1 is the approved file 1-feed ... not yet looked
 *     at'), though each slide's ten item phone check had passed, so the 05:40 run emailed "3 need a person's approval ...
 *     before 9:00 am" on 4 and 5 December and the carousel waited for his 9am press;
 *   - two weekly pieces of 27 and 28 November (2ee7a839, fb059668), expired on 30 November, stood offered for approval.
 * Red at the completion train's staged tree before this change, green after.
 */
const STORAGE = 'https://gndnldyfudbytbboxesk.supabase.co'
const PIECE = '5d1bb828-b6da-4202-9b9b-dcf73a1c2335'
const fileUrl = (n: number, view = '') => `${STORAGE}/storage/v1/object/public/event-images/creative/${PIECE}/${n}-feed${view}.jpg`
const VINCE = '[intake] [facts] Vince Jones- JL Room: not read as a public night still to come (published, public, not ended, not sold out, in a guide city).'
const EXPIRED = '[intake] [timing] EXPIRED: its expiry, 2026-12-04T05:00:00+00:00, has passed; it is never published.'
const LANGUAGE = 'The code in force would draw it again: [language] "MWIJF- MIA BARHAM’S “AMBER” + ELLY BLA" is not correct English; write it again.'
const FILE = 'Slide 1 is the approved file 1-feed.jpg, not yet looked at and passed as printing no photo credit.'

const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')

/** The studio's checklist as production holds it (studio_pieces.qa_checklist): ten items a slide, each passed and seen. */
const checklist = (slides: number, fail?: { slide: number; item: number }) => ({
  method: 'looked at every slide at 390, full size and 470',
  piece_key: 'mel-weekend-2026-12-05',
  slides: Array.from({ length: slides }, (_, i) => ({
    items: CHECK_ITEMS.map((_, k) => ({ item: k + 1, pass: !(fail && fail.slide === i + 1 && fail.item === k + 1), seen: `slide ${i + 1}, item ${k + 1}: seen` })),
  })),
})
const uploads = (slides: number, restsOn: Record<string, string> = { kind: 'own_design' }, phoneFor = slides) =>
  Array.from({ length: slides }, (_, i) => [
    { slide_no: i + 1, view: 'full', moved_to: fileUrl(i + 1), rests_on: restsOn },
    ...(i < phoneFor ? [{ slide_no: i + 1, view: 'phone', moved_to: fileUrl(i + 1, '-phone'), rests_on: restsOn }] : []),
    { slide_no: i + 1, view: 'desktop', moved_to: null, rests_on: restsOn },
  ]).flat()

describe('the press says what happened, in plain words (Part A, section 27)', () => {
  it("says production's own refusals as sentences a person reads beside the piece", () => {
    expect(pressRefusalWord(VINCE)).toBe('Vince Jones- JL Room is no longer a public night still to come (it has ended, sold out or been taken off sale), so it cannot be promoted.')
    expect(pressRefusalWord(EXPIRED)).toBe('Its time to post has passed.')
    expect(pressRefusalWord(LANGUAGE)).toBe('The words "MWIJF- MIA BARHAM’S “AMBER” + ELLY BLA" need correcting.')
    expect(pressRefusalWord(FILE)).toBe('Slide 1 has not passed a check of its finished file yet.')
    expect(pressRefusalWord('[intake] [rights] slide 3: no approved, current licence.')).toBe('A photograph in it has no current permission.')
    expect(pressRefusalWord('[intake] something new the map does not know')).toBe('something new the map does not know.')
  })
  it('says each reason once, and splits the checked approval line where one reason ends and the next begins', () => {
    expect(pressRefusalWords([EXPIRED, EXPIRED])).toBe('Its time to post has passed.')
    expect(pressRefusalLine(`Not approved yet: ${VINCE} ${EXPIRED}`)).toBe(`${pressRefusalWord(VINCE)} ${pressRefusalWord(EXPIRED)}`)
    expect(pressRefusalWords([])).toBe('A check did not pass.')
  })
})

describe("a night no longer to come is an expired event the engine acts on (Part B, section 12)", () => {
  it("reads the facts gate's refusal as EVENT_EXPIRED, never UNKNOWN", () => {
    expect(failureOf(VINCE)).toEqual({ code: 'EVENT_EXPIRED', action: 'expire' })
    expect(failureOf(EXPIRED)).toEqual({ code: 'EVENT_EXPIRED', action: 'expire' })
  })
  it('sets aside a creative piece whose intake record is expired, even with a night still ahead', () => {
    const now = new Date('2026-12-05T00:30:00Z')
    const ends = [Date.parse('2026-11-30T10:30:00Z'), Date.parse('2026-12-06T13:00:00Z')]
    // A permitted photograph shown whole, so law 37's own refusal (no slide) never stands in for the intake rule.
    const photo = [{ t: 'photo' as const }]
    expect(unpostableReason({ kind: 'creative', slides: photo, ends, intakeExpired: true }, now)).toMatch(/its creative intake record is expired, so it is never published/)
    expect(unpostableReason({ kind: 'creative', slides: photo, ends, intakeExpired: false }, now)).toBeNull()
    expect(unpostableReason({ kind: 'week_ahead', slides: photo, ends, intakeExpired: true }, now)).toBeNull()
    // With no slide at all, the expired intake is still the reason given.
    expect(unpostableReason({ kind: 'creative', slides: [], ends, intakeExpired: true }, now)).toMatch(/creative intake record is expired/)
  })
})

describe('a studio piece is qualified by its evidence, never held because its files are new (Part B, section 7)', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL_PREVIEW', '')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', STORAGE)
  })
  afterEach(() => vi.unstubAllEnvs())

  it('passes every full size file of a piece whose phone check passed, on our own design', () => {
    expect([...studioPassedFiles({ checklist: checklist(8), uploads: uploads(8) })].sort()).toEqual(Array.from({ length: 8 }, (_, i) => fileUrl(i + 1)).sort())
  })
  it('passes nothing when one item on one slide failed, a slide has no phone view, or a slide rests on an organiser artwork', () => {
    expect(studioPassedFiles({ checklist: checklist(8, { slide: 5, item: 8 }), uploads: uploads(8) }).size).toBe(0)
    expect(studioPassedFiles({ checklist: checklist(8), uploads: uploads(8, { kind: 'own_design' }, 7) }).size).toBe(0)
    expect(studioPassedFiles({ checklist: checklist(8), uploads: uploads(8, { kind: 'organiser_artwork', assetId: 'a' }) }).size).toBe(0)
    expect(studioPassedFiles({ checklist: null, uploads: uploads(8) }).size).toBe(0)
    expect(studioPassedFiles({ checklist: checklist(8), uploads: uploads(8).map((u) => (u.view === 'full' && u.slide_no === 2 ? { ...u, moved_to: null } : u)) }).size).toBe(0)
  })
  it("so the standing policy finds no file to refuse on the weekend carousel's own slides", () => {
    const slides = Array.from({ length: 8 }, (_, i) => ({ t: 'file', composition: 'close', url: fileUrl(i + 1), format: 'feed', eventId: null, startDate: null }) as Slide)
    const rev = { slides, caption: 'Your Melbourne weekend, sorted: Sat 5 and Sun 6 Dec.', versions: {} } as Parameters<typeof policyRefusals>[0]
    const drawnAt = new Date(Date.parse(PIECE_RULES_SINCE) + 60_000).toISOString()
    const fileRefusals = (r: string[]) => r.filter((x) => x.includes('not yet looked at'))
    expect(fileRefusals(policyRefusals(rev, drawnAt))).toHaveLength(8)
    expect(fileRefusals(policyRefusals(rev, drawnAt, studioPassedFiles({ checklist: checklist(8), uploads: uploads(8) })))).toEqual([])
  })
  it("reads the studio record through the piece's intake record in the policy", () => {
    const store = read('src/lib/social/store.ts')
    const fn = store.slice(store.indexOf('async function policyFilesOf('), store.indexOf('export async function approveUnderStandingPolicy('))
    expect(fn).toContain(".from('studio_pieces').select('piece_key, format, qa_checklist').eq('intake_id', intakeId)")
    expect(fn).toContain('studioPassedFiles({ checklist: studio.data.qa_checklist')
    expect(fn).toContain('return new Set([...drawn, ...passed])')
  })
})

describe('hello@ hears the exceptions, never a routine request to approve (Part B, section 11)', () => {
  const plan = [
    { label: 'creative, melbourne', eligible: false, reasons: [EXPIRED, FILE] },
    { label: 'creative, sydney', eligible: false, reasons: [LANGUAGE] },
    { label: 'creative, geelong', eligible: false, reasons: [VINCE] },
    { label: 'week ahead, melbourne', eligible: true, reasons: [] },
  ]
  it('names every refused piece the engine does not settle itself; an expired night is set aside, never asked about', () => {
    expect(heldForADecision(plan)).toEqual(['creative, sydney (The code in force would draw it again)'])
    expect(heldForADecision([{ label: 'creative, hobart', eligible: false, reasons: [FILE] }])).toEqual(['creative, hobart (Slide 1 is the approved file 1-feed)'])
    expect(heldForADecision(null)).toEqual([])
    expect(heldForADecisionWords([])).toBe('no piece is held for a decision')
    expect(heldForADecisionWords(heldForADecision(plan))).toBe(
      '1 piece is held by a check the standing policy cannot pass: creative, sydney (The code in force would draw it again). The engine draws its own pieces again where it can; any still held will not post unless someone acts. Everything else publishes under the standing policy without you',
    )
  })
  it('the social run emails only those, once at 05:40, and the hourly reminder is a log line', () => {
    const route = read('src/app/api/cron/social-publish/route.ts')
    expect(route).toContain("if (phase === 'schedule' && held.length > 0) {")
    expect(route).not.toContain('before 9:00 am')
    expect(route).not.toContain('still to approve`')
    expect(route).toContain("if (due.length > 0) console.log(`[cron/social-publish] unapproved with a slot near: ${due.join('; ')}`)")
  })
})

describe('every control on /admin/social answers where the eye is, and refuses a second press (Part F, section 27)', () => {
  const page = read('src/app/admin/(authed)/social/page.tsx')
  const actions = read('src/app/admin/(authed)/social/actions.ts')
  it('every submit is the shared PendingButton, disabled while its action runs', () => {
    expect(page).not.toContain('type="submit"')
    expect((page.match(/<PendingButton press=/g) ?? []).length).toBe(15)
    expect(read('src/components/admin/ui/pending-button.tsx')).toContain('disabled={busy} aria-busy={busy}')
  })
  it('a press returns with its tone and, for a piece, lands on the piece and says the result there', () => {
    expect(actions).toContain("const at = piece && to === '/admin/social' ? `&at=${encodeURIComponent(piece)}#piece-${encodeURIComponent(piece)}` : ''")
    expect(page).toContain('<AdminToast said={toneParam ? (said ?? null) : null} tone={tone} />')
    expect(page).toContain('said={pressed?.piece === p.id ? pressed : undefined}')
    expect(page).toContain("<p role={said.tone === 'ok' ? 'status' : 'alert'} data-piece-said={said.tone}")
  })
  it('Check and approve corrects instead of refusing, and says the outcome on the piece', () => {
    const fn = actions.slice(actions.indexOf('export async function approvePieceAction('), actions.indexOf('export async function approveWeekAction('))
    expect(fn.indexOf('approvePieceChecked(')).toBeLessThan(fn.indexOf('correctPressedPiece('))
    expect(fn).toContain("backTo(to, outcome.words, outcome.state === 'approved' ? 'ok' : 'refused', piece)")
    const store = read('src/lib/social/store.ts')
    const correct = store.slice(store.indexOf('export async function correctPressedPiece('), store.indexOf('export type WeekApproved'))
    expect(correct).toContain('regeneratePiece(db,')
    expect(correct).toContain('correctRefusedPieces(db,')
    expect(correct).toContain('apply: true,')
    // nothing is approved while a reason stands: every approvePiece is behind an empty reasons list
    expect((correct.match(/approvePiece\(db, input\)/g) ?? []).length).toBe(2)
    expect(correct).toContain('if (reasons.length === 0) {')
    expect(correct).toContain('if (again.length > 0) return')
  })
})
