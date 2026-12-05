import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { UNCHECKED_WORDS, changedPageWords, pageAtSend } from '@/lib/outreach/send-recheck'

/*
 * THE PAGE IS READ AGAIN AT THE MINUTE A LETTER WOULD LEAVE (the organiser acquisition order of 5 December 2026, A1, on
 * Lawal's 17:59 of that day): Spam Act 2003 Schedule 2 clause 4's inferred consent must still stand when the letter
 * leaves. The order's own cases: an address from a third party page refused; a page with "no unsolicited" refused; a
 * changed page held; a proved address passes. Stand in database row and fetcher, the real rules.
 */

type Row = { basis: string | null; address: string; published_on_url: string | null; website: string | null; page_checked_by?: string | null }
const dbOf = (row: Row | null) =>
  ({
    from: () => {
      const b = {
        select: () => b,
        eq: () => b,
        maybeSingle: async () => ({
          data: row
            ? { id: 'c1', organiser_id: 'o1', address: row.address, basis: row.basis, published_on_url: row.published_on_url, page_checked_by: row.page_checked_by === undefined ? 'engine' : row.page_checked_by, organisers: { website_url: row.website } }
            : null,
          error: null,
        }),
      }
      return b
    },
  }) as never

const ALLOW = { status: 200, body: 'User-agent: *\nAllow: /' }
const fetcherOf = (pages: Record<string, { status: number; body: string }>, asked: string[] = []) =>
  (async (url: string) => {
    asked.push(url)
    const p = pages[url]
    if (!p) throw new Error('no answer')
    return { status: p.status, text: async () => p.body }
  }) as never

const OWN: Row = { basis: 'conspicuous_publication', address: 'bookings@thevenue.com.au', published_on_url: 'https://www.thevenue.com.au/contact', website: 'https://www.thevenue.com.au' }
const ROBOTS = 'https://www.thevenue.com.au/robots.txt'
const PAGE = 'https://www.thevenue.com.au/contact'

describe('pageAtSend', () => {
  it('a proved address passes, with the sha256 of the page as read', async () => {
    const html = '<p>Bookings: bookings@thevenue.com.au</p>'
    const got = await pageAtSend(dbOf(OWN), fetcherOf({ [ROBOTS]: ALLOW, [PAGE]: { status: 200, body: html } }), 'c1', 0)
    expect(got).toEqual({ state: 'clear', pageSha256: createHash('sha256').update(html, 'utf8').digest('hex') })
  })

  it('a page that now says "no unsolicited" is refused with its words quoted', async () => {
    const got = await pageAtSend(dbOf(OWN), fetcherOf({ [ROBOTS]: ALLOW, [PAGE]: { status: 200, body: '<p>bookings@thevenue.com.au</p><p>No unsolicited marketing.</p>' } }), 'c1', 0)
    expect(got).toEqual({ state: 'changed', why: 'a statement against messages on its page: "No unsolicited"' })
  })

  it("an address from a third party's page is refused: another organisation's domain, not theirs", async () => {
    const row: Row = { ...OWN, address: 'events@ticketagent.com.au' }
    const got = await pageAtSend(dbOf(row), fetcherOf({ [ROBOTS]: ALLOW, [PAGE]: { status: 200, body: '<p>events@ticketagent.com.au</p>' } }), 'c1', 0)
    expect(got).toEqual({ state: 'changed', why: "another organisation's domain (ticketagent.com.au), not theirs" })
  })

  it('a changed page that no longer publishes the address is held', async () => {
    const got = await pageAtSend(dbOf(OWN), fetcherOf({ [ROBOTS]: ALLOW, [PAGE]: { status: 200, body: '<p>Use the form below.</p>' } }), 'c1', 0)
    expect(got).toEqual({ state: 'changed', why: 'its page no longer publishes the address' })
  })

  it('a page gone (404) or barred by robots is a lasting change; a server fault or no answer is read again next run', async () => {
    expect(await pageAtSend(dbOf(OWN), fetcherOf({ [ROBOTS]: ALLOW, [PAGE]: { status: 404, body: '' } }), 'c1', 0)).toEqual({ state: 'changed', why: 'the page answered 404' })
    expect(await pageAtSend(dbOf(OWN), fetcherOf({ [ROBOTS]: { status: 200, body: 'User-agent: *\nDisallow: /contact' } }), 'c1', 0)).toEqual({
      state: 'changed',
      why: 'its robots.txt does not allow the page to be read',
    })
    expect(await pageAtSend(dbOf(OWN), fetcherOf({ [ROBOTS]: { status: 503, body: '' } }), 'c1', 0)).toEqual({ state: 'unread', why: 'robots.txt answered 503: not read' })
    expect(await pageAtSend(dbOf(OWN), fetcherOf({ [ROBOTS]: ALLOW, [PAGE]: { status: 500, body: '' } }), 'c1', 0)).toEqual({ state: 'unread', why: 'the page answered 500' })
    expect(await pageAtSend(dbOf(OWN), fetcherOf({}), 'c1', 0)).toEqual({ state: 'unread', why: 'robots.txt answered nothing: not read' })
  })

  // Lawal's 19:42 (1) of 5 December 2026: "The engine's own recorded check against Spam Act 2003 Schedule 2 clause 4, per
  // address, automatically". A person's tick alone sends nothing; the page is not even read until the engine has checked it.
  it("an address only a person ticked is unchecked, whatever its page says, and nothing is fetched", async () => {
    const asked: string[] = []
    const html = '<p>Bookings: bookings@thevenue.com.au</p>'
    for (const by of [null, 'person']) {
      const got = await pageAtSend(dbOf({ ...OWN, page_checked_by: by }), fetcherOf({ [ROBOTS]: ALLOW, [PAGE]: { status: 200, body: html } }, asked), 'c1', 0)
      expect(got).toEqual({ state: 'unchecked', why: UNCHECKED_WORDS })
    }
    expect(asked).toEqual([])
  })

  it('an address on express consent is not asked about any page, and nothing is fetched', async () => {
    const asked: string[] = []
    expect(await pageAtSend(dbOf({ ...OWN, basis: 'express_consent' }), fetcherOf({}, asked), 'c1', 0)).toEqual({ state: 'not asked' })
    expect(asked).toEqual([])
  })

  it('a published page basis with no page on record never passes', async () => {
    expect(await pageAtSend(dbOf({ ...OWN, published_on_url: null }), fetcherOf({}), 'c1', 0)).toEqual({ state: 'changed', why: 'no page is on record for the address it was cleared on' })
  })

  it('an address whose record cannot be read is not sent on a guess', async () => {
    expect(await pageAtSend(dbOf(null), fetcherOf({}), 'c1', 0)).toEqual({ state: 'unread', why: "the address's record could not be read" })
  })

  it('the words a voided letter carries', () => {
    expect(changedPageWords('its page no longer publishes the address')).toBe('its page was read again at send and no longer carries the basis: its page no longer publishes the address')
  })
})
