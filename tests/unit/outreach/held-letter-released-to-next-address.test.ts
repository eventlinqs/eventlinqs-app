import { describe, expect, it } from 'vitest'
import { recheckUnticked, recheckWaiting, releaseDecision, reroutes, type RecheckStore, type UntickedContact } from '@/lib/outreach/engine-recheck'

/*
 * A HELD LETTER IS NEVER LEFT WITHOUT A WAY ON (lessons register row 166; LAW 57, complete autonomous execution: reroute is
 * one of the engine's paths). Production, read only on 6 December 2026: Seanchai Irish Pub's general first letter to one
 * address was held from 5 December 17:15 UTC because "its page no longer publishes the address", and its second published
 * address was refused at every turn by outreach_touch_is_lawful lines 81 and 82 ("refused: this organiser is already being
 * contacted through %."): the held letter counted as a live contact and nothing ever released it. A verdict about the
 * address itself now releases the held letter when the organiser has another unwritten address, so the next turn drafts
 * that one through every check; a verdict about the organiser, or a read that failed for the moment, never does; with no
 * other address the letter stays held and is read again. Stand-in store and fetcher, real rules.
 */

const contact = (over: Partial<UntickedContact> = {}): UntickedContact => ({
  contactId: 'c-held',
  organiserId: 'o-pub',
  website: 'https://www.thepub.com.au',
  address: 'events@thepub.com.au',
  pageUrl: 'https://www.thepub.com.au/contact',
  inGuideCity: true,
  checkedOn: null,
  ...over,
})

const RELEASED = "its held first letter voided (1); the organiser's next unwritten address is drafted in the next turn"
const GONE = 'its page no longer publishes the address'

function fakeStore(rows: UntickedContact[], release: (c: UntickedContact, verdict: string) => Promise<string | null> = async () => RELEASED) {
  const released: { contactId: string; verdict: string }[] = []
  const notes: { contactId: string; note: string }[] = []
  const store: RecheckStore = {
    unticked: async (only) => (only ? rows.filter((r) => only.includes(r.contactId)) : rows),
    waitingLetters: async () => rows.map((r) => r.contactId),
    check: async () => 'checked',
    note: async (contactId, note) => {
      notes.push({ contactId, note })
    },
    releaseHeld: async (c, verdict) => {
      released.push({ contactId: c.contactId, verdict })
      return release(c, verdict)
    },
  }
  return { store, released, notes }
}

type Pages = Record<string, { status: number; body: string }>
const fetcherOf = (pages: Pages) =>
  (async (url: string) => {
    const p = pages[url] ?? { status: 404, body: '' }
    return { status: p.status, text: async () => p.body } as Response
  }) as never

const ROBOTS = 'https://www.thepub.com.au/robots.txt'
const PAGE = 'https://www.thepub.com.au/contact'
const ALLOW = { status: 200, body: 'User-agent: *\nAllow: /' }
const WITHOUT = { status: 200, body: '<p>Functions and bookings: call us on 03 9000 0000</p>' }
const WITH = { status: 200, body: '<p>Functions and bookings: events@thepub.com.au</p>' }
const MONDAY = new Date('2026-12-06T22:00:00Z') // Monday 7 December, 09:00 in Melbourne
const far = () => Date.now() + 60_000

describe('a held first letter whose address fails on a verdict about the address is released to the next address', () => {
  it("Seanchai's case: the page no longer publishes the address, so the held letter is released and the turn and the note say so", async () => {
    const { store, released, notes } = fakeStore([contact()])
    const out = await recheckWaiting(store, fetcherOf({ [ROBOTS]: ALLOW, [PAGE]: WITHOUT }), MONDAY, far(), { pauseMs: 0 })
    expect(released).toEqual([{ contactId: 'c-held', verdict: GONE }])
    expect(out).toEqual([{ contactId: 'c-held', address: 'events@thepub.com.au', outcome: `${GONE}; ${RELEASED}` }])
    expect(notes).toEqual([{ contactId: 'c-held', note: `${GONE}; ${RELEASED}` }])
  })

  it("the night's pool turn releases it as well", async () => {
    const { store, released } = fakeStore([contact()])
    await recheckUnticked(store, fetcherOf({ [ROBOTS]: ALLOW, [PAGE]: WITHOUT }), MONDAY, far(), { pauseMs: 0 })
    expect(released.map((r) => r.verdict)).toEqual([GONE])
  })

  it("an address at another organisation's domain, and a page gone for good, are verdicts about the address", async () => {
    const agency = fakeStore([contact({ address: 'events@agency.com.au' })])
    await recheckWaiting(agency.store, fetcherOf({ [ROBOTS]: ALLOW, [PAGE]: { status: 200, body: '<p>Bookings: events@agency.com.au</p>' } }), MONDAY, far(), { pauseMs: 0 })
    expect(agency.released.map((r) => r.verdict)).toEqual(["another organisation's domain (agency.com.au), not theirs"])
    for (const status of [404, 410]) {
      const gone = fakeStore([contact()])
      await recheckWaiting(gone.store, fetcherOf({ [ROBOTS]: ALLOW, [PAGE]: { status, body: '' } }), MONDAY, far(), { pauseMs: 0 })
      expect(gone.released.map((r) => r.verdict)).toEqual([`the page answered ${status}`])
    }
  })

  it('a verdict about the organiser, or a read that failed for the moment, never releases it', async () => {
    const cases: { c: UntickedContact; pages: Pages }[] = [
      { c: contact(), pages: { [ROBOTS]: ALLOW, [PAGE]: { status: 200, body: '<p>events@thepub.com.au. No unsolicited marketing emails please.</p>' } } },
      { c: contact({ website: null }), pages: { [ROBOTS]: ALLOW, [PAGE]: WITH } },
      { c: contact({ inGuideCity: false, cityKnown: true }), pages: { [ROBOTS]: ALLOW, [PAGE]: WITH } },
      { c: contact(), pages: { [ROBOTS]: ALLOW, [PAGE]: { status: 500, body: '' } } },
      { c: contact(), pages: { [ROBOTS]: { status: 503, body: '' }, [PAGE]: WITHOUT } },
    ]
    for (const { c, pages } of cases) {
      const { store, released, notes } = fakeStore([c])
      const out = await recheckWaiting(store, fetcherOf(pages), MONDAY, far(), { pauseMs: 0 })
      expect(released).toEqual([])
      expect(out[0].outcome).not.toMatch(/held first letter/)
      expect(notes).toHaveLength(1)
    }
  })

  it('an address the engine clears releases nothing', async () => {
    const { store, released } = fakeStore([contact()])
    const out = await recheckWaiting(store, fetcherOf({ [ROBOTS]: ALLOW, [PAGE]: WITH }), MONDAY, far(), { pauseMs: 0 })
    expect(out[0].outcome).toBe('checked')
    expect(released).toEqual([])
  })

  it('with no held letter the verdict stands alone', async () => {
    const { store, released } = fakeStore([contact()], async () => null)
    const out = await recheckWaiting(store, fetcherOf({ [ROBOTS]: ALLOW, [PAGE]: WITHOUT }), MONDAY, far(), { pauseMs: 0 })
    expect(released).toHaveLength(1)
    expect(out[0].outcome).toBe(GONE)
  })

  it('one release that fails never stops the rest: its failure is said and noted, and the next contact is read', async () => {
    const second = contact({ contactId: 'c-two', organiserId: 'o-two' })
    const { store, notes } = fakeStore([contact(), second], async (c) => {
      if (c.contactId === 'c-held') throw new Error('the database is away')
      return RELEASED
    })
    const out = await recheckWaiting(store, fetcherOf({ [ROBOTS]: ALLOW, [PAGE]: WITHOUT }), MONDAY, far(), { pauseMs: 0 })
    expect(out.map((o) => o.outcome)).toEqual([`${GONE}; its held first letter could not be released: the database is away`, `${GONE}; ${RELEASED}`])
    expect(notes.map((n) => n.contactId)).toEqual(['c-held', 'c-two'])
  })
})

describe('the release decision', () => {
  it('voids every held letter of the contact only when the organiser has an unwritten address', () => {
    expect(releaseDecision(['t1'], [{ id: 'c2', written: false }], GONE)).toEqual({
      void: ['t1'],
      why: `${GONE}: voided by the engine so the organiser's next unwritten address is drafted in the next turn, through every check again (lessons register row 166)`,
    })
    expect(releaseDecision(['t1', 't2'], [{ id: 'c2', written: true }, { id: 'c3', written: false }], GONE)).toMatchObject({ void: ['t1', 't2'] })
  })

  it('keeps the letter held, and says so, when every other address was written to or there is none', () => {
    const keep = { keep: 'its held first letter stays held, since the organiser has no other unwritten address; it is read again next turn' }
    expect(releaseDecision(['t1'], [], GONE)).toEqual(keep)
    expect(releaseDecision(['t1'], [{ id: 'c2', written: true }], GONE)).toEqual(keep)
  })

  it('with nothing held there is nothing to decide', () => {
    expect(releaseDecision([], [{ id: 'c2', written: false }], GONE)).toBeNull()
  })

  it('which verdicts are about the address itself', () => {
    expect(reroutes(GONE)).toBe(true)
    expect(reroutes("another organisation's domain (agency.com.au), not theirs")).toBe(true)
    expect(reroutes('the page answered 404')).toBe(true)
    expect(reroutes('the page answered 410')).toBe(true)
    expect(reroutes('the page answered 500')).toBe(false)
    expect(reroutes('the page answered 4040')).toBe(false)
    expect(reroutes('a statement against messages on its page: "No unsolicited"')).toBe(false)
    expect(reroutes('the organiser has no website on record to judge the address against')).toBe(false)
    expect(reroutes('checked')).toBe(false)
  })
})
