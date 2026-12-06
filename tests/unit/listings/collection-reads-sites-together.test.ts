import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COLLECT_READERS, oneAtATime, politeByHost, readByHost, runCollection, siteOf, type CandidateRow, type CollectionStore, type Fetcher } from '@/lib/listings/collect-run'
import type { RegisteredSource } from '@/lib/listings/collect'

/*
 * DECISION D (Lawal's final directive of 6 December 2026, 04:26, section 14: "Optimise the existing collection
 * architecture within the approved operating constraints. Preserve source permissions, rate limits, reliability and data
 * quality. Do not introduce additional costs"). The run read its due sources one after another, so its 240 second budget
 * read about five of production's 23 a run (lessons register row 134). Now it reads up to COLLECT_READERS at once, never
 * two of one site together: each site keeps one request at a time, robots.txt first, its pages a second apart; the run
 * keeps its schedule and budget; the nights each source finds land one source at a time. Stand-in store and sites,
 * the real run.
 */

const tick = () => new Promise((r) => setTimeout(r, 0))
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('reading the due sources: several sites at once, one request at a time to each site', () => {
  it('reads up to the readers at once, never two of one site together, every source read once', async () => {
    const due = ['a.com.au/1', 'a.com.au/2', 'b.com.au/1', 'c.com.au/1', 'd.com.au/1', 'e.com.au/1', 'b.com.au/2']
    const inFlight = new Map<string, number>()
    let most = 0
    const read: string[] = []
    const left = await readByHost(due, (s) => s.split('/')[0], 4, Date.now() + 60_000, async (s) => {
      const site = s.split('/')[0]
      expect(inFlight.get(site) ?? 0).toBe(0)
      inFlight.set(site, 1)
      most = Math.max(most, [...inFlight.values()].reduce((n, v) => n + v, 0))
      await tick()
      await tick()
      inFlight.set(site, 0)
      read.push(s)
    })
    expect(left).toBe(0)
    expect(most).toBe(4)
    expect([...read].sort()).toEqual([...due].sort())
  })

  it('starts them in the run\'s own order: the oldest read first, passing over only a site already being read', async () => {
    const started: string[] = []
    await readByHost(['a/1', 'a/2', 'b/1', 'c/1'], (s) => s.split('/')[0], 2, Date.now() + 60_000, async (s) => {
      started.push(s)
      await tick()
    })
    expect(started.slice(0, 2)).toEqual(['a/1', 'b/1'])
    expect(started.indexOf('a/2')).toBeGreaterThan(started.indexOf('a/1'))
  })

  it('starts none after the deadline and says how many were never started', async () => {
    const started: string[] = []
    const left = await readByHost(['a/1', 'b/1', 'c/1'], (s) => s.split('/')[0], 4, Date.now() - 1, async (s) => {
      started.push(s)
    })
    expect(started).toEqual([])
    expect(left).toBe(3)
  })

  it('a read that throws stops new starts, lets the others finish, and its error is thrown', async () => {
    const finished: string[] = []
    const run = readByHost(['a/1', 'b/1', 'c/1', 'd/1'], (s) => s.split('/')[0], 2, Date.now() + 60_000, async (s) => {
      if (s === 'a/1') throw new Error('the store refused')
      await tick()
      finished.push(s)
    })
    await expect(run).rejects.toThrow('the store refused')
    expect(finished).toEqual(['b/1'])
  })

  it('one at a time: a second landing waits for the first, and a failed one never blocks the next', async () => {
    const gate = oneAtATime()
    const log: string[] = []
    const first = gate(async () => {
      log.push('first in')
      await tick()
      log.push('first out')
      throw new Error('boom')
    })
    const second = gate(async () => {
      log.push('second in')
      return 2
    })
    await expect(first).rejects.toThrow('boom')
    expect(await second).toBe(2)
    expect(log).toEqual(['first in', 'first out', 'second in'])
  })

  it('a source\'s site is its page\'s host, www or not', () => {
    expect(siteOf('https://www.geelongartscentre.org.au/whats-on')).toBe('geelongartscentre.org.au')
    expect(siteOf('https://geelongartscentre.org.au/sitemap.xml')).toBe('geelongartscentre.org.au')
    expect(siteOf('not a url')).toBe('not a url')
  })

  const init = () => ({ headers: {}, signal: AbortSignal.timeout(5_000) })

  it('the per site gate: one request at a time to a site, body read, a pause apart, whoever asks; another site never waits', async () => {
    const open = new Map<string, number>()
    const endedAt = new Map<string, number>()
    const gaps: number[] = []
    const startedAt: Record<string, number> = {}
    const raw: Fetcher = async (url) => {
      const site = siteOf(url)
      if ((open.get(site) ?? 0) > 0) throw new Error(`two requests to ${site} at once`)
      const last = endedAt.get(site)
      if (last !== undefined) gaps.push(Date.now() - last)
      startedAt[url] = Date.now()
      open.set(site, 1)
      await wait(5)
      return {
        status: 200,
        // The site is free only once its body is read: a gate that lets the next request go on the headers alone fails here.
        text: async () => {
          await wait(5)
          open.set(site, 0)
          endedAt.set(site, Date.now())
          return `body of ${url}`
        },
      }
    }
    const polite = politeByHost(raw, 40)
    const t0 = Date.now()
    const [a1, a2, b1] = await Promise.all([polite('https://a.com.au/1', init()), polite('https://www.a.com.au/2', init()), polite('https://b.com.au/1', init())])
    expect(await a1.text()).toBe('body of https://a.com.au/1')
    expect(await a2.text()).toBe('body of https://www.a.com.au/2')
    expect(await b1.text()).toBe('body of https://b.com.au/1')
    expect(gaps).toHaveLength(1)
    expect(gaps[0]).toBeGreaterThanOrEqual(35)
    expect(startedAt['https://b.com.au/1'] - t0).toBeLessThan(25)
  })

  it('the per site gate: a request that fails frees its site for the next', async () => {
    const asked: string[] = []
    const raw: Fetcher = async (url) => {
      asked.push(url)
      if (url.endsWith('/1')) throw new Error('no answer')
      return { status: 404, text: async () => 'never read' }
    }
    const polite = politeByHost(raw, 0)
    const first = polite('https://a.com.au/1', init())
    const second = polite('https://a.com.au/2', init())
    await expect(first).rejects.toThrow('no answer')
    expect((await second).status).toBe(404)
    expect(await (await second).text()).toBe('')
    expect(asked).toEqual(['https://a.com.au/1', 'https://a.com.au/2'])
  })
})

const NOW = new Date('2026-12-06T00:00:00Z')
const source = (id: string, pageUrl: string): RegisteredSource => ({
  id, name: id, pageUrl, collection: 'read', changes: 'weekly', lastCheckedAt: null, lastSuccessAt: null, permits: { facts: true, descriptions: false, images: false, links: true }, verified: true, partner: false,
}) as RegisteredSource
const night = (name: string, ticket: string) =>
  `<script type="application/ld+json">${JSON.stringify({ '@type': 'MusicEvent', name, startDate: '2026-12-14T20:00:00+11:00', location: { name: 'The Barwon Club', address: '509 Moorabool St, Geelong' }, offers: { url: ticket, availability: 'InStock' } })}</script>`

describe('the collection run reads several sites at once, and lands their nights one source at a time', () => {
  function world() {
    const ids = ['s1', 's2', 's3', 's4', 's5', 's6']
    const sources = ids.map((id) => source(id, `https://${id}.example.com.au/gigs`))
    let pagesInFlight = 0
    let mostPages = 0
    let landing = 0
    let mostLanding = 0
    const landed: CandidateRow[] = []
    const store: CollectionStore = {
      sources: async () => sources,
      known: async () => [],
      heldLinks: async () => new Set(),
      land: async (row) => {
        landing++
        mostLanding = Math.max(mostLanding, landing)
        await tick()
        landed.push(row)
        landing--
        return true
      },
      record: async () => undefined,
      addLinks: async () => undefined,
      logRun: async () => undefined,
      publishPartnerNight: async () => undefined,
      expirePassed: async () => 0,
    } as CollectionStore
    const fetcher: Fetcher = async (url) => {
      if (url.endsWith('/robots.txt')) return { status: 200, text: async () => 'User-agent: *\nAllow: /' }
      pagesInFlight++
      mostPages = Math.max(mostPages, pagesInFlight)
      await tick()
      await tick()
      pagesInFlight--
      const id = new URL(url).hostname.split('.')[0]
      return { status: 200, text: async () => night(`Night of ${id}`, `https://events.humanitix.com/${id}`) }
    }
    return { store, fetcher, landed, most: () => ({ mostPages, mostLanding }) }
  }

  it('with the production readers, sources on different sites are read together, every night lands, never two landings at once', async () => {
    const w = world()
    const r = await runCollection(w.store, w.fetcher, NOW, Infinity, { readers: COLLECT_READERS, pauseMs: 0 })
    expect(r.read).toBe(6)
    expect(r.landed).toBe(6)
    expect(w.landed.map((l) => l.title).sort()).toEqual(['Night of s1', 'Night of s2', 'Night of s3', 'Night of s4', 'Night of s5', 'Night of s6'])
    expect(w.most().mostPages).toBe(COLLECT_READERS)
    expect(w.most().mostLanding).toBe(1)
    expect(r.sources.map((s) => s.sourceId)).toEqual(['s1', 's2', 's3', 's4', 's5', 's6'])
  })

  it('a caller that asks for nothing still reads one source at a time, as before', async () => {
    const w = world()
    await runCollection(w.store, w.fetcher, NOW, Infinity, { pauseMs: 0 })
    expect(w.most().mostPages).toBe(1)
  })

  it("a night's ticket link on a site another reader is reading waits its turn: never two requests to one site at once", async () => {
    // Every source a verified partner at The Barwon Club, so each new night's ticket link is asked before it is published
    // (LAW 19 4.2 rule 5); every link is on s1's site, and s1's own page is slow, so the links are asked while it is read.
    const ids = ['s1', 's2', 's3', 's4', 's5']
    const barwon = { name: 'The Barwon Club', address: '509 Moorabool St, Geelong' }
    const sources = ids.map((id) => ({ ...source(id, `https://${id}.example.com.au/gigs`), partner: true, partnerVenue: barwon }) as RegisteredSource)
    const open = new Map<string, number>()
    let mostOnOneSite = 0
    let linksAsked = 0
    const store = {
      sources: async () => sources,
      known: async () => [],
      heldLinks: async () => new Set(),
      land: async () => true,
      record: async () => undefined,
      addLinks: async () => undefined,
      logRun: async () => undefined,
      publishPartnerNight: async () => undefined,
      expirePassed: async () => 0,
    } as unknown as CollectionStore
    const fetcher: Fetcher = async (url) => {
      const site = siteOf(url)
      open.set(site, (open.get(site) ?? 0) + 1)
      mostOnOneSite = Math.max(mostOnOneSite, ...open.values())
      if (url.includes('/tickets/')) linksAsked++
      await wait(url === 'https://s1.example.com.au/gigs' ? 60 : 2)
      open.set(site, (open.get(site) ?? 1) - 1)
      if (url.endsWith('/robots.txt')) return { status: 200, text: async () => 'User-agent: *\nAllow: /' }
      if (url.includes('/tickets/')) return { status: 200, text: async () => '<html></html>' }
      const id = new URL(url).hostname.split('.')[0]
      return { status: 200, text: async () => night(`Night of ${id}`, `https://s1.example.com.au/tickets/${id}`) }
    }
    const r = await runCollection(store, fetcher, NOW, Infinity, { readers: COLLECT_READERS, pauseMs: 0 })
    expect(r.read).toBe(5)
    expect(linksAsked).toBe(5)
    expect(mostOnOneSite).toBe(1)
  })

  it('both production runs ask for the readers: the collection run and the big event hunt', () => {
    expect(readFileSync('src/app/api/cron/collection-run/route.ts', 'utf8')).toContain('{ readers: COLLECT_READERS })')
    expect(readFileSync('src/app/api/cron/big-event-hunt/route.ts', 'utf8')).toContain('{ pageCap: HUNT_PAGE_CAP, readers: COLLECT_READERS })')
  })
})
