import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { listingClaimable, CLAIM_LISTING_LINE } from '@/lib/listings/claimable'
import { isPublicEventRow } from '@/lib/events/public-visibility'
import { ReportListingLink } from '@/components/events/report-listing-link'

/*
 * Window 6's gap list of 30 October 2026, item 2: no public page linked to a claim; only outreach emails carried the
 * link (src/lib/outreach/facts.ts), so an organiser on their own listing had no way in. The event page and the walk-in
 * page now carry a quiet claim line beside "Report or remove this listing", shown where the claim page accepts a claim.
 */

describe('listingClaimable, the claim page and its link alike', () => {
  it('offers a claim on a night EventLinqs listed at a venue on record', () => {
    expect(listingClaimable({ listingSource: 'eventlinqs', hasVenue: true, publiclyVisible: true })).toBe(true)
  })

  it("never on an organiser's own night", () => {
    expect(listingClaimable({ listingSource: 'organiser', hasVenue: true, publiclyVisible: true })).toBe(false)
    expect(listingClaimable({ listingSource: null, hasVenue: true, publiclyVisible: true })).toBe(false)
  })

  it('never where no venue is on record, since the code goes to the venue', () => {
    expect(listingClaimable({ listingSource: 'eventlinqs', hasVenue: false, publiclyVisible: true })).toBe(false)
  })

  /*
   * Route-sweep on TEST, 5 December 2026 (drives run 47477125576): three Goldfields Libraries nights, published, public
   * and ahead, carried "Claim it" on their pages while /events/<slug>/claim answered 404, quoted: "404 on a value the
   * platform itself published (pattern /events/[slug]/claim)". Their listing_fresh_until had passed (7 to 17 November),
   * and the claim page finds its night through applyPublicEventVisibility, whose fifth clause hides a listing not
   * confirmed within its days; the event page reads through row security, which does not.
   */
  it('never on a night the public rule hides: a listing past its freshness date, or one whose window has passed', () => {
    const now = new Date('2026-12-05T04:38:00Z')
    const stale = {
      status: 'published', visibility: 'public', external_ticket_url: null, timezone: 'Australia/Melbourne',
      start_date: '2026-12-10T23:30:00+00:00', end_date: '2026-12-11T00:00:00+00:00', listing_fresh_until: '2026-11-10T23:30:00+00:00',
    }
    expect(isPublicEventRow(stale, now, { includeExternal: true })).toBe(false)
    expect(listingClaimable({ listingSource: 'eventlinqs', hasVenue: true, publiclyVisible: isPublicEventRow(stale, now, { includeExternal: true }) })).toBe(false)

    const fresh = { ...stale, listing_fresh_until: '2026-12-20T00:00:00+00:00' }
    expect(listingClaimable({ listingSource: 'eventlinqs', hasVenue: true, publiclyVisible: isPublicEventRow(fresh, now, { includeExternal: true }) })).toBe(true)

    const ended = { ...fresh, start_date: '2026-12-01T09:00:00+00:00', end_date: '2026-12-01T12:00:00+00:00' }
    expect(listingClaimable({ listingSource: 'eventlinqs', hasVenue: true, publiclyVisible: isPublicEventRow(ended, now, { includeExternal: true }) })).toBe(false)
  })
})

describe('the claim line beside the report link', () => {
  it('links the claim page with its words when the listing is claimable', () => {
    const { container } = render(<ReportListingLink slug="kate-ceberano-geelong" listingSource="eventlinqs" claimable />)
    const claim = container.querySelector('a[data-claim-listing-link]')
    expect(claim?.getAttribute('href')).toBe('/events/kate-ceberano-geelong/claim')
    expect(claim?.textContent).toBe(CLAIM_LISTING_LINE)
    expect(container.querySelector('a[data-report-listing-link]')?.getAttribute('href')).toBe('/events/kate-ceberano-geelong/report')
  })

  it('shows no claim line otherwise, and keeps the report link', () => {
    const { container } = render(<ReportListingLink slug="kate-ceberano-geelong" listingSource="eventlinqs" />)
    expect(container.querySelector('a[data-claim-listing-link]')).toBeNull()
    expect(container.querySelector('a[data-report-listing-link]')).not.toBeNull()
  })
})
