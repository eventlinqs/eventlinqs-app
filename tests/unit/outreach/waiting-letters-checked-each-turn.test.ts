import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readsWaitingThisTurn, recheckWaiting, waitingDue, WAITING_RECHECK_PER_TURN, type RecheckStore, type UntickedContact } from '@/lib/outreach/engine-recheck'

/*
 * MONDAY IS PREPARED NOW, NEVER LEFT FOR THE NIGHT (Lawal's final directive of 6 December 2026, 04:26, section 11: "Why
 * should a weekend sending restriction prevent appropriate preparation for Monday?"; the PM's 04:40 (4)(a)). Production,
 * read only at 17:33 UTC on 5 December (04:33 on Sunday 6 December in Melbourne): the standing play drafted two first
 * letters at 04:15, both held only because the engine's own check of their addresses was not recorded, and that check ran
 * in the 23:45 turn alone, so both waited the whole day for it. Now every turn reads, before the self queue, the page of
 * each address a held first letter waits on, once a Melbourne day each, at most WAITING_RECHECK_PER_TURN; the night's
 * two pool turns read their own; and no weekday or weekend decides it, LAW 55 holding the send alone (sender.ts).
 * Stand-in store and fetcher, real rules.
 */

const contact = (over: Partial<UntickedContact> = {}): UntickedContact => ({
  contactId: 'c-waiting',
  organiserId: 'o1',
  website: 'https://www.thevenue.com.au',
  address: 'bookings@thevenue.com.au',
  pageUrl: 'https://www.thevenue.com.au/contact',
  inGuideCity: true,
  checkedOn: null,
  ...over,
})

function fakeStore(rows: UntickedContact[], waiting: string[]) {
  const asked: (readonly string[] | undefined)[] = []
  const checked: string[] = []
  const notes: { contactId: string; note: string; day: string }[] = []
  const store: RecheckStore = {
    unticked: async (only) => {
      asked.push(only)
      return only ? rows.filter((r) => only.includes(r.contactId)) : rows
    },
    waitingLetters: async () => waiting,
    check: async (r) => (checked.push(r.address), 'checked'),
    note: async (contactId, note, day) => {
      notes.push({ contactId, note, day })
    },
  }
  return { store, asked, checked, notes }
}

type Pages = Record<string, { status: number; body: string } | Error>
const fetcherOf = (pages: Pages) =>
  (async (url: string) => {
    const p = pages[url] ?? { status: 404, body: '' }
    if (p instanceof Error) throw p
    return { status: p.status, text: async () => p.body } as Response
  }) as never

const ALLOW = { status: 200, body: 'User-agent: *\nAllow: /' }
const PAGE = { status: 200, body: '<p>Venue hire and event bookings: bookings@thevenue.com.au</p>' }
const SUNDAY_MORNING = new Date('2026-12-05T17:30:00Z') // Sunday 6 December, 04:30 in Melbourne
const far = () => Date.now() + 60_000

describe('a held first letter waits no longer than the next turn for the engine to check its address', () => {
  it('on a Sunday morning, the waiting letter\'s address is read and cleared by the engine, with the day noted', async () => {
    const { store, asked, checked, notes } = fakeStore([contact()], ['c-waiting'])
    const out = await recheckWaiting(store, fetcherOf({ 'https://www.thevenue.com.au/robots.txt': ALLOW, 'https://www.thevenue.com.au/contact': PAGE }), SUNDAY_MORNING, far(), { pauseMs: 0 })
    expect(out).toEqual([{ contactId: 'c-waiting', address: 'bookings@thevenue.com.au', outcome: 'checked' }])
    expect(asked).toEqual([['c-waiting']])
    expect(checked).toEqual(['bookings@thevenue.com.au'])
    expect(notes).toEqual([{ contactId: 'c-waiting', note: 'cleared by the engine: its page saved with its sha256', day: '2026-12-06' }])
  })

  it('reads only the addresses a letter waits on, never the whole unticked list the night reads', async () => {
    const other = contact({ contactId: 'c-no-letter', address: 'hello@another.com.au', pageUrl: 'https://www.another.com.au/contact' })
    const { store, checked } = fakeStore([contact(), other], ['c-waiting'])
    await recheckWaiting(store, fetcherOf({ 'https://www.thevenue.com.au/robots.txt': ALLOW, 'https://www.thevenue.com.au/contact': PAGE }), SUNDAY_MORNING, far(), { pauseMs: 0 })
    expect(checked).toEqual(['bookings@thevenue.com.au'])
  })

  it('an address read today, cleared or not, is not read again today: the night or tomorrow reads it', async () => {
    const { store, checked } = fakeStore([contact({ checkedOn: '2026-12-06' })], ['c-waiting'])
    const out = await recheckWaiting(store, fetcherOf({ 'https://www.thevenue.com.au/robots.txt': ALLOW, 'https://www.thevenue.com.au/contact': PAGE }), SUNDAY_MORNING, far(), { pauseMs: 0 })
    expect(out).toEqual([])
    expect(checked).toEqual([])
    expect(waitingDue(contact({ checkedOn: '2026-12-05' }), new Set(['c-waiting']), '2026-12-06')).toBe(true)
    expect(waitingDue(contact(), new Set(['c-other']), '2026-12-06')).toBe(false)
  })

  it('no letter waiting: nothing is read at all', async () => {
    const { store, asked } = fakeStore([contact()], [])
    expect(await recheckWaiting(store, fetcherOf({}), SUNDAY_MORNING, far(), { pauseMs: 0 })).toEqual([])
    expect(asked).toEqual([])
  })

  it('at most WAITING_RECHECK_PER_TURN a turn, and one failing read never stops the next', async () => {
    const rows = Array.from({ length: WAITING_RECHECK_PER_TURN + 3 }, (_, i) => contact({ contactId: `c${i}` }))
    const { store } = fakeStore(rows, rows.map((r) => r.contactId))
    let calls = 0
    const fetcher = (async (url: string) => {
      calls++
      if (calls === 1) throw new Error('socket hang up')
      return { status: 200, text: async () => (url.endsWith('robots.txt') ? ALLOW.body : PAGE.body) } as Response
    }) as never
    const out = await recheckWaiting(store, fetcher, SUNDAY_MORNING, far(), { pauseMs: 0 })
    expect(out).toHaveLength(WAITING_RECHECK_PER_TURN)
    expect(out[0].outcome).toBe('robots.txt answered nothing: not read')
    expect(out.slice(1).every((o) => o.outcome === 'checked')).toBe(true)
  })

  it('every turn reads them, weekend or weekday, but the night\'s two pool turns, which read their own', () => {
    const at = (utc: string) => readsWaitingThisTurn(new Date(utc))
    expect(at('2026-12-05T17:30:00Z')).toBe(true) // Sunday 04:30
    expect(at('2026-12-06T02:15:00Z')).toBe(true) // Sunday 13:15
    expect(at('2026-12-05T01:00:00Z')).toBe(true) // Saturday 12:00
    expect(at('2026-12-07T21:00:00Z')).toBe(true) // Tuesday 08:00
    expect(at('2026-12-06T12:15:00Z')).toBe(true) // Sunday 23:15
    expect(at('2026-12-06T12:30:00Z')).toBe(false) // Sunday 23:30, the pool turn
    expect(at('2026-12-06T12:45:00Z')).toBe(false) // Sunday 23:45, the night's re-read
    expect(at('2026-12-06T13:00:00Z')).toBe(true) // Monday 00:00
  })
})

describe('the run checks the waiting letters before the self queue, from the letters the self queue reads', () => {
  const route = readFileSync('src/app/api/cron/outreach-run/route.ts', 'utf8')
  const selfQueue = readFileSync('src/lib/outreach/self-queue.ts', 'utf8')

  it('the outreach run reads the waiting addresses after planning and before the self queue, in its own guard', () => {
    const plan = route.indexOf("planPlays(db, { now, origin, actingUser })")
    const check = route.indexOf('recheckWaiting({ ...engineRecheckStore(db), waitingLetters: () => heldFirstLetterContacts(db) }')
    const queue = route.indexOf('await queueApprovedHeldLetters(db, { now })')
    expect(plan).toBeGreaterThan(0)
    expect(check).toBeGreaterThan(plan)
    expect(queue).toBeGreaterThan(check)
    expect(route.slice(check - 200, check)).toContain("isolated(RUN, \"the engine's check of the waiting letters' addresses\"")
    expect(route).toMatch(/if \(readsWaitingThisTurn\(now\)\) \{/)
  })

  it("a failed check of the waiting addresses is one of the run's faults, said and never silent", () => {
    const faults = (route.match(/const faults = \[(.*)\]\.filter\(isStepFault\)/) ?? [])[1] ?? ''
    expect(faults).toMatch(/\bwaitingChecked\b/)
    expect(faults).toMatch(/\blapsed$/)
  })

  it('the store narrows its read to the contacts the letters wait on, and keeps the day each was last read', () => {
    const recheck = readFileSync('src/lib/outreach/engine-recheck.ts', 'utf8')
    expect(recheck).toContain("if (only) read = read.in('id', [...only])")
    expect(recheck).toContain('checkedOn: r.engine_checked_on ?? null,')
  })

  it('its letters are the self queue\'s own: the same filter, held, first step', () => {
    const fn = selfQueue.slice(selfQueue.indexOf('export async function heldFirstLetterContacts'), selfQueue.indexOf('export async function queueApprovedHeldLetters'))
    expect(fn).toContain(".eq('state', 'held').eq('step', 1).or(SELF_QUEUED_FIRST_LETTERS)")
    const queue = selfQueue.slice(selfQueue.indexOf('export async function queueApprovedHeldLetters'))
    expect(queue).toMatch(/\.eq\('state', 'held'\)\s*\.eq\('step', 1\)\s*\.or\(SELF_QUEUED_FIRST_LETTERS\)/)
  })
})
