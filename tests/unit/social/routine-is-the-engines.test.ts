import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IntakeInput } from '@/lib/creative/intake'
import { approvalsNeeded, heldByTheEngine, heldByTheEngineWords, needsAPerson } from '@/lib/ops/plan-check'
import type { CampaignCity, CampaignNight } from '@/lib/social/campaign'
import { MAKER_SET_ASIDE, makeDailyStories, type CarouselDeps } from '@/lib/social/carousel-make'
import { storyPostAt } from '@/lib/social/city-story'

/*
 * ROUTINE IS THE ENGINE'S (the PM's 06:40 of 6 December 2026; car 24): hello@ emailed Lawal at 05:41 to approve two social
 * pieces, refused only because "the code in force would draw it again". A piece the code would draw again is the engine's
 * to redraw and publish, or to hold with its reason and next try, never Lawal's queue; the 05:40 email and the hourly
 * reminder ask a person only for what only a person can settle. Red on the parent, where the email listed every refused
 * piece and the maker kept a handed off record for good ("made already (...); never made twice").
 */
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
const PERSON = ['Slide 1 is the approved file 1-feed.jpg, not yet looked at and passed as printing no photo credit.', "Slide 2 prints the photo credit 'Photo: tram, CC BY 4.0' under its photograph."]
const ENGINE = [
  'The code in force would draw it again: [language] "Vince Jones- JL Room" is not correct English; write it again.',
  '[intake] [timing] EXPIRED: its latest time has passed.',
  'A night in it has ended: Kyivska Sunday.',
  'The piece has no version to approve.',
]

describe('what only a person can settle', () => {
  it("is a finished file's look for a printed credit, or a printed credit; never the engine's own reasons", () => {
    for (const r of PERSON) expect(needsAPerson(r), r).toBe(true)
    for (const r of ENGINE) expect(needsAPerson(r), r).toBe(false)
  })

  it("asks a person only for what only a person can settle, and writes the rest on the row as the engine's", () => {
    const plan = [
      { label: 'creative, melbourne', eligible: false, reasons: [ENGINE[0], PERSON[0]] },
      { label: 'creative, melbourne story', eligible: false, reasons: [ENGINE[0], ENGINE[1]] },
      { label: 'week ahead, melbourne', eligible: true, reasons: [] },
    ]
    expect(approvalsNeeded(plan)).toEqual(['creative, melbourne (Slide 1 is the approved file 1-feed)'])
    expect(heldByTheEngine(plan)).toEqual(['creative, melbourne story (The code in force would draw it again)'])
    expect(heldByTheEngineWords(heldByTheEngine(plan))).toBe("; 1 held by the engine, each with its reason, read again at the standing policy's next run: creative, melbourne story (The code in force would draw it again)")
    expect(heldByTheEngineWords([])).toBe('')
  })

  it('the 05:40 email and the hourly reminder ask a person only for those', () => {
    const route = read('src/app/api/cron/social-publish/route.ts')
    expect(route).toContain('const needs = approvalsNeeded(dry)')
    expect(route).toContain("const due = await readRemindersDue(db, await piecesNeedingAPerson(db, (week?.pieces ?? []).filter((p) => p.state === 'drafted').map((p) => p.id)), now)")
    expect(read('src/lib/social/store.ts')).toMatch(/policyRefusals\(rev, await drawnAtOf\(db, id, rev\)\)\.some\(needsAPerson\)/)
  })
})

const STORAGE = 'https://gndnldyfudbytbboxesk.supabase.co'
const BAND = storyPostAt('2026-11-26')
const H = 3_600_000
let k = 0
const night = (hoursAfterBand: number): CampaignNight => {
  k += 1
  const start = new Date(BAND.getTime() + hoursAfterBand * H)
  return {
    eventId: `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`,
    slug: `routine-night-${k}`,
    title: `Routine Night ${k}`,
    startDate: start.toISOString(),
    endDate: new Date(start.getTime() + 2 * H).toISOString(),
    timezone: 'Australia/Melbourne',
    citySlug: 'melbourne',
    cityName: 'Melbourne',
    venueName: `Hall ${k}`,
    placeName: `Hall ${k}`,
    venueId: null,
    host: null,
    organiser: null,
    categorySlug: 'music',
    categoryName: 'Music',
    summary: null,
    approvedPhotoUrl: null,
    photoCredit: null,
    cta: { state: 'paid_external', action: 'Get tickets', scan: 'Scan for tickets', ticketingByEventLinqs: false, freeEntry: false, registrationRequired: false, where: `seller${k}.example.com`, chip: null },
    priceLine: 'From $30',
  } as CampaignNight
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL_PREVIEW', '')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', STORAGE)
})
afterEach(() => vi.unstubAllEnvs())

describe("the maker's own piece", () => {
  const city: CampaignCity = { slug: 'melbourne', name: 'Melbourne' }
  const thursday = new Date('2026-11-25T19:40:00Z')
  const live = { id: 'r1', state: 'handed_off', piece_id: 'p1' }
  const fakeDb = (had: { id?: string; state: string; piece_id: string | null }[], updates: { id: string; row: Record<string, unknown> }[]) =>
    ({
      from: (table: string) => {
        const q = {
          select: () => q,
          eq: () => Promise.resolve({ data: table === 'creative_intake' ? had : [], error: null }),
          in: () => Promise.resolve({ data: table === 'social_assets' ? [{ id: 'city-1' }] : [], error: null }),
          update: (row: Record<string, unknown>) => ({
            eq: (_column: string, id: string) => {
              updates.push({ id, row })
              return Promise.resolve({ error: null })
            },
          }),
        }
        return q
      },
    }) as never
  const depsWith = (over: Partial<CarouselDeps>, handed: IntakeInput[], asides: [string, string][]): CarouselDeps => ({
    readCities: async () => [city],
    readNights: async () => [night(3), night(4)],
    pictures: async () => new Map([[0, { url: 'https://www.eventlinqs.com.au/social/cities/melbourne-city-circle-tram.jpg', assetId: 'city-1', kind: 'photo' as const }]]),
    render: async () => new Uint8Array([0xff, 0xd8]),
    store: async (path) => `${STORAGE}/storage/v1/object/public/event-images/${path}`,
    intake: async (input) => {
      handed.push(input)
      return { state: 'handed_off', pieceId: 'p2', faults: [] }
    },
    redrawOf: async () => ({ reason: '[language] "Vince Jones- JL Room" is not correct English; write it again.', asideAlready: false }),
    setAside: async (pieceId, reason) => {
      asides.push([pieceId, reason])
      return null
    },
    ...over,
  })

  it('draws again its own piece the code in force would draw again, the old one set aside first and its record held', async () => {
    const handed: IntakeInput[] = []
    const asides: [string, string][] = []
    const updates: { id: string; row: Record<string, unknown> }[] = []
    const out = await makeDailyStories(fakeDb([live], updates), { now: thursday, deps: depsWith({}, handed, asides) })
    const reason = `${MAKER_SET_ASIDE} [language] "Vince Jones- JL Room" is not correct English; write it again.`
    expect(asides).toEqual([['p1', reason]])
    expect(updates).toEqual([{ id: 'r1', row: expect.objectContaining({ state: 'held', check_reasons: [reason] }) }])
    expect(handed).toHaveLength(1)
    expect(out).toEqual([expect.objectContaining({ state: 'made' })])
  })

  it('finishes a set aside an earlier run left with its record not held, setting nothing aside twice', async () => {
    const handed: IntakeInput[] = []
    const asides: [string, string][] = []
    const updates: { id: string; row: Record<string, unknown> }[] = []
    const deps = depsWith({ redrawOf: async () => ({ reason: 'X.', asideAlready: true }) }, handed, asides)
    const out = await makeDailyStories(fakeDb([live], updates), { now: thursday, deps })
    expect(asides).toEqual([])
    expect(updates).toEqual([{ id: 'r1', row: expect.objectContaining({ state: 'held' }) }])
    expect(out).toEqual([expect.objectContaining({ state: 'made' })])
  })

  it('never draws twice: a piece it cannot set aside is kept as it is, said', async () => {
    const handed: IntakeInput[] = []
    const asides: [string, string][] = []
    const updates: { id: string; row: Record<string, unknown> }[] = []
    const deps = depsWith({ setAside: async () => 'the database refused it' }, handed, asides)
    const out = await makeDailyStories(fakeDb([live], updates), { now: thursday, deps })
    expect(out).toEqual([expect.objectContaining({ state: 'kept', line: expect.stringContaining('could not be set aside (the database refused it)') })])
    expect(updates).toEqual([])
    expect(handed).toEqual([])
  })

  it('keeps a record made already whose piece is as the code in force draws it, or not yet handed off', async () => {
    for (const had of [[live], [{ id: 'r2', state: 'passed', piece_id: null }]]) {
      const handed: IntakeInput[] = []
      const asides: [string, string][] = []
      const updates: { id: string; row: Record<string, unknown> }[] = []
      const deps = depsWith({ redrawOf: async () => null }, handed, asides)
      const out = await makeDailyStories(fakeDb(had, updates), { now: thursday, deps })
      expect(out).toEqual([expect.objectContaining({ state: 'kept', line: expect.stringContaining('never made twice') })])
      expect([asides, updates, handed]).toEqual([[], [], []])
    }
  })
})
