import { describe, expect, it, vi } from 'vitest'
import type { Fetcher } from '@/lib/listings/collect-run'

/*
 * ROW 90, AN UNREAD CITY IS NEVER NO CITY (Lawal's 23:55 of 5 December 2026, city optional; his 21:37, section 18: unknown
 * is not zero). With no city on record, an organiser is checked by the engine on the https page it was found running
 * events on; so a city read that FAILED must never be taken for no city, or a failed read would clear an organiser placed
 * in Perth for the general letter. The engine's re-read store says the failure and stops its turn; the basis pool's store
 * goes on with its night and hands no events page to anyone. The night run passes the events page only to an organiser no
 * road and no own page placed. Stand-in database and the organiser-city roads; real stores, real night run.
 */
const roads = vi.hoisted(() => ({ answer: (): Promise<Map<string, string>> => Promise.resolve(new Map()) }))
vi.mock('@/lib/outreach/organiser-city', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  organiserCitySlugs: () => roads.answer(),
}))
vi.mock('@/lib/growth/platform-organiser', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  readPlatformOrganiserIds: async () => new Set<string>(),
}))

const { engineRecheckStore } = await import('@/lib/outreach/engine-recheck')
const { basisPoolStore, runBasisPool } = await import('@/lib/outreach/basis-pool')

/** A database whose every read of a table answers that table's rows. */
const readsOnly = (rows: Record<string, unknown[]>) =>
  ({
    from: (table: string) => {
      const b: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'neq', 'or', 'not', 'order', 'limit', 'in', 'is']) b[m] = () => b
      b.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve({ data: rows[table] ?? [], error: null }).then(ok, no)
      return b
    },
  }) as never

const SEEN = 'https://beat.com.au/gig-guide/bayside-arts-collective'
const ORGANISERS = [
  { id: 'o-bayside', name: 'Bayside Arts Collective', website_url: 'https://www.baysidearts.org.au', found_on: SEEN, organisation_id: null },
  { id: 'o-plain', name: 'Plain Nights', website_url: 'https://www.plainnights.com.au', found_on: 'http://beat.com.au/gig-guide/plain-nights', organisation_id: null },
]
const CONTACTS = [
  { id: 'c-bayside', organiser_id: 'o-bayside', address: 'hello@baysidearts.org.au', published_on_url: 'https://www.baysidearts.org.au/contact', engine_checked_on: null, organisers: ORGANISERS[0] },
  { id: 'c-plain', organiser_id: 'o-plain', address: 'hi@plainnights.com.au', published_on_url: 'https://www.plainnights.com.au/', engine_checked_on: null, organisers: ORGANISERS[1] },
]

describe("the engine's re-read: an unread city stops the turn with its reason", () => {
  it('a failed city read is said, never read as no city', async () => {
    roads.answer = () => Promise.reject(new Error('the venues could not be read: timeout (planted)'))
    await expect(engineRecheckStore(readsOnly({ organiser_contacts: CONTACTS })).unticked()).rejects.toThrow(
      "the organisers' cities could not be read: the venues could not be read: timeout (planted)",
    )
  })
  it('a read city that places nobody: each carries whether a city is known and its https events page, never an http one', async () => {
    roads.answer = () => Promise.resolve(new Map())
    const got = await engineRecheckStore(readsOnly({ organiser_contacts: CONTACTS })).unticked()
    expect(got.map((c) => [c.contactId, c.inGuideCity, c.cityKnown, c.eventsSeenOn])).toEqual([
      ['c-bayside', false, false, SEEN],
      ['c-plain', false, false, null],
    ])
    roads.answer = () => Promise.resolve(new Map([['o-bayside', 'perth']]))
    const placed = await engineRecheckStore(readsOnly({ organiser_contacts: CONTACTS })).unticked()
    expect(placed.find((c) => c.contactId === 'c-bayside')).toMatchObject({ inGuideCity: false, cityKnown: true })
  })
})

describe("the basis pool's store: an unread city hands no events page to anyone", () => {
  it('a failed city read leaves whether a city is known unknown, and no events page', async () => {
    roads.answer = () => Promise.reject(new Error('the venues could not be read: timeout (planted)'))
    const got = await basisPoolStore(readsOnly({ organisers: ORGANISERS, organiser_contacts: [] }), 'u1').candidates()
    expect(got.map((c) => [c.id, c.cityKnown, c.eventsSeenOn])).toEqual([
      ['o-bayside', undefined, null],
      ['o-plain', undefined, null],
    ])
  })
  it('a read city that places nobody: the https page it was found on, and never an http one', async () => {
    roads.answer = () => Promise.resolve(new Map())
    const got = await basisPoolStore(readsOnly({ organisers: ORGANISERS, organiser_contacts: [] }), 'u1').candidates()
    expect(got.map((c) => [c.id, c.cityKnown, c.eventsSeenOn])).toEqual([
      ['o-bayside', false, SEEN],
      ['o-plain', false, null],
    ])
  })
})

describe('the night run hands the events page only to an organiser no road and no own page placed', () => {
  const SITE = 'https://bp-proof-nights.com.au'
  const pages: Record<string, string> = { [`${SITE}/robots.txt`]: 'User-agent: *\nAllow: /', [`${SITE}/`]: '<footer><a href="mailto:events@bp-proof-nights.com.au">Email us</a></footer>' }
  const fetcher: Fetcher = async (url) => (url in pages ? { status: 200, text: async () => pages[url] } : { status: 404, text: async () => '' })
  const run = async (candidate: Record<string, unknown>) => {
    const got: { eventsSeenOn?: string | null; inGuideCity?: boolean }[] = []
    await runBasisPool(
      { candidates: async () => [{ id: 'o1', name: 'BP Proof Nights', website: `${SITE}/`, known: [], ...candidate }], record: async (r) => (got.push(r), true) },
      fetcher,
      new Date('2026-12-06T12:30:00Z'),
      Infinity,
      { pauseMs: 0 },
    )
    expect(got).toHaveLength(1)
    return got[0]
  }
  it('no city known: the page it was found on goes with the address', async () => {
    expect(await run({ inGuideCity: false, cityKnown: false, eventsSeenOn: SEEN })).toMatchObject({ inGuideCity: false, eventsSeenOn: SEEN })
  })
  it('a known city outside the four, or a guide city: no events page goes with it', async () => {
    expect((await run({ inGuideCity: false, cityKnown: true, eventsSeenOn: SEEN })).eventsSeenOn).toBeNull()
    expect(await run({ inGuideCity: true, cityKnown: true, eventsSeenOn: SEEN })).toMatchObject({ inGuideCity: true, eventsSeenOn: null })
  })
})
