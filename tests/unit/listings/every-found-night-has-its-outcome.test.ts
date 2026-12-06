import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ledgerClassOf, ledgerWords, runBacklogLedger, type LedgerStore, type ListedNight, type WaitingNight } from '@/lib/listings/backlog-ledger'
import { PASSED_BEFORE_REVIEW } from '@/lib/listings/collect-store'

/*
 * EVERY FOUND NIGHT HAS ITS OUTCOME, FROM THE ENGINE'S OWN RUN (Lawal's final directive of 6 December 2026, 04:26,
 * section 13; the PM's 04:40 (4)(b)). Production at 04:45: 574 of the 579 nights found by 20:28 on 5 December still
 * waiting and no run moving them; the ledger's own rule, run dry on production's rows at 04:52 (read only), put 57 of
 * them with a published listing of the same night. Every hourly turn now puts every waiting night in exactly one class,
 * closes the started and the already listed with their reason (carrying the booking links its source permits), leaves
 * the rest waiting with their recovery named, and says the count of each. Stand-in store, the real rule.
 */

const NOW = new Date('2026-12-06T00:00:00Z')
const night = (over: Partial<WaitingNight> = {}): WaitingNight => ({
  id: 'n1',
  sourceId: 'src-comedy',
  kind: 'new',
  eventId: null,
  title: 'Friday Night Comedy',
  startsAt: '2026-12-11T09:30:00Z',
  venueName: 'Comedy Republic',
  venueAddress: '231 Swanston St, Melbourne',
  reasons: [],
  links: [{ url: 'https://comedyrepublic.com.au/tickets/fri', availability: 'on_sale', priceFromCents: 2500 }],
  ...over,
})
const listing = (over: Partial<ListedNight> = {}): ListedNight => ({
  id: 'ev-comedy',
  venueId: 'v1',
  title: 'Friday Night Comedy',
  startsAt: '2026-12-11T09:30:00Z',
  venueName: 'Comedy Republic',
  venueAddress: '231 Swanston St, Melbourne',
  ...over,
})

describe('each waiting night is in exactly one class', () => {
  it('a new night the platform already lists, at its venue and its time: already listed, the listing named', () => {
    const c = ledgerClassOf(night(), [listing()], NOW)
    expect(c.class).toBe('already listed')
    expect(c.listing?.id).toBe('ev-comedy')
  })

  it('a night that only adds links to the listed night it names, at that night\'s venue: already listed', () => {
    expect(ledgerClassOf(night({ kind: 'adds_links', eventId: 'ev-comedy', reasons: ['no_venue_address', 'venue_not_known'] }), [listing()], NOW).class).toBe('already listed')
  })

  it('a night that names a listed night at another venue is not already listed: it waits for its venue', () => {
    const elsewhere = night({ kind: 'adds_links', eventId: 'ev-comedy', venueName: 'The Athenaeum Theatre', venueAddress: '188 Collins St, Melbourne', reasons: ['venue_not_known'] })
    expect(ledgerClassOf(elsewhere, [listing()], NOW).class).toBe('awaiting a venue')
  })

  it('the same title the same day at another branch is another night, never already listed', () => {
    const baby = night({ title: 'Baby time', venueName: 'Belmont Library', venueAddress: '163 High St, Belmont', startsAt: '2026-12-08T23:30:00Z', reasons: ['no_category'] })
    const elsewhere = listing({ id: 'ev-baby', title: 'Baby time', venueName: 'Geelong Library and Heritage Centre', venueAddress: '51 Little Malop St, Geelong', startsAt: '2026-12-08T23:30:00Z' })
    expect(ledgerClassOf(baby, [elsewhere], NOW).class).toBe('awaiting a category')
  })

  it('a changed fact is never closed as already listed: closing it would lose the change', () => {
    expect(ledgerClassOf(night({ kind: 'changes_facts', eventId: 'ev-comedy', reasons: ['time_changed'] }), [listing()], NOW).class).toBe('awaiting a changed fact checked')
  })

  it('the rest by what they wait for: a venue, a category, a person, or no reason yet; a started night first of all', () => {
    expect(ledgerClassOf(night({ startsAt: '2026-12-05T09:00:00Z' }), [listing()], NOW).class).toBe('started')
    expect(ledgerClassOf(night({ reasons: ['venue_not_known', 'no_category'] }), [], NOW).class).toBe('awaiting a venue')
    expect(ledgerClassOf(night({ reasons: ['no_category'] }), [], NOW).class).toBe('awaiting a category')
    expect(ledgerClassOf(night({ reasons: ['similar_listing'] }), [], NOW).class).toBe('awaiting a person')
    expect(ledgerClassOf(night(), [], NOW).class).toBe('held with no reason')
  })
})

function store(waiting: WaitingNight[], listed: ListedNight[], permitted: string[], over: Partial<LedgerStore> = {}) {
  const closed: { id: string; because: string }[] = []
  const added: { eventId: string; urls: string[] }[] = []
  const s: LedgerStore = {
    waiting: async () => waiting,
    listed: async () => listed,
    linksPermitted: async () => new Set(permitted),
    addLinks: async (eventId, links) => (added.push({ eventId, urls: links.map((l) => l.url) }), links.length),
    close: async (id, because) => (closed.push({ id, because }), true),
    ...over,
  }
  return { s, closed, added }
}

describe('the hourly turn: every row counted once, the started and the already listed closed with their reason', () => {
  it('counts every waiting night once, by class, and closes only the started and the already listed', async () => {
    const rows = [
      night({ id: 'listed' }),
      night({ id: 'passed', startsAt: '2026-12-05T09:00:00Z' }),
      night({ id: 'venue', title: 'Another', reasons: ['venue_not_known'] }),
      night({ id: 'category', title: 'Story time', venueName: 'Belmont Library', reasons: ['no_category'] }),
      night({ id: 'changed', kind: 'changes_facts', eventId: 'ev-comedy', reasons: ['time_changed'] }),
      night({ id: 'silent', title: 'Late show', venueName: 'Bird\'s Basement', venueAddress: null }),
    ]
    const { s, closed, added } = store(rows, [listing()], ['src-comedy'])
    const t = await runBacklogLedger(s, NOW)
    expect(t.waiting).toBe(6)
    expect(Object.values(t.byClass).reduce((a, b) => a + b, 0)).toBe(6)
    expect(t.byClass).toMatchObject({ 'already listed': 1, started: 1, 'awaiting a venue': 1, 'awaiting a category': 1, 'awaiting a changed fact checked': 1, 'held with no reason': 1 })
    expect(closed).toEqual([
      { id: 'listed', because: 'already listed (event ev-comedy): 1 booking link(s) added from this source' },
      { id: 'passed', because: PASSED_BEFORE_REVIEW },
    ])
    expect(added).toEqual([{ eventId: 'ev-comedy', urls: ['https://comedyrepublic.com.au/tickets/fri'] }])
    expect(t).toMatchObject({ closed: 2, linksAdded: 1, leftForNextTurn: 0, failed: [] })
  })

  it('a source whose terms do not permit its links: closed as already listed, no link carried, and said so', async () => {
    const { s, closed, added } = store([night()], [listing()], [])
    await runBacklogLedger(s, NOW)
    expect(added).toEqual([])
    expect(closed).toEqual([{ id: 'n1', because: 'already listed (event ev-comedy): its source does not permit its links to be carried' }])
  })

  it('at most its limit a turn; the rest are counted and left for the next turn', async () => {
    const rows = Array.from({ length: 5 }, (_, i) => night({ id: `n${i}` }))
    const { s, closed } = store(rows, [listing()], ['src-comedy'])
    const t = await runBacklogLedger(s, NOW, { limit: 3 })
    expect(closed).toHaveLength(3)
    expect(t.byClass['already listed']).toBe(5)
    expect(t.leftForNextTurn).toBe(2)
  })

  it('one close that fails never stops the rest; a night no longer waiting is not counted as closed', async () => {
    const rows = [night({ id: 'a' }), night({ id: 'b' }), night({ id: 'c' })]
    const closed: string[] = []
    const { s } = store(rows, [listing()], ['src-comedy'], {
      close: async (id) => {
        if (id === 'a') throw new Error('the database refused')
        if (id === 'b') return false
        closed.push(id)
        return true
      },
    })
    const t = await runBacklogLedger(s, NOW)
    expect(closed).toEqual(['c'])
    expect(t.closed).toBe(1)
    expect(t.failed).toEqual(['a: the database refused'])
  })

  it('the turn in words names each class, its count and its recovery', () => {
    const words = ledgerWords({ waiting: 3, byClass: { started: 0, 'awaiting a changed fact checked': 0, 'already listed': 1, 'awaiting a venue': 1, 'awaiting a category': 0, 'awaiting a person': 0, 'held with no reason': 1 }, closed: 1, linksAdded: 1, leftForNextTurn: 0, failed: [] })
    expect(words).toBe("3 waiting, each once: 1 already listed (closed with its listing named, its links carried where permitted); 1 awaiting a venue (until its venue is one the platform knows); 1 held with no reason (its source's next read gives its reason); 1 closed this turn, 1 link(s) carried")
  })
})

describe('it rides the hourly listings run and never deletes', () => {
  // A Windows checkout gives CRLF (core.autocrlf, .gitattributes text=auto): read as LF, as the repository holds them.
  const lib = readFileSync('src/lib/listings/backlog-ledger.ts', 'utf8').replace(/\r\n/g, '\n')
  const route = readFileSync('src/app/api/cron/listing-occurrences/route.ts', 'utf8').replace(/\r\n/g, '\n')

  it('the hourly run keeps the ledger and its words go into the turn\'s row', () => {
    expect(route).toContain('runBacklogLedger(ledgerStore(createAdminClient()), new Date(), { deadline: started + RUN_BUDGET_MS - 60_000 })')
    expect(route).toContain('; found nights: ${ledger}')
  })

  it('a night is closed only while it still waits, never deleted, and every waiting night is read', () => {
    expect(lib).toContain(".update({ status: 'refused', refused_because: because.slice(0, 500), reviewed_at: at })\n        .eq('id', id)\n        .eq('status', 'waiting')")
    expect(lib).not.toMatch(/\.delete\(/)
    expect(lib).toContain("readEveryRow<")
  })
})
