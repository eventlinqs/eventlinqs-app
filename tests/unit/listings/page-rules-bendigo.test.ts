import { describe, expect, it } from 'vitest'
import { eventPagesFromListPage, pageRuleFor } from '@/lib/listings/page-rules'
import { bendigoDays, bendigoPriceCents, bendigoTimes } from '@/lib/listings/page-rules-bendigo'
import { runCollection, type CollectionStore, type Fetcher } from '@/lib/listings/collect-run'
import type { RegisteredSource } from '@/lib/listings/collect'

/**
 * BENDIGO'S PAGE RULE (EL COMPLETION, 5 December 2026; master order items 4 and 11). The Bendigo Region's What's On gave
 * its permission on 25 November and was read twice with nothing found: no schema.org Event data, no feed. Its list runs
 * in pages of about 10 listings, and each listing's own page states its facts in a table, one row a fact, marked by its
 * icon. Facts only: title, each night's start and finish in Melbourne, the place and its street, the open price from,
 * the button's link. One night stated exactly, or nothing. The fixtures are written for this test in the shape of those
 * pages (read 5 December), not copied from them.
 */

const SITE = 'https://www.bendigoregion.com.au'
const LIST = `${SITE}/explore-bendigo/whatson`
const rule = pageRuleFor(LIST)!

type Row = { icon: string; cell: string; attrs?: string }
const eventPage = (o: { title: string; rows: Row[]; button?: string }) => `<!doctype html><html><head><title>${o.title} - Bendigo</title></head><body>
<nav><a href="/explore-bendigo/whatson">What's On</a></nav>
<h1 class="page-title">${o.title}</h1>
<div class="sections__overview--left"><p>The organiser's own long words about the night, never kept.</p></div>
<div class="sections__overview--right small-12 large-3"><table class="unstriped"><tbody>
${o.rows.map((r) => `<tr><td${r.icon === 'fa fa-map-marker-alt' ? ' class="event-address-map-icon"' : ''}> <i class="${r.icon}"></i></td><td${r.attrs ?? ''}>${r.cell}</td></tr>`).join('\n')}
</tbody></table><div class="sections__overview--actions">${o.button ? ` <a href="${o.button}" class="button primary" target="_blank"> Book Now</a>` : ''}<div class="social-share"><a href="#" class="facebook">f</a></div></div></div>
<footer><a href="/privacy">Privacy</a></footer></body></html>`

const place = (name: string, street?: string): Row => ({
  icon: 'fa fa-map-marker-alt',
  attrs: street === undefined ? '' : ` class= "accom-address" data-accom-address='{"lat": "", "lng": "", "address": "${street}"}'`,
  cell: `<div class="field-wrapper"><div> ${name}</div></div>`,
})
const date = (s: string): Row => ({ icon: 'far fa-calendar-alt', cell: s })
const time = (s: string): Row => ({ icon: 'far fa-clock', cell: s })
const price = (s: string): Row => ({ icon: 'far fa-money-bill-alt', cell: `<div class="field-wrapper">${s}</div>` })

describe('the Bendigo Region rule is found, and reads only its listings', () => {
  it('is the rule for the What\'s On list and its listings, never for the month view', () => {
    expect(rule).not.toBeNull()
    expect(rule.host).toBe('bendigoregion.com.au')
    expect(rule.eventPath.test('/explore-bendigo/whatson/bp-proof-night')).toBe(true)
    expect(rule.eventPath.test('/explore-bendigo/whatson/monthly')).toBe(false)
    expect(rule.eventPath.test('/explore-bendigo/whatson')).toBe(false)
    const html = `<a href="https://www.bendigoregion.com.au/explore-bendigo/whatson/bp-one" class="listing__title">1</a>
      <a href="/explore-bendigo/whatson/monthly">Month</a><a href="/explore-bendigo/whatson/bp-two">2</a><a href="/stay">Stay</a>`
    expect(eventPagesFromListPage(html, LIST, rule)).toEqual([`${LIST}/bp-one`, `${LIST}/bp-two`])
  })

  it('names every further list page up to its pager\'s last, from the first page', () => {
    const pager = `<ul class="pager"><li><a href="?page=1" title="Go to page 2">2</a></li><li><a href="?page=2">3</a></li>
      <li class="pager__item--last"><a href="?page=4" title="Go to last page">Last</a></li><li><a href="/stay?page=9">x</a></li></ul>`
    expect(rule.listPages!(pager, LIST)).toEqual([1, 2, 3, 4].map((n) => `${LIST}?page=${n}`))
    expect(rule.listPages!('<p>one page only</p>', LIST)).toEqual([])
  })
})

describe('one night, read exactly', () => {
  it('a dated night with its own time row: start and finish in Melbourne, the place and its street, the booking link', () => {
    const url = `${LIST}/bp-tribute-night`
    const html = eventPage({
      title: 'BP Tribute Night',
      rows: [place('BP Resort Hotel', '171-183 McIvor Road Bendigo, Victoria 3550 Australia'), date('Friday 11 December 2026'), time('8-11pm'), price('$27.53')],
      button: 'https://www.moshtix.com.au/v2/event/bp-tribute-night/1',
    })
    expect(rule.read(html, url)).toEqual([{
      title: 'BP Tribute Night',
      startsAt: '2026-12-11T09:00:00.000Z',
      endsAt: '2026-12-11T12:00:00.000Z',
      venueName: 'BP Resort Hotel',
      venueAddress: '171-183 McIvor Road Bendigo, Victoria 3550',
      pageUrl: url,
      imageUrl: null,
      description: null,
      links: [{ url: 'https://www.moshtix.com.au/v2/event/bp-tribute-night/1', availability: 'on_sale', priceFromCents: 2753 }],
    }])
  })

  it('a time on the date\'s own line; the open price passes over member, concession and child tiers', () => {
    const html = eventPage({
      title: 'BP Songbook',
      rows: [place('BP Capital Theatre'), date('Sat 10 Apr 2027 07:30pm - 09:30pm'), price('<div>Member $49.00</div><div>Adult $60.00</div><div>Concession $50.00</div><div>Child under 18 $25.00</div>')],
    })
    const [night] = rule.read(html, `${LIST}/bp-songbook`)
    expect(night.startsAt).toBe('2027-04-10T09:30:00.000Z')
    expect(night.endsAt).toBe('2027-04-10T11:30:00.000Z')
    expect(night.venueAddress).toBeNull()
    // No button: the link is the listing's own page.
    expect(night.links).toEqual([{ url: `${LIST}/bp-songbook`, availability: 'on_sale', priceFromCents: 6000 }])
  })

  it('two days in one month are two nights at the stated time', () => {
    const html = eventPage({ title: 'BP Basketball in Bendigo', rows: [place('BP Stadium'), date('7 &amp; 20 January 2027'), time('7:30pm')] })
    expect(rule.read(html, `${LIST}/bp-basketball`).map((n) => n.startsAt)).toEqual(['2027-01-07T08:30:00.000Z', '2027-01-20T08:30:00.000Z'])
  })
})

describe('nothing guessed: no night for what is not one night stated exactly', () => {
  const read = (rows: Row[]) => rule.read(eventPage({ title: 'BP Case', rows: [place('BP Hall'), ...rows] }), `${LIST}/bp-case`)
  it.each([
    ['a range', [date('1 Oct - 13 Dec'), time('10:00AM - 5:00PM (Thursday to Sunday)')]],
    ['a recurring line', [date('Every 1st + 3rd Sunday of the month'), time('10am - 1pm')]],
    ['a month misspelt', [date('Saturday 12 Deember 2026'), time('7pm')]],
    ['a weekday that is not the date\'s', [date('Sunday 12 December 2026'), time('7pm')]],
    ['no time at all', [date('20 December 2026')]],
    ['words beyond the time', [date('20 December 2026'), time('Gates open 5pm')]],
    ['a time on both the date line and its own row', [date('Sat 12 Dec 2026 7pm'), time('7pm')]],
  ])('%s', (_name, rows) => {
    expect(read(rows as Row[])).toEqual([])
  })
})

describe('the pieces, pure', () => {
  it('dates', () => {
    expect(bendigoDays('Sun 06 Dec 2026')).toEqual({ days: [{ y: 2026, mo: 12, d: 6 }], rest: '' })
    expect(bendigoDays('Sunday 14 March, 2027')).toEqual({ days: [{ y: 2027, mo: 3, d: 14 }], rest: '' })
    expect(bendigoDays('31 Sept 2027')).toBeNull()
    expect(bendigoDays('2-5 Dec 2026 and 9-12 Dec 2026')).toBeNull()
  })
  it('times', () => {
    expect(bendigoTimes('6:00pm - 9:00pm')).toEqual({ start: [18, 0], end: [21, 0] })
    expect(bendigoTimes('11-2pm')).toEqual({ start: [11, 0], end: [14, 0] })
    expect(bendigoTimes('19:30')).toBeNull()
  })
  it('prices', () => {
    expect(bendigoPriceCents('FREE')).toBe(0)
    expect(bendigoPriceCents('Gold Coin Donation')).toBeNull()
    expect(bendigoPriceCents('Non-member $60.00\nMember $49.00')).toBe(6000)
  })
})

describe('the run reads every list page, then each listing, as it reads one', () => {
  const NOW = new Date('2026-12-05T00:00:00Z')
  const source = {
    id: 'bendigo-region', name: "Bendigo Region (Explore Bendigo): What's On", pageUrl: LIST, collection: 'read', changes: 'weekly', lastCheckedAt: null, lastSuccessAt: null,
    permits: { facts: true, descriptions: false, images: false, links: true }, verified: true, partner: false, partnerVenue: null, citySlug: 'bendigo',
  } as RegisteredSource
  const store: CollectionStore = {
    sources: async () => [source], known: async () => [], heldLinks: async () => new Set(),
    land: async () => true, record: async () => {}, addLinks: async () => {}, logRun: async () => {},
    publishPartnerNight: async () => {}, expirePassed: async () => 0,
  }
  const listPage = (links: string[], last: number | null) =>
    `${links.map((l) => `<a href="${SITE}/explore-bendigo/whatson/${l}" class="listing__title">${l}</a>`).join('')}${last === null ? '' : `<a href="?page=${last}" title="Go to last page">Last</a>`}`

  it('robots.txt, the first list page, each further one in order, then each listing once', async () => {
    const asked: string[] = []
    const fetcher: Fetcher = async (url) => {
      asked.push(url)
      if (url === `${SITE}/robots.txt`) return { status: 200, text: async () => 'User-agent: *\nDisallow: /admin/' }
      if (url === LIST) return { status: 200, text: async () => listPage(['one', 'two'], 2) }
      if (url === `${LIST}?page=1`) return { status: 200, text: async () => listPage(['two', 'three'], 2) }
      if (url === `${LIST}?page=2`) return { status: 200, text: async () => listPage(['four'], 2) }
      return { status: 200, text: async () => '<html><body><p>no night here</p></body></html>' }
    }
    const r = await runCollection(store, fetcher, NOW, Infinity, { pauseMs: 0 })
    expect(r.read).toBe(1)
    expect(asked).toEqual([
      `${SITE}/robots.txt`, LIST, `${LIST}?page=1`, `${LIST}?page=2`,
      `${LIST}/one`, `${LIST}/two`, `${LIST}/three`, `${LIST}/four`,
    ])
  })

  it('a 403 on a further list page stops the site for the run: no listing is asked', async () => {
    const asked: string[] = []
    const fetcher: Fetcher = async (url) => {
      asked.push(url)
      if (url === `${SITE}/robots.txt`) return { status: 200, text: async () => '' }
      if (url === LIST) return { status: 200, text: async () => listPage(['one'], 2) }
      if (url === `${LIST}?page=1`) return { status: 403, text: async () => 'Forbidden' }
      return { status: 200, text: async () => '<html></html>' }
    }
    await runCollection(store, fetcher, NOW, Infinity, { pauseMs: 0 })
    expect(asked).toEqual([`${SITE}/robots.txt`, LIST, `${LIST}?page=1`])
  })
})
