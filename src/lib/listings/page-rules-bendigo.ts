import { wallClockToIso, type FoundEvent } from './collect'
import type { PageRule } from './page-rules'
import { RESTRICTED_TIER } from './open-tier'

/**
 * BENDIGO'S PAGE RULE (EL COMPLETION, 5 December 2026; master order items 4 and 11). The Bendigo Region's What's On
 * (bendigoregion.com.au/explore-bendigo/whatson), run by the Bendigo Visitor Centre for the City of Greater Bendigo and
 * its neighbours, whose permission to read it was given on 25 November 2026 and recorded on its listing source ("Anyone
 * is free to access our Events calendar"). Read twice since with nothing found: its pages carry no schema.org Event data
 * and no feed (read 5 December: no application/ld+json on the list or on an event page), and its sitemap does not list
 * its events. So the rule reads what its pages state in regular markup:
 *
 *  - THE LIST, in pages of about 10 listings (?page=0 to ?page=4 on 5 December), each listing linking its own page under
 *    /explore-bendigo/whatson/<name>. The further list pages are named from the first page's own pager (listPages).
 *  - EACH LISTING'S PAGE: a facts table beside the words, one row a fact, each marked by its icon: the place (its street
 *    in the row's own address data where given), the date, the time, the price; then one button to the organiser's own
 *    booking or website page.
 *
 * ONE NIGHT, STATED EXACTLY, OR NOTHING. A date range is an exhibition or a season; a recurring line ('Sundays', 'Last
 * Saturday of the month') is not one night; a line with words beyond its date or time is read by a person. None is
 * guessed: the rule returns no night for it. A stated weekday must be the date's own (a typed date that disagrees with
 * its weekday is not trusted). Two days in one month ('7 & 20 January 2027') are two nights at the stated time.
 *
 * FACTS ONLY, AS PERMITTED (the source permits facts and links; no descriptions, no images): title, each night's start
 * and finish in Melbourne time, the place and its street, the lowest price open to anyone, the button's link. Self
 * contained (no import from ./page-rules but its type), so the rule list can include it without a cycle.
 */

const ZONE = 'Australia/Melbourne'
const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#039': "'", apos: "'", nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'" }

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(n) ? String.fromCodePoint(n) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

/** A cell's visible words; a block element or a line break is a new line. */
function clean(html: string): string {
  return decode(html.replace(/\r/g, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p|li)>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n+/g, '\n')
    .trim()
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** A month named in full or by its first three letters ('Sept' too); anything else (a typo such as 'Deember') is no month. */
function monthOf(word: string): number | null {
  const w = word.toLowerCase()
  const i = MONTHS.findIndex((m) => w === m || w === m.slice(0, 3) || (m === 'september' && w === 'sept'))
  return i < 0 ? null : i + 1
}

/** A weekday in full or by its first three letters, as 0 (Sunday) to 6; null when the word is no weekday. */
function weekdayOf(word: string): number | null {
  const w = word.toLowerCase()
  const i = WEEKDAYS.findIndex((d) => w === d || w === d.slice(0, 3))
  return i < 0 ? null : i
}

type Day = { readonly y: number; readonly mo: number; readonly d: number }

/**
 * The night or nights a date line states, and the words after them (a time on the same line), or null when the line is
 * not one or two exact days: 'Sun 06 Dec 2026', '20 December 2026', 'Friday 11 December 2026', 'Sunday 14 March, 2027',
 * 'Sat 10 Apr 2027 07:30pm - 09:30pm', '7 & 20 January 2027'. Pure.
 */
export function bendigoDays(line: string): { readonly days: readonly Day[]; readonly rest: string } | null {
  const text = line.replace(/\s+/g, ' ').trim()
  const one = /^(?:([A-Za-z]+),?\s+)?(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})(?:\s+(.*))?$/.exec(text)
  if (one) {
    const mo = monthOf(one[3])
    const day: Day = { y: Number(one[4]), mo: mo ?? 0, d: Number(one[2]) }
    if (!mo || !real(day)) return null
    if (one[1] !== undefined) {
      const wd = weekdayOf(one[1])
      if (wd === null || wd !== new Date(Date.UTC(day.y, day.mo - 1, day.d)).getUTCDay()) return null
    }
    return { days: [day], rest: (one[5] ?? '').trim() }
  }
  const two = /^(\d{1,2})\s*(?:&|and)\s*(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/.exec(text)
  if (two) {
    const mo = monthOf(two[3])
    if (!mo) return null
    const days = [Number(two[1]), Number(two[2])].map((d) => ({ y: Number(two[4]), mo, d }))
    return days.every(real) && days[0].d < days[1].d ? { days, rest: '' } : null
  }
  return null
}

function real(x: Day): boolean {
  const at = new Date(Date.UTC(x.y, x.mo - 1, x.d))
  return x.d >= 1 && at.getUTCFullYear() === x.y && at.getUTCMonth() === x.mo - 1 && at.getUTCDate() === x.d
}

/** '10am', '5:30pm', '10.30am', '07:30PM' to [h, m]; the meridiem may come from the range's end ('8-11pm'). */
function clock(s: string, meridiem?: string): [number, number] | null {
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/i.exec(s.trim())
  if (!m) return null
  let h = Number(m[1])
  const ap = (m[3] ?? meridiem ?? '').toLowerCase()
  if (!ap || h < 1 || h > 12) return null
  if (ap === 'pm' && h < 12) h += 12
  if (ap === 'am' && h === 12) h = 0
  const mi = m[2] ? Number(m[2]) : 0
  return mi < 60 ? [h, mi] : null
}

/**
 * A time line as a start and an optional finish: '6:00pm - 9:00pm', '8-11pm', '7pm', '07:30pm - 09:30pm'. Anything more
 * ('10:00AM - 5:00PM (Thursday to Sunday)', 'Gates open 5pm') is null: words beyond a time are read by a person. Pure.
 */
export function bendigoTimes(line: string): { readonly start: [number, number]; readonly end: [number, number] | null } | null {
  const text = line.replace(/\s+/g, ' ').trim()
  const range = /^(\d{1,2}(?:[:.]\d{2})?)\s*(am|pm)?\s*(?:-|to)\s*(\d{1,2}(?:[:.]\d{2})?)\s*(am|pm)$/i.exec(text)
  if (range) {
    const end = clock(range[3], range[4])
    let start = clock(range[1], range[2] ?? range[4])
    // '11-2pm': a start written without its own meridiem that would come after the finish is the morning's.
    if (start && end && !range[2] && start[0] > end[0]) start = clock(range[1], 'am')
    return start ? { start, end } : null
  }
  const one = clock(text)
  return one && /(am|pm)$/i.test(text) ? { start: one, end: null } : null
}

/** A tier a buyer must qualify for is never the 'from' price (./open-tier.ts), and nor is a member's; a non-member's is. */
function restricted(label: string): boolean {
  return RESTRICTED_TIER.test(label) || (/\bmembers?\b/i.test(label) && !/non[\s-]?members?/i.test(label))
}

/**
 * The lowest price open to anyone, in cents: 'FREE' is 0; each '$' amount takes as its label the words since the price
 * before it, so 'Child under 18 $25.00' is the child's and 'Member $49.00' the member's; null when no price is stated
 * ('Gold Coin Donation'). Pure.
 */
export function bendigoPriceCents(text: string): number | null {
  if (/^free\b/i.test(text.trim())) return 0
  let best: number | null = null
  let from = 0
  for (const m of text.matchAll(/\$\s?(\d[\d,]*(?:\.\d{2})?)/g)) {
    const at = m.index ?? 0
    const label = text.slice(from, at).split('\n').pop() ?? ''
    from = at + m[0].length
    if (restricted(label)) continue
    const cents = Math.round(Number(m[1].replace(/,/g, '')) * 100)
    best = best === null ? cents : Math.min(best, cents)
  }
  return best
}

/** The facts table's rows, each by its icon: the place (and its street), the date, the time, the price. */
function facts(html: string): { place: string; street: string | null; date: string; time: string; price: string; link: string | null } | null {
  const start = html.indexOf('sections__overview--right')
  if (start < 0) return null
  const actions = html.indexOf('sections__overview--actions', start)
  const block = html.slice(start, actions < 0 ? start + 20_000 : actions + 2_000)
  const out = { place: '', street: null as string | null, date: '', time: '', price: '', link: null as string | null }
  for (const row of block.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)]
    if (cells.length < 2) continue
    const icon = cells[0][2]
    const text = clean(cells[1][2])
    if (/fa-map-marker/i.test(icon)) {
      out.place = text.replace(/\n/g, ' ')
      const data = /data-accom-address\s*=\s*'([^']*)'/i.exec(cells[1][1]) ?? /data-accom-address\s*=\s*"([^"]*)"/i.exec(cells[1][1])
      if (data) {
        try {
          const address = (JSON.parse(decode(data[1])) as { address?: unknown }).address
          if (typeof address === 'string' && address.trim()) out.street = address.trim().replace(/\s+Australia$/i, '')
        } catch {
          // An address that is not the data it claims to be is no address; the place's name still stands.
        }
      }
    } else if (/fa-calendar/i.test(icon)) out.date = text.replace(/\n/g, ' ')
    else if (/fa-clock/i.test(icon)) out.time = text.replace(/\n/g, ' ')
    else if (/fa-money/i.test(icon)) out.price = text
  }
  const button = actions < 0 ? null : /<a\b[^>]*href="([^"]+)"[^>]*>/i.exec(block.slice(block.indexOf('sections__overview--actions')))
  out.link = button ? decode(button[1]) : null
  return out
}

export const bendigoRegion: PageRule = {
  host: 'bendigoregion.com.au',
  eventPath: /^\/explore-bendigo\/whatson\/(?!monthly\/?$)[a-z0-9-]+\/?$/,
  read(html, pageUrl) {
    const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)
    const title = h1 ? clean(h1[1]).replace(/\s+/g, ' ') : ''
    const f = facts(html)
    if (!title || !f || !f.place) return []
    const when = bendigoDays(f.date)
    if (!when) return []
    // The time is on the date's own line ('Sat 10 Apr 2027 07:30pm - 09:30pm') or on its own row; never both, never neither.
    if (when.rest && f.time) return []
    const times = bendigoTimes(when.rest || f.time)
    if (!times) return []
    const priceFromCents = bendigoPriceCents(f.price)
    const url = f.link && /^https?:\/\//i.test(f.link) ? f.link : pageUrl
    return when.days.flatMap((day): FoundEvent[] => {
      const startsAt = wallClockToIso(day.y, day.mo, day.d, times.start[0], times.start[1], 0, ZONE)
      if (!startsAt) return []
      const finish = times.end ? wallClockToIso(day.y, day.mo, day.d, times.end[0], times.end[1], 0, ZONE) : null
      return [{
        title,
        startsAt,
        // A finish past midnight reads as an earlier clock on the same date: no finish rather than an end before the start.
        endsAt: finish && Date.parse(finish) > Date.parse(startsAt) ? finish : null,
        venueName: f.place,
        venueAddress: f.street,
        pageUrl,
        imageUrl: null,
        description: null,
        links: [{ url, availability: 'on_sale', priceFromCents }],
      }]
    })
  },
  listPages(html, pageUrl) {
    const base = new URL(pageUrl)
    let last = 0
    for (const m of html.matchAll(/href\s*=\s*["']([^"'#]*[?&]page=(\d+)[^"'#]*)["']/gi)) {
      let u: URL
      try {
        u = new URL(decode(m[1]), pageUrl)
      } catch {
        continue
      }
      if (u.hostname !== base.hostname || u.pathname !== base.pathname) continue
      last = Math.max(last, Number(m[2]))
    }
    const out: string[] = []
    for (let n = 1; n <= last; n++) {
      const u = new URL(base.toString())
      u.searchParams.set('page', String(n))
      out.push(u.toString())
    }
    return out
  },
}

export const BENDIGO_PAGE_RULES: readonly PageRule[] = [bendigoRegion]
