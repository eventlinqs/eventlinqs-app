import { describe, expect, it } from 'vitest'
import { linksByRule, ruleRefusalOf, runCollection, type CandidateRow, type CollectionStore, type Fetcher } from '@/lib/listings/collect-run'
import type { KnownEvent, RegisteredSource } from '@/lib/listings/collect'
import { huntVenue, ownProgrammeFor } from '@/lib/listings/headline-hunt'
import { underHeldVenueRule } from '@/lib/listings/capture-rule'

/*
 * FOUND EVENTS, RULE (b) (Lawal, 5 December 2026, 08:05: 'EL found events: b, both built and proved on TEST before they
 * publish anything'; master order section 3 item 3: 'high confidence events from a registered source with a documented
 * legal basis publish automatically; evidence, not a score, carries the confidence').
 *
 * Read on production that morning (EVIDENCE/EL-5DEC/found-events/waiting-high.txt): 144 upcoming nights waited for a person
 * at high confidence with no reason recorded. Three causes, each reproduced here red first:
 *   1. a room the venue's own page names inside it ('Theatre at Comedy Republic') was not read as that venue;
 *   2. a programme's night at another venue EventLinqs holds in its city had no rule to judge it;
 *   3. a link a rule source gives for a night already listed waited for a person, however verified the source.
 * And every night a rule source leaves for a person now says why.
 */

const NOW = new Date('2026-11-13T00:25:00Z')
const PAGE = 'https://www.comedyrepublic.com.au/shows/bp-proof-hour/'
const OPEN = { 'https://www.comedyrepublic.com.au/robots.txt': { status: 200, body: 'User-agent: *\nAllow: /' } }

const night = (o: { venue?: string; start?: string; address?: string } = {}) =>
  `<script type="application/ld+json">${JSON.stringify({
    '@type': 'ComedyEvent',
    name: 'Bp Proof Hour',
    startDate: o.start ?? '2026-11-21T20:00:00+11:00',
    location: { name: o.venue ?? 'Comedy Republic', address: o.address ?? '231 Bourke Street, Melbourne VIC 3000' },
    offers: { url: PAGE, availability: 'InStock' },
  })}</script>`

function sites(pages: Record<string, { status: number; body?: string }>): Fetcher {
  return async (url) => {
    const p = pages[url]
    if (!p) throw new Error('unreachable')
    return { status: p.status, text: async () => p.body ?? '' }
  }
}

function memory(src: RegisteredSource, o: { known?: KnownEvent[]; venues?: readonly string[]; landNew?: boolean; waiting?: boolean } = {}) {
  const landed: CandidateRow[] = []
  const huntPublished: string[] = []
  const added: { eventId: string; urls: string[] }[] = []
  const accepted: CandidateRow[] = []
  const rejudged: CandidateRow[] = []
  const store: CollectionStore = {
    rejudgeWaiting: async (row) => {
      rejudged.push(row)
    },
    sources: async () => [src],
    known: async () => o.known ?? [],
    heldLinks: async () => new Set(),
    land: async (row) => {
      landed.push(row)
      return o.landNew ?? true
    },
    record: async () => {},
    addLinks: async (eventId, links) => {
      added.push({ eventId, urls: links.map((l) => l.url) })
    },
    logRun: async () => {},
    publishPartnerNight: async () => {
      throw new Error('a rule source never publishes through the partner publisher')
    },
    publishHuntNight: async (row, rule, venueName) => {
      huntPublished.push(`${row.title} @ ${venueName} (${rule.host})`)
    },
    acceptWaitingLinks: async (row) => {
      accepted.push(row)
      return o.waiting ?? false
    },
    expirePassed: async () => 0,
    ...(o.venues ? { knownVenueNames: async () => o.venues ?? [] } : {}),
  }
  return { store, landed, huntPublished, added, accepted, rejudged }
}

const comedyRepublic = (over: Partial<RegisteredSource> = {}): RegisteredSource => ({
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
  categorySlug: 'comedy',
  hunt: null,
  ownProgramme: ownProgrammeFor(PAGE),
  ...over,
})

const run = (m: ReturnType<typeof memory>, body: string) => runCollection(m.store, sites({ ...OPEN, [PAGE]: { status: 200, body } }), NOW, Infinity, { pauseMs: 0 })

describe('cause 1: a room the venue names inside it is that venue', () => {
  it("'Theatre at Comedy Republic' and 'Bar at Comedy Republic' are Comedy Republic; another place is not", () => {
    const cr = ownProgrammeFor(PAGE)
    if (!cr) throw new Error('no own programme rule for Comedy Republic')
    expect(huntVenue(cr, 'Theatre at Comedy Republic')).toBe('Comedy Republic')
    expect(huntVenue(cr, 'Bar at Comedy Republic')).toBe('Comedy Republic')
    // A room at another venue is that venue's; a name that begins with the venue's ('Comedy Republic Main Room') stays
    // the venue's, by the rule that was there before.
    expect(huntVenue(cr, 'Theatre at The Butterfly Club')).toBeNull()
    expect(huntVenue(cr, 'Comedy Republic Main Room')).toBe('Comedy Republic')
    expect(huntVenue(cr, 'Republic Hall')).toBeNull()
  })

  it('publishes its night by rule, through the hunt publisher, at the venue', async () => {
    const m = memory(comedyRepublic())
    const r = await run(m, night({ venue: 'Theatre at Comedy Republic' }))
    expect(m.landed[0]).toMatchObject({ kind: 'new', confidence: 'high', decidedBy: 'partner_rule', reasons: [] })
    expect(m.huntPublished).toEqual(['Bp Proof Hour @ Comedy Republic (comedyrepublic.com.au)'])
    expect(r).toMatchObject({ acceptedByRule: 1, queued: 0 })
  })
})

describe("cause 2: a programme's night at another venue held in its city", () => {
  it('a verified programme or hunt source in a guide city falls under the held venue rule; a partner or another city does not', () => {
    expect(underHeldVenueRule(comedyRepublic())).toBe(true)
    expect(underHeldVenueRule(comedyRepublic({ partner: true }))).toBe(false)
    expect(underHeldVenueRule(comedyRepublic({ verified: false }))).toBe(false)
    expect(underHeldVenueRule(comedyRepublic({ citySlug: 'sydney' }))).toBe(false)
    expect(underHeldVenueRule(comedyRepublic({ ownProgramme: null }))).toBe(false)
  })

  it('publishes at the held venue, by the capture checks', async () => {
    const m = memory(comedyRepublic(), { venues: ['Woodbin Theatre'] })
    const r = await run(m, night({ venue: 'Woodbin Theatre', address: '1 Example Street, Melbourne VIC 3000' }))
    expect(m.landed[0]).toMatchObject({ kind: 'new', confidence: 'high', decidedBy: 'partner_rule' })
    expect(m.huntPublished).toEqual(['Bp Proof Hour @ Woodbin Theatre (comedyrepublic.com.au)'])
    expect(r).toMatchObject({ acceptedByRule: 1, queued: 0 })
  })

  it('a venue EventLinqs does not hold waits for a person and says so (venue_not_known), never silently', async () => {
    const m = memory(comedyRepublic(), { venues: ['Woodbin Theatre'] })
    await run(m, night({ venue: 'Some Other Hall' }))
    expect(m.landed[0]).toMatchObject({ decidedBy: 'person', confidence: 'low' })
    expect(m.landed[0].reasons).toContain('venue_not_known')
    expect(m.huntPublished).toEqual([])
  })

  it('a store with no held venue list still says why (venue_not_known)', async () => {
    const m = memory(comedyRepublic())
    await run(m, night({ venue: 'Some Other Hall' }))
    expect(m.landed[0]).toMatchObject({ decidedBy: 'person', confidence: 'low', reasons: ['venue_not_known'] })
  })
})

describe('every wait says why', () => {
  it("a night already waiting takes today's reasons; a new one, or one the rule decides, is never judged again", async () => {
    const waiting = memory(comedyRepublic(), { landNew: false })
    await run(waiting, night({ venue: 'Some Other Hall' }))
    expect(waiting.rejudged).toHaveLength(1)
    expect(waiting.rejudged[0]).toMatchObject({ decidedBy: 'person', reasons: ['venue_not_known'] })
    const fresh = memory(comedyRepublic())
    await run(fresh, night({ venue: 'Some Other Hall' }))
    expect(fresh.rejudged).toEqual([])
    const ruled = memory(comedyRepublic(), { landNew: false })
    await run(ruled, night())
    expect(ruled.rejudged).toEqual([])
  })

  it('a start before 9 am at its own venue waits with a reason recorded', async () => {
    const m = memory(comedyRepublic())
    await run(m, night({ start: '2026-11-21T07:00:00+11:00' }))
    expect(m.landed[0]).toMatchObject({ decidedBy: 'person' })
    expect(m.landed[0].reasons.length).toBeGreaterThan(0)
  })

  it('ruleRefusalOf names the hold: venue, time, then duplicate; null when the rule would publish', () => {
    const cr = ownProgrammeFor(PAGE)
    if (!cr) throw new Error('no own programme rule for Comedy Republic')
    const found = { title: 'Bp Proof Hour', startsAt: '2026-11-21T09:00:00.000Z', endsAt: null, venueName: 'Comedy Republic', venueAddress: null, pageUrl: PAGE, imageUrl: null, description: null, links: [] }
    expect(ruleRefusalOf({ ...found, venueName: 'Some Other Hall' }, cr, [])).toBe('venue_not_known')
    expect(ruleRefusalOf(found, null, [])).toBe('venue_not_known')
    expect(ruleRefusalOf({ ...found, startsAt: '2026-11-20T20:00:00.000Z' }, cr, [])).toBe('implausible_time')
    const twin: KnownEvent = { eventId: 'ev-9', venueId: null, venueName: 'Elsewhere', venueAddress: null, title: 'Bp Proof Hour', startsAt: '2026-11-21T10:00:00.000Z', citySlug: 'melbourne' }
    expect(ruleRefusalOf(found, cr, [twin])).toBe('similar_listing')
    expect(ruleRefusalOf(found, cr, [])).toBeNull()
  })
})

describe('cause 3: a link a verified rule source gives for a listed night', () => {
  const listed: KnownEvent[] = [
    { eventId: 'ev-1', venueId: null, venueName: 'Comedy Republic', venueAddress: '231 Bourke Street, Melbourne VIC 3000', title: 'Bp Proof Hour', startsAt: '2026-11-21T09:00:00.000Z', citySlug: 'melbourne' },
  ]

  it('is added by rule: the link written first, the row accepted', async () => {
    const m = memory(comedyRepublic(), { known: listed })
    const r = await run(m, night())
    expect(m.added).toEqual([{ eventId: 'ev-1', urls: [PAGE] }])
    expect(m.landed[0]).toMatchObject({ kind: 'adds_links', eventId: 'ev-1', decidedBy: 'partner_rule', confidence: 'high' })
    expect(m.huntPublished).toEqual([])
    expect(r).toMatchObject({ acceptedByRule: 1, queued: 0 })
  })

  it('a row of the same links that waited from before is decided by the rule now', async () => {
    const m = memory(comedyRepublic(), { known: listed, landNew: false, waiting: true })
    const r = await run(m, night())
    expect(m.accepted).toHaveLength(1)
    expect(m.accepted[0]).toMatchObject({ kind: 'adds_links', decidedBy: 'partner_rule' })
    expect(r).toMatchObject({ acceptedByRule: 1 })
  })

  it('a dead link is never added: it waits for a person (link_unreached)', async () => {
    const m = memory(comedyRepublic(), { known: listed })
    const dead: Fetcher = async (url) => {
      if (url === PAGE) return { status: 200, text: async () => night() }
      if (url.endsWith('/robots.txt')) return { status: 200, text: async () => 'User-agent: *\nAllow: /' }
      throw new Error('unreachable')
    }
    let asked = 0
    const once: Fetcher = async (url, init) => {
      if (url === PAGE && asked++ > 0) return { status: 404, text: async () => '' }
      return dead(url, init)
    }
    await runCollection(m.store, once, NOW, Infinity, { pauseMs: 0 })
    expect(m.added).toEqual([])
    expect(m.landed[0]).toMatchObject({ kind: 'adds_links', decidedBy: 'person' })
    expect(m.landed[0].reasons).toContain('link_unreached')
  })

  it('only a verified rule source at high confidence; a stranger, an unverified source or a partner (its own rule) is not this one', () => {
    const plan = { kind: 'adds_links' as const, eventId: 'ev-1', event: { title: 'x', startsAt: '2026-11-21T09:00:00.000Z', endsAt: null, venueName: 'Comedy Republic', venueAddress: null, pageUrl: PAGE, imageUrl: null, description: null, links: [] } }
    expect(linksByRule(comedyRepublic(), plan, 'high')).toBe(true)
    expect(linksByRule(comedyRepublic(), plan, 'low')).toBe(false)
    expect(linksByRule(comedyRepublic({ verified: false }), plan, 'high')).toBe(false)
    expect(linksByRule(comedyRepublic({ partner: true }), plan, 'high')).toBe(false)
    expect(linksByRule(comedyRepublic({ ownProgramme: null, citySlug: 'sydney' }), plan, 'high')).toBe(false)
    expect(linksByRule(comedyRepublic(), { kind: 'new', event: plan.event }, 'high')).toBe(false)
  })
})
