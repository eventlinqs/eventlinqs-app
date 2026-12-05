import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { runCollection, type CandidateRow, type CollectionStore, type Fetcher } from '@/lib/listings/collect-run'
import { collectionStore } from '@/lib/listings/collect-store'
import type { RegisteredSource } from '@/lib/listings/collect'
import { huntVenue, ownProgrammeFor } from '@/lib/listings/headline-hunt'

/*
 * NO FOUND NIGHT WAITS WITHOUT ITS REASON (Lawal's 19:35 of 5 December 2026, condition 4, and 19:42 (2): every waiting
 * found event is published, refused with reason, expired, duplicate, or held with reason, its next check and owner;
 * never "held for a person"). Lessons register row 88.
 *
 * THE INCIDENT, read on production at 20:36 that day (EVIDENCE/EL-5DEC/acquisition/silent-hold-2036.txt): 102 waiting
 * nights carried no reason at all; 59 of them new, high confidence nights from a venue's own programme, among them 50
 * Comedy Republic nights whose page names the room, "Theatre at Comedy Republic", and 8 "Bar at Comedy Republic". The
 * venue matcher (headline-hunt.ts huntVenue) knew only "Comedy Republic", the rule's venue came back null, and the run
 * landed the night for a person with no reason (collect-run.ts, decidedBy 'person'); the existing tests asserted only
 * decidedBy, so a hold with no reason passed them.
 */

const NOW = new Date('2026-12-05T09:25:00Z')
const PAGE = 'https://www.comedyrepublic.com.au/shows/the-late-set/'
const OPEN = { 'https://www.comedyrepublic.com.au/robots.txt': { status: 200, body: 'User-agent: *\nAllow: /' } }

const night = (o: { venue?: string; start?: string; title?: string } = {}) =>
  `<script type="application/ld+json">${JSON.stringify({
    '@type': 'ComedyEvent',
    name: o.title ?? 'The Late Set',
    startDate: o.start ?? '2026-12-12T20:00:00+11:00',
    location: { name: o.venue ?? 'Comedy Republic', address: '231 Bourke Street, Melbourne VIC 3000' },
    offers: { url: PAGE, availability: 'InStock' },
  })}</script>`

const sites = (pages: Record<string, { status: number; body?: string }>): Fetcher => async (url) => {
  const p = pages[url]
  if (!p) throw new Error('unreachable')
  return { status: p.status, text: async () => p.body ?? '' }
}

function memory(src: RegisteredSource, known: Awaited<ReturnType<CollectionStore['known']>> = []) {
  const landed: CandidateRow[] = []
  const huntPublished: string[] = []
  const store: CollectionStore = {
    sources: async () => [src],
    known: async () => known,
    heldLinks: async () => new Set(),
    land: async (row) => (landed.push(row), true),
    record: async () => {},
    addLinks: async () => {},
    logRun: async () => {},
    publishPartnerNight: async () => {},
    publishHuntNight: async (row, rule, venueName) => {
      huntPublished.push(`${row.title} @ ${venueName} (${rule.host})`)
    },
    expirePassed: async () => 0,
  }
  return { store, landed, huntPublished }
}

const comedyRepublic = (): RegisteredSource => ({
  id: 'cr',
  name: 'Comedy Republic',
  pageUrl: PAGE,
  collection: 'read',
  changes: 'weekly',
  lastCheckedAt: null,
  lastSuccessAt: null,
  permits: { facts: true, descriptions: false, images: false, links: true },
  verified: true,
  partner: false,
  partnerVenue: null,
  citySlug: 'melbourne',
  hunt: null,
  ownProgramme: ownProgrammeFor(PAGE),
})

const read = async (body: string, known: Awaited<ReturnType<CollectionStore['known']>> = []) => {
  const m = memory(comedyRepublic(), known)
  await runCollection(m.store, sites({ ...OPEN, [PAGE]: { status: 200, body } }), NOW, Infinity, { pauseMs: 0 })
  return m
}

describe("a room named at the venue is the venue (the night's own words)", () => {
  it('"Theatre at Comedy Republic" and "Bar at Comedy Republic" are Comedy Republic; another hall is not', () => {
    const cr = ownProgrammeFor(PAGE)
    if (!cr) throw new Error('no own programme rule for Comedy Republic')
    expect(huntVenue(cr, 'Theatre at Comedy Republic')).toBe('Comedy Republic')
    expect(huntVenue(cr, 'Bar at Comedy Republic')).toBe('Comedy Republic')
    expect(huntVenue(cr, 'The Bar at Comedy Republic Melbourne')).toBe('Comedy Republic')
    expect(huntVenue(cr, 'Comedy Republic')).toBe('Comedy Republic')
    expect(huntVenue(cr, 'Theatre at The Athenaeum')).toBeNull()
    expect(huntVenue(cr, 'Some Other Hall')).toBeNull()
    // "at" must stand as a word: a venue that merely ends in the letters is not the venue.
    expect(huntVenue(cr, 'Splat Comedy Republic')).toBeNull()
  })

  it('a clean night in "Theatre at Comedy Republic" is published by the rule at Comedy Republic', async () => {
    const m = await read(night({ venue: 'Theatre at Comedy Republic' }))
    expect(m.landed[0]).toMatchObject({ kind: 'new', confidence: 'high', decidedBy: 'partner_rule' })
    expect(m.huntPublished).toEqual(['The Late Set @ Comedy Republic (comedyrepublic.com.au)'])
  })
})

describe('every hold the rule keeps is landed with its reason, never silent', () => {
  it('a night its page states at another venue: venue_not_known, at low confidence', async () => {
    const m = await read(night({ venue: 'Some Other Hall' }))
    expect(m.landed[0]).toMatchObject({ decidedBy: 'person', confidence: 'low' })
    expect(m.landed[0].reasons).toContain('venue_not_known')
    expect(m.huntPublished).toEqual([])
  })

  it('a start before 9 am in Melbourne: implausible_time, at low confidence', async () => {
    const m = await read(night({ start: '2026-12-12T07:00:00+11:00' }))
    expect(m.landed[0]).toMatchObject({ decidedBy: 'person', confidence: 'low' })
    expect(m.landed[0].reasons.length).toBeGreaterThan(0)
    expect(m.landed[0].reasons.some((r) => r === 'implausible_time' || r === 'midnight_start')).toBe(true)
  })

  it('a likely duplicate of a listed night: similar_listing, at low confidence', async () => {
    // Listed already that Melbourne day under the same title, at another hall of the city, at 10 am, ten hours before: not
    // the same night by the judge (outside booking-links.ts SAME_START_WITHIN_MS, two hours), but the rule's likely
    // duplicate (headline-hunt.ts likelyDuplicate: same title, same Melbourne day, same city).
    const listed = [{ eventId: 'e1', venueId: null, venueName: 'The Athenaeum', venueAddress: '188 Collins Street, Melbourne VIC 3000', title: 'The Late Set', startsAt: '2026-12-11T23:00:00.000Z', citySlug: 'melbourne', seriesId: null }]
    const m = await read(night(), listed)
    expect(m.landed[0]).toMatchObject({ decidedBy: 'person', confidence: 'low' })
    expect(m.landed[0].reasons).toContain('similar_listing')
    expect(m.huntPublished).toEqual([])
  })

  it('THE CLASS: whatever a rule source lands for a person carries at least one reason', async () => {
    for (const body of [night({ venue: 'Some Other Hall' }), night({ start: '2026-12-12T07:00:00+11:00' }), night({ venue: 'Theatre at The Athenaeum' })]) {
      const m = await read(body)
      for (const row of m.landed.filter((r) => r.decidedBy === 'person')) expect(row.reasons.length, `${row.venueName} ${row.startsAt}`).toBeGreaterThan(0)
    }
  })
})

describe('a night already waiting with no reason is given the reason this read holds it for', () => {
  type Call = { op: string; values?: Record<string, unknown>; filters: [string, unknown][] }
  const row = (o: Partial<CandidateRow> = {}): CandidateRow => ({
    sourceId: 'cr', foundAt: '2026-12-05T10:25:00Z', kind: 'new', eventId: null, change: null, title: 'The Late Set',
    startsAt: '2026-12-12T09:00:00.000Z', endsAt: null, venueName: 'Woodbin Theatre', venueAddress: null, pageUrl: PAGE,
    imageUrl: null, description: null, links: [], confidence: 'low', reasons: ['venue_not_known'], decidedBy: 'person', presentedBy: null, ...o,
  })
  function db(existing: boolean) {
    const calls: Call[] = []
    const update = (values: Record<string, unknown>) => {
      const call: Call = { op: 'update', values, filters: [] }
      calls.push(call)
      const chain = { eq: (k: string, v: unknown) => (call.filters.push([k, v]), chain), then: (ok: (r: unknown) => unknown) => Promise.resolve(ok({ error: null })) }
      return chain
    }
    const client = {
      from: () => ({
        update,
        upsert: (values: Record<string, unknown>) => (calls.push({ op: 'upsert', values, filters: [] }), { select: async () => ({ data: existing ? [] : [{ id: 'c1' }], error: null }) }),
      }),
    }
    return { client: client as unknown as SupabaseClient, calls }
  }
  const holds = (calls: Call[]) => calls.filter((c) => c.op === 'update' && c.values && 'reasons' in c.values)

  it('a waiting row with no reason, read again held for venue_not_known, carries it, at low confidence', async () => {
    const { client, calls } = db(true)
    expect(await collectionStore(client).land(row())).toBe(false)
    const [h] = holds(calls)
    expect(h.values).toEqual({ reasons: ['venue_not_known'], confidence: 'low' })
    expect(h.filters).toEqual(expect.arrayContaining([['status', 'waiting'], ['decided_by', 'person'], ['kind', 'new'], ['reasons', '{}']]))
  })

  it('never touches a new row, a row the rule publishes, or a read with no reason', async () => {
    for (const [existing, r] of [[false, row()], [true, row({ decidedBy: 'partner_rule', confidence: 'high', reasons: [] })], [true, row({ confidence: 'high', reasons: [] })]] as const) {
      const { client, calls } = db(existing)
      await collectionStore(client).land(r)
      expect(holds(calls)).toEqual([])
    }
  })
})
