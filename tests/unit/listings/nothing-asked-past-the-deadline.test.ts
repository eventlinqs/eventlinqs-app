import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COLLECT_READERS, runCollection, type CandidateRow, type CollectionStore, type Fetcher } from '@/lib/listings/collect-run'
import type { RegisteredSource } from '@/lib/listings/collect'

/*
 * NOTHING ASKED PAST THE RUN'S DEADLINE (lessons register row 172, 6 December 2026). On production the collection run of
 * 04:25 UTC read six sources and was then stopped by the platform at its 300 s limit, writing no record: the deadline
 * (240 s) was read before a source started and between a rule's pages, never before a source's list page or before a
 * night's ticket link check, each of them up to 30 s. Now a source whose robots.txt answers after the deadline is not
 * read at all, is not recorded, and keeps its last read so it leads the next run; and no night is begun after the
 * deadline, the rest left for the source's next read and said. Only Date is faked: each stand-in site moves the clock
 * by the time it takes, so where the deadline falls is exact, not timed.
 */

const T0 = Date.parse('2026-12-06T04:25:47Z')
const NOW = new Date(T0)
const barwon = { name: 'The Barwon Club', address: '509 Moorabool St, Geelong' }
const source = (id: string, pageUrl: string): RegisteredSource =>
  ({
    id, name: id, pageUrl, collection: 'read', changes: 'weekly', lastCheckedAt: null, lastSuccessAt: null, verified: true,
    permits: { facts: true, descriptions: false, images: false, links: true }, partner: true, partnerVenue: barwon,
  }) as RegisteredSource
const nights = (n: number) =>
  `<script type="application/ld+json">${JSON.stringify(
    Array.from({ length: n }, (_, k) => ({
      '@type': 'MusicEvent',
      name: `Night ${k + 1}`,
      startDate: `2026-12-${String(14 + k).padStart(2, '0')}T20:00:00+11:00`,
      location: { name: barwon.name, address: barwon.address },
      offers: { url: `https://tickets.example.com.au/e/${k + 1}`, availability: 'https://schema.org/InStock' },
    })),
  )}</script>`

function world(sources: RegisteredSource[], timeTaken: (url: string) => number, body: (url: string) => string) {
  const asked: string[] = []
  const landed: CandidateRow[] = []
  const recorded: string[] = []
  const logged: string[] = []
  const store = {
    sources: async () => sources,
    known: async () => [],
    heldLinks: async () => new Set(),
    land: async (row: CandidateRow) => (landed.push(row), true),
    record: async (id: string) => void recorded.push(id),
    addLinks: async () => undefined,
    logRun: async (row: { sourceId: string }) => void logged.push(row.sourceId),
    publishPartnerNight: async () => undefined,
    expirePassed: async () => 0,
  } as unknown as CollectionStore
  const fetcher: Fetcher = async (url) => {
    asked.push(url)
    vi.setSystemTime(Date.now() + timeTaken(url))
    if (url.endsWith('/robots.txt')) return { status: 200, text: async () => 'User-agent: *\nAllow: /' }
    return { status: 200, text: async () => body(url) }
  }
  return { store, fetcher, asked, landed, recorded, logged }
}

describe('the collection run asks nothing past its deadline', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  for (const readers of [1, COLLECT_READERS]) {
    it(`a source whose robots.txt answers after the deadline is not read, not recorded, and leads the next run (${readers} reader(s))`, async () => {
      const w = world([source('s1', 'https://s1.example.com.au/gigs')], (url) => (url.endsWith('/robots.txt') ? 2_000 : 0), () => nights(1))
      const r = await runCollection(w.store, w.fetcher, NOW, T0 + 1_000, { readers, pauseMs: 0 })
      expect(w.asked).toEqual(['https://s1.example.com.au/robots.txt'])
      expect(r.read).toBe(0)
      expect(r.notReached).toBe(1)
      expect(w.recorded).toEqual([])
      expect(w.logged).toEqual([])
      expect(r.sources).toEqual([])
    })
  }

  it('no night is begun after the deadline: the rest are left for the next read and said', async () => {
    // Six new nights a partner's own page states at its venue: each is published by the rule only after its ticket link
    // answers (LAW 19 4.2 rule 5), and each link takes 100 ms. Deadline at 250 ms: nights 1 to 3 begin before it.
    const w = world([source('s1', 'https://s1.example.com.au/gigs')], (url) => (url.includes('/e/') ? 100 : 0), () => nights(6))
    const r = await runCollection(w.store, w.fetcher, NOW, T0 + 250, { pauseMs: 0 })
    expect(w.asked.filter((u) => u.includes('/e/'))).toEqual(['https://tickets.example.com.au/e/1', 'https://tickets.example.com.au/e/2', 'https://tickets.example.com.au/e/3'])
    expect(w.landed.map((l) => l.title)).toEqual(['Night 1', 'Night 2', 'Night 3'])
    expect(r.read).toBe(1)
    expect(r.sources[0].outcome).toContain("stopped at the run's deadline: 3 of its 6 night(s) not yet judged, left for its next read")
    expect(w.recorded).toEqual(['s1'])
  })

  it('with no deadline every night is judged, as before', async () => {
    const w = world([source('s1', 'https://s1.example.com.au/gigs')], (url) => (url.includes('/e/') ? 100 : 0), () => nights(6))
    const r = await runCollection(w.store, w.fetcher, NOW, Infinity, { pauseMs: 0 })
    expect(w.landed).toHaveLength(6)
    expect(r.sources[0].outcome).not.toContain('deadline')
  })
})
