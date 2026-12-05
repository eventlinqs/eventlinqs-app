import { shownSummary } from '@/lib/listings/placeholder-summary'
import { createPublicClient } from '@/lib/supabase/public-client'
import { readEventForRoute } from '@/lib/events/event-detail-read'
import { Suspense, type ReactNode } from 'react'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import type { Metadata } from 'next'
import type { TicketTier } from '@/types/database'
import { jsonAsStringArray } from '@/lib/json-narrow'
import { priceLabel } from '@/lib/events/price-label'
import { statedEnd } from '@/lib/events/stated-end'
// Types only: erased at compile time, so they never pull the seating engine
// into this route's bundle. The component itself arrives via the client
// boundary below.
import type {
  SectionData, SeatAreaData, SeatDecorData,
} from '@/components/checkout/seat-selector'
import { SeatSelectorLazy } from '@/components/checkout/seat-selector-lazy'
import { isFlagEnabled } from '@/lib/flags'
import { SocialProofBadge } from '@/components/inventory/social-proof-badge'
import { GoingProof } from '@/components/inventory/going-proof'
import { TicketPanelClient } from '@/components/features/events/ticket-panel-client'
import { TicketPageDiscoveryConsent } from '@/components/checkout/ticket-page-discovery-consent'
import { resolveCapturePlacement } from '@/lib/consent/capture-placement'
import { getCurrentConsentWording } from '@/lib/consent/ledger'
import { FACILITATED_MARKETING_PURPOSE } from '@/lib/consent/purposes'
import { GetTicketsCta } from '@/components/features/events/get-tickets-cta'
import { getEventInventoryStatic, getTierInventoryStatic } from '@/lib/redis/inventory-cache'
import { getDynamicPriceMap } from '@/lib/pricing/dynamic-pricing'
import { readPriceHistory } from '@/lib/pricing/read-price-history'
import { priceMoveNotesByTier, summarisePriceHistory } from '@/lib/pricing/price-history'
import { PriceHistoryPanel } from '@/components/features/events/price-history-panel'
import { SiteHeader } from '@/components/layout/site-header'
import { SiteFooter } from '@/components/layout/site-footer'
import { HeroMedia } from '@/components/media/HeroMedia'
import { HeroCaption } from '@/components/media/hero-caption'
import { HERO_HEADER_SCRIM } from '@/components/media/hero-photo-scrim'
import { HeroPresenceMarker } from '@/components/layout/hero-presence-marker'
import { eventPageHero, heroIsTypographic } from '@/lib/images/event-media'
import { IllustrativeChip } from '@/components/media/illustrative-chip'
import { CityNewsletterCapture } from '@/components/features/city/city-newsletter-capture'
import { resolveCitySlug } from '@/lib/cities/resolve'
import { getCity } from '@/lib/cities/data'
import { StickyActionBar } from '@/components/features/events/sticky-action-bar'
import { Reveal } from '@/components/ui/reveal'
import { buildEventMetaDescription } from '@/lib/events/event-meta'
import { eventRobotsDirective } from '@/lib/events/visibility'
import { EventTrustSignals } from '@/components/features/event/EventTrustSignals'

// VenueMap pulls in @googlemaps/js-api-loader (~290KB). The next/dynamic call
// used to live HERE, which split nothing: this file is a Server Component, and
// Next.js does not code-split a Client Component dynamically imported from one.
// The dynamic import is now owned by a Client Component boundary
// (venue-map-lazy.tsx), which is what actually keeps the map code out of the
// initial chunk set. The venue section that draws it is shared by every event page (event-venue-section.tsx).
import { EventSection } from '@/components/events/event-page/event-sections'
import { EventVenueSection } from '@/components/events/event-page/event-venue-section'
import { SectionHeader } from '@/components/ui/SectionHeader'
import { describeRefundPolicy, refundPolicyBadge, policyFromEvent } from '@/lib/refunds/policy'
// The sold-out panel and the share bar load their JavaScript after the first paint (event-page-lazy.tsx: main went red
// with this route at 198.0 KB, inside CI's 2 KB margin under the 200 KB budget).
import { EventSoldOutLazy as EventSoldOut, EventShareBarLazy as EventShareBar } from '@/components/features/events/event-page-lazy'
import { TicketsEnded, TicketsNotOnSale } from '@/components/features/events/tickets-not-on-sale'
import { eventPageState } from '@/lib/events/event-state'
import {
  ORG_SALE_FIELDS_SELECT,
  eventIsPaid,
  isExternallyTicketed,
  isOrganiserSellable,
  ticketsOnSaleDetailed,
  verifyOrgSaleFields,
} from '@/lib/payments/sale-status'
import { ExternalTicketsPanel } from '@/components/events/external-tickets-panel'
import { outboundHref, ticketButtonLabel } from '@/lib/listings/outbound'
import { heroSaleWords, ticketPanelOf } from '@/lib/listings/ticket-panel'
import { isLibraryPhoto, LIBRARY_PHOTO_CREDIT } from '@/lib/listings/listing-photo'
import { readBookingLinks } from '@/lib/events/booking-links-read'
import { sellerName } from '@/lib/events/booking-links'
import { readJoinedCollaborators } from '@/lib/events/collaborators'
import { CollaboratorsLine } from '@/components/events/collaborators-line'
// Service role, used for exactly one thing on this page: reading the two
// organiser Stripe columns that `anon` may not see. See organiserCanSell.
import { createAdminClient } from '@/lib/supabase/admin'
import { getEventFeeRates } from '@/lib/pricing/event-fee-config'
import type { FeePassType, FeeRates } from '@/lib/payments/fee-math'
import { EventViewTracker } from '@/components/features/events/event-view-tracker'
import { ShareViewBeacon } from '@/components/broadcast/share-view-beacon'
import { ReservationNoticeLazy as ReservationNotice } from '@/components/checkout/reservation-notice-lazy'
import { isFeatureEnabled } from '@/lib/flags/broadcast'
import { FollowButton } from '@/components/features/follow/follow-button'
import { EventSchemaJsonLd } from '@/components/features/events/event-schema-jsonld'
import { BreadcrumbJsonLd } from '@/components/seo/breadcrumb-jsonld'
import { eventOpenGraph } from '@/lib/seo/og-type'
import { EventOpenGraphTypeMeta } from '@/components/seo/og-type-meta'
import { AccessibilitySection } from '@/components/features/accessibility/accessibility-section'
import { accessibilityItems, hasAccessibilityInfo, NO_ACCESSIBILITY_INFO } from '@/lib/accessibility/fields'
import { KnowBeforeYouGo } from '@/components/features/events/know-before-you-go'
import { AddToCalendar } from '@/components/features/events/add-to-calendar'
import { EventStateBanner } from '@/components/features/events/event-state-banner'
import { SaveEventButton } from '@/components/features/events/save-event-button'
// Car 41c: the gallery and video load only where a night has them (src/components/features/events/event-media-lazy.tsx).
import { EventGalleryLazy as EventGallery, EventVideoLazy as EventVideo } from '@/components/features/events/event-media-lazy'
import { parseGallery } from '@/lib/media/event-media-model'
import { archivalNote, readPhotoCredits, withCredits } from '@/lib/media/photo-credits'
import { withVenuePhotos } from '@/lib/images/venue-photo-chain'
import { captureException } from '@/lib/observability/sentry'
import { venueSlugify } from '@/lib/venues/resolver'
import { formatVenueAddress, formatVenueWithAddress } from '@/lib/venues/format-venue-address'
import { isVideoProvider } from '@/lib/media/video-embed'
import { describeCountries } from '@/lib/stream/countries'

import { getSiteUrl } from '@/lib/site-url'
import { stripMarkdown } from '@/lib/prose/markdown-subset'
import { OrganiserProse } from '@/components/ui/organiser-prose'
import { getFoundingBadge } from '@/lib/organisers/founding-badge'
import { FoundingOrganiserBadge } from '@/components/features/organisers/founding-organiser-badge'
import { isWalkIn } from '@/lib/events/entry-mode'
import { ctaFor, FREE_REGISTRATION_REQUIRED, type CtaInput } from '@/lib/events/cta'
import { eventPagePromises } from '@/lib/events/event-page-promises'
import { shownOrganiser } from '@/lib/listings/shown-organiser'
import { shownVenueName } from '@/lib/venues/shown-venue-name'
import { WalkInEventPage } from '@/components/events/walk-in/walk-in-event-page'
import { ReportListingLink } from '@/components/events/report-listing-link'
import { listingClaimable } from '@/lib/listings/claimable'
import { isPublicEventRow } from '@/lib/events/public-visibility'
// Why ISR: every published event detail page is the same for all anonymous
// visitors, so the shell ships as static HTML (revalidated every 5 minutes
// from Postgres). Personalisation that previously made this dynamic
// (queue gate via `searchParams.queue_token`, access-code unlock via
// `getUnlockedTierIds()` cookie) has been lifted into middleware
// (`src/middleware.ts`) and a client wrapper (`TicketPanelClient`)
// respectively. Per-tier inventory + dynamic pricing still come from
// Redis/Postgres at render time, but they go through `createPublicClient`
// which doesn't read cookies.
// No generateStaticParams: this route is rendered DYNAMICALLY on demand (see
// the headers() note in the component). The build-pool fix (985e46d) needed
// individual events kept off the build-time Supabase pool; it did that with
// `generateStaticParams -> []`, but an EMPTY gSP pins Turbopack to a STATIC
// classification (zero params to prerender, no chance to observe the chrome +
// Sentry render-time cookie read), so the first on-demand request 500'd
// ("static to dynamic at runtime, reason: cookies") on every event. Dropping
// gSP entirely (with the headers() marker in the component) makes the route
// dynamic - nothing prerenders at build (still pool-safe), and notFound()
// returns a real 404 (force-dynamic would have soft-404'd it 200). The sitemap
// still lists every event, so discovery and indexing are unaffected.
export const revalidate = 300

type Props = {
  params: Promise<{ slug: string }>
}

type EnrichedTier = TicketTier & {
  display_price_cents: number
  sale_pending: boolean
  // The last price move in words, from ticket_price_history (Scope v5 3.3).
  price_history_note: string | null
}

/**
 * CAN THIS EVENT'S ORGANISER ACTUALLY TAKE MONEY? Asked with a privileged client,
 * because `anon` is not allowed to know.
 *
 * THE DEFECT THIS FIXES, and it is the most expensive kind: a SECURITY FIX THAT
 * SILENTLY TURNED OFF TICKET SALES.
 *
 * Migration 20260808000010 revoked `stripe_account_id`, `stripe_charges_enabled`,
 * `email`, `phone` and `owner_id` on `organisations` from `anon`, which is
 * correct and must stay. The embed above was narrowed to the six columns anon
 * may still read, which is also correct.
 *
 * But `isOrganiserSellable(org)` requires `stripe_account_id` AND
 * `stripe_charges_enabled === true`, and neither is in that list any more. Both
 * arrive `undefined`, so the guard returned false for EVERY organiser, and
 * `saleBlocked` became true for EVERY PAID EVENT ON THE PLATFORM. A fully
 * onboarded, charges-enabled organiser's event rendered "This organiser is still
 * finishing their payment setup. Check back soon." and offered no way to buy.
 *
 * Confirmed on the deployed preview against TEST, where the sampled event's
 * organiser holds acct_1TpM2q... with stripe_charges_enabled = true and the page
 * still refused to sell. Nothing failed: the page is a correct, designed state,
 * it was simply the wrong one, and it is indistinguishable from an organiser who
 * genuinely has not onboarded.
 *
 * The fix does NOT widen the anon grant and does NOT put a Stripe identifier in
 * the RSC payload. This is a server component, so the two columns are read here
 * with the service role and collapsed to a single boolean before anything
 * crosses the client boundary. The column privilege stays exactly as the audit
 * left it.
 */
async function organiserCanSell(
  organisationId: string | null | undefined,
): Promise<{ sellable: boolean; lookupFailed: boolean }> {
  if (!organisationId) return { sellable: false, lookupFailed: false }
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('organisations')
    // ORG_SALE_FIELDS_SELECT: the one list, owned by the gate that reads it, so
    // this query cannot drift short of the rule. A narrowed select here took
    // every paid event off sale on 15 August.
    .select(ORG_SALE_FIELDS_SELECT)
    .eq('id', organisationId)
    .maybeSingle()
  if (error) {
    // Fail CLOSED. Refusing to sell when we cannot establish the organiser can
    // settle is the safe direction: the alternative is taking money the platform
    // may not be able to pay out.
    //
    // It is reported as a LOOKUP FAILURE rather than as an unfinished payment
    // setup, because those are different things and telling a founder the wrong
    // one cost a night. See ticketsOnSaleDetailed.
    console.error('[event-detail] organiserCanSell failed:', error)
    return { sellable: false, lookupFailed: true }
  }
  // No row is a legitimate state (organiser not found) and refuses the sale.
  if (!data) return { sellable: false, lookupFailed: false }

  // A row PRESENT but short of gate columns is a programming error, reported as a
  // lookup failure rather than as the organiser's payment setup. This is the
  // branch that would have told the truth on 15 August.
  const verdict = verifyOrgSaleFields(data)
  if (!verdict.complete) {
    console.error('[event-detail] organisation row missing gate fields:', verdict.missing)
    return { sellable: false, lookupFailed: true }
  }
  return { sellable: isOrganiserSellable(verdict.org), lookupFailed: false }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const event = await readEventForRoute(slug)

  if (!event) {
    return { title: 'Event not found | EventLinqs' }
  }

  /*
   * THE HERO'S PRELOAD IS NOT REGISTERED HERE, AND THAT WAS MEASURED RATHER
   * THAN ASSUMED. It is registered in this route's layout.tsx.
   *
   * Registering it in this function was the first attempt and it did nothing:
   * Next resolves metadata through its own boundary, so the link still came out
   * at byte 85,038 of a 205,151 byte document and the `Link:` response header
   * still carried only the two fonts and two stylesheets. That measurement was
   * taken while this route had a `loading.tsx`, which close-out C8 deleted on
   * 20 September 2026; the placement is unchanged because the layout is where
   * the lifecycle branches are decided and the row is already in hand there.
   * The full account and the per-route byte offsets are in
   * src/lib/images/hero-preload.tsx.
   */

  // SEO format per Batch 8.1 brief: "[Event Name] - [Date] - [Venue] - EventLinqs".
  // Description: city + community/category + date packed into 155 chars for click-through.
  const dateLabel = formatShortDate(event.start_date, event.timezone)
  const venueLabel = [shownVenueName(event), event.venue_city].filter(Boolean).join(', ')
  const titleParts = [event.title, dateLabel, venueLabel || null].filter(Boolean) as string[]
  const title = `${titleParts.join(' | ')} | EventLinqs`

  // Always non-empty (root fix for the SEO meta-description failure on events
  // with no summary/description/venue_city - see buildEventMetaDescription).
  const walkIn = isWalkIn(event)
  const description = buildEventMetaDescription({
    title: event.title,
    summary: shownSummary(event.summary),
    description: event.description,
    venueCity: event.venue_city,
    venueName: event.venue_name,
    dateLabel,
    categoryName: event.category?.name,
    walkIn,
    /* The snippet asks the same call to action as the page, so a search result never offers a ticket the page does not. */
    cta: ctaFor({
      over: ['past', 'archived', 'cancelled'].includes(eventPageState(event, new Date()) ?? ''),
      entryMode: event.entry_mode ?? null,
      tiers: event.ticket_tiers ?? null,
      isFree: event.is_free ?? null,
      externalTicketUrl: event.external_ticket_url ?? null,
    }),
  })

  const baseUrl = getSiteUrl()

  // CHILD SAFETY, founder ruling 9 August 2026. Until this line the page
  // emitted no robots directive at all, so an UNLISTED event was fully
  // indexable the moment a crawler found the URL, which it will, because the
  // organiser shares that URL by design. A sixteenth birthday at a home
  // address must never enter a search index. Anything not exactly 'public'
  // gets index:false, follow:false and noimageindex.
  //
  // An ARCHIVED event renders only for a ticket holder and is off every public
  // surface, so it is never indexable either, whatever its visibility says.
  const robots = event.status === 'archived' ? eventRobotsDirective('unlisted') : eventRobotsDirective(event.visibility)

  return {
    title,
    description,
    keywords: [
      event.title,
      event.venue_city ?? '',
      event.category?.name ?? '',
      // WI1: a walk-in page names no ticket anywhere, its metadata included.
      walkIn ? 'free entry' : 'tickets',
      'events',
    ].filter(Boolean) as string[],
    ...(robots ? { robots } : {}),
    alternates: { canonical: `/events/${slug}` },
    // og:image and twitter:image come from the designed per-event share card
    // (opengraph-image.tsx in this route folder): the branded invitation with
    // the cover photo, scrim, title, date and venue. Setting raw cover images
    // here would override the file-convention card with an unbranded photo.
    /*
     * og:type, from ONE constant (close-out SEO5 step 7).
     *
     * The owner's instruction was to set this to `event` rather than `website`.
     * It was held for one session on a partial reading of the spec, and the
     * second read reversed the hold: the Open Graph protocol explicitly permits
     * types outside its global registry, Meta publishes no competing list, and
     * Eventbrite's own live event page emits `events.event` while its discovery
     * page emits `website`. All three citations, the measurement, and the reason
     * the value is `event` rather than `events.event` are in
     * `src/lib/seo/og-type.ts`, which is also the one word that changes it.
     *
     * THE BLOCK BELOW CARRIES NO `type` KEY, AND THAT IS NOT AN OMISSION. Next
     * switches on `openGraph.type` at render time and THROWS on anything
     * outside the Open Graph global registry, which took this whole page down
     * to "We hit a snag loading this page" when it was tried. The tag is
     * emitted from the page tree by `<EventOpenGraphTypeMeta />` instead.
     */
    openGraph: eventOpenGraph({
      title: event.title,
      description,
      url: `${baseUrl}/events/${slug}`,
    }),
    twitter: {
      card: 'summary_large_image',
      title: event.title,
      description,
    },
  }
}

/**
 * The hero's words. Over the navy field of a night with no photograph they ride <HeroCaption>'s wash, as every hero
 * band does; under a photograph shown whole (law 15) they sit on plain navy below it, so no wash is drawn over anything.
 */
function HeroWords({ photo, className, children }: { photo: boolean; className: string; children: ReactNode }) {
  return photo ? <div className={className}>{children}</div> : <HeroCaption className={className}>{children}</HeroCaption>
}

function formatDateTime(iso: string, timezone: string) {
  return new Date(iso).toLocaleString('en-AU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timezone,
    timeZoneName: 'short',
  })
}

function formatShortDate(iso: string, timezone: string) {
  return new Date(iso).toLocaleDateString('en-AU', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: timezone,
  })
}

/**
 * The "From ..." line on this page.
 *
 * IT IS THE LOWEST ALL-IN TOTAL, not the lowest face value (close-out SEO4
 * step 3). This page resolves THIS EVENT's fee scope through the one resolver
 * (`getEventFeeRates` -> `getPricingRule`), so it is entitled to state the real
 * price; a surface that has not resolved the scope is not, and `priceLabel`
 * makes that an argument rather than an assumption.
 *
 * The audit of 13 September 2026 read `From AUD $18.00` on a page where the
 * buyer pays more than that and is told so nowhere.
 */
function cheapestPrice(
  tiers: { price: number; currency: string }[],
  allIn: { rates: FeeRates; feePassType: FeePassType },
): string | null {
  if (!tiers.length) return null
  // The shared price-label rule: free only when EVERY tier is $0, otherwise
  // the lowest PAID price (see src/lib/events/price-label.ts). Every tier $0 is
  // a REGISTRATION (cta.ts's free_registration), so it says E2's words, never
  // E1's "Free entry", which belongs to a walk-in night alone: E2 on car 14's
  // preview found the sticky bar saying "Free entry" under a hero saying
  // "Free, registration required" (30 October 2026, 15:45).
  return priceLabel(tiers, FREE_REGISTRATION_REQUIRED, allIn)
}

export default async function EventDetailPage({ params }: Props) {
  // Render this route DYNAMICALLY. The build-pool fix (985e46d) set
  // generateStaticParams -> [] to keep individual events off the build-time
  // Supabase pool. But with no params to prerender Next classified the route
  // STATIC, so the first on-demand request hit the render-time cookie/header
  // read performed by the shared chrome + Sentry tracing instrumentation and
  // threw a hard 500 ("Page changed from static to dynamic at runtime, reason:
  // cookies") on EVERY event - the flagship surface was down. `connection()`
  // declares the dependency on the request up front so Next marks the route
  // dynamic the SAME natural way the sibling /city + /community routes already
  // are (NOT `dynamic = 'force-dynamic'`, which renders notFound() as a soft
  // 200 instead of a real 404). It never prerenders at build (pool-safe) and is
  // still edge-cached via the CDN-Cache-Control header in next.config - the
  // shell is anonymous (SiteHeader is rendered `staticSafe`, no per-user avatar
  // in the shared cache entry; only Sentry's per-request trace id varies, which
  // is not user data).
  const { slug } = await params

  /*
   * THE FLAG READ STARTS HERE, NOT AFTER THE EVENT.
   *
   * `isFeatureEnabled('broadcast_artists')` does not depend on the event: it
   * reads a Redis-cached flag, falling back to a `feature_flags` row. It was
   * awaited AFTER the event read, so this page paid two round trips end to end
   * where one would do, on the page a buyer is standing on when they decide
   * to pay.
   *
   * Measured on this branch BEFORE the change: TTFB median 732ms over 8 warmed
   * samples, and Lighthouse attributed 624ms to `server-response-time`, its
   * single largest opportunity on this route. LCP landed within 10ms of
   * Time-to-Interactive, which is the signature of a document that arrives
   * late rather than of a heavy image: the hero is a 17KB AVIF.
   *
   * The promise is started and NOT awaited yet. `.catch` is attached
   * immediately because the very next statement can `notFound()`, and an
   * unawaited rejection on an early return is exactly how a fixed page starts
   * emitting unhandled rejections instead. isFeatureEnabled already swallows
   * its own errors and returns the seeded default, so this is belt and braces.
   */
  const artistsOnPromise = isFeatureEnabled('broadcast_artists', { client: createPublicClient(), cachedPage: true })
  artistsOnPromise.catch(() => {})
  /*
   * THE SECOND FLAG STARTS HERE FOR THE SAME REASON AS THE FIRST.
   *
   * `event_availability_and_access` (close-out SEO5's reversal condition) does
   * not depend on the event either. Awaiting it where it is USED, four hundred
   * lines down, would have re-introduced exactly the serial round trip the
   * comment above records measuring away: 624ms of server-response-time on the
   * page a buyer is standing on when they decide to pay. Two flags, one wait.
   */
  const availabilityAndAccessPromise = isFeatureEnabled('event_availability_and_access', { client: createPublicClient(), cachedPage: true })
  availabilityAndAccessPromise.catch(() => {})
  // The claim line at the foot (window 6's gap list, item 2), started here for the same reason as the two above.
  const listingClaimsPromise = isFeatureEnabled('listing_claims', { client: createPublicClient(), cachedPage: true })
  listingClaimsPromise.catch(() => {})
  const event = await readEventForRoute(slug)

  // notFound() BEFORE any request-data access, so a missing event returns a
  // real 404 (the cookie-free createPublicClient fetch above keeps this guard
  // static-classifiable; accessing headers() first would commit a streaming
  // 200 and soft-404 the not-found - the bug city/[slug] avoids the same way).
  if (!event) notFound()

  // Mark the route dynamic for real events: a no-op `headers()` read. Per this
  // repo's ISR notes (app/layout.tsx + the /events page) a server `headers()`
  // call disqualifies a route from static generation, which (together with no
  // generateStaticParams) keeps this route off the static classification that
  // 500'd on the chrome + Sentry render-time cookie read.
  await headers()

  // broadcast_follow is deliberately NOT read here any more. The organiser
  // follow control on this page is ungated and live (see the "Organised by"
  // card below); the flag governs the account-level Following surface. Reading
  // it here gated a duplicate of a control that was already showing.

  /*
   * THE TWO QUESTIONS THE CONSENT SLOT ASKS, STARTED HERE AND ASKED LATER.
   *
   * Neither depends on the event, and the wording that depends on BOTH is the
   * last read in the render. Asked where they were used, they were the final
   * three stages of a six-stage chain; started here they cost nothing, because
   * the parallel stage below takes longer than either of them. The admin client
   * is built once and shared with the wording read, exactly as before.
   *
   * `.catch` ON BOTH, AND IT IS LOAD-BEARING RATHER THAN A HABIT. Two early
   * returns sit between here and the await: a private event and a draft or
   * scheduled one both render their own screen and never reach the parallel
   * stage. On those paths nobody awaits these promises, so a rejection with no
   * handler is an unhandled rejection, which is exactly how a page that was
   * made faster starts crashing instead.
   */
  const captureAdmin = createAdminClient()
  const capturePlacementPromise = resolveCapturePlacement(captureAdmin)
  capturePlacementPromise.catch(() => {})
  const audienceCapturePromise = isFeatureEnabled('audience_capture', { client: createPublicClient(), cachedPage: true })
  audienceCapturePromise.catch(() => {})

  /*
   * THE LINEUP IS STARTED HERE AND AWAITED WITH THE REST, for the reason the
   * two flag promises above record: a round trip taken on its own is a round
   * trip the whole document waits behind.
   *
   * It used to `await artistsOnPromise` and then, if the flag was on, `await`
   * the lineup select before anything else on the page began. That made it a
   * stage of its own in a chain that was SIX stages deep, and the chain is what
   * the buyer waits for: measured on this tree's production build, 20 September
   * 2026, the event route's warm TTFB was 926ms with the whole render in front
   * of the first byte.
   *
   * Nothing about the query changes. It is the same select, the same filters
   * and the same mapping; only the moment it STARTS moves, from after the event
   * to beside it. `.catch` is attached for the reason given above the capture
   * promises: a private or draft event returns its own screen before the
   * parallel stage is reached, and on those paths nobody awaits this.
   */
  const lineupPromise = (async (): Promise<{ id: string; slug: string; name: string }[]> => {
    if (!(await artistsOnPromise)) return []
    const publicDb = createPublicClient()
    const { data: lineupRows } = await publicDb
      .from('event_artists')
      .select('billing_order, status, artist:artists(id, slug, name)')
      .eq('event_id', event.id)
      .eq('status', 'confirmed')
      .order('billing_order', { ascending: true })
    return ((lineupRows ?? []) as unknown as {
      artist: { id: string; slug: string; name: string } | { id: string; slug: string; name: string }[] | null
    }[])
      .map((r) => (Array.isArray(r.artist) ? r.artist[0] ?? null : r.artist))
      .filter((a): a is { id: string; slug: string; name: string } => !!a)
  })()
  lineupPromise.catch(() => {})

  // Queue gate moved to `src/middleware.ts`. The middleware redirects
  // unauthenticated visitors to `/queue/[slug]` before this page renders,
  // so by the time we get here, the visitor either holds a valid admission
  // token or the event isn't gated at all.

  // Non-public visibility / state screens.
  // - cancelled / completed (past) / postponed: render the full event
  //   page so the URL retains SEO + archive + customer-service value,
  //   with a state banner above the hero (Batch 8.1).
  // - private / draft / scheduled: still hard-block - those events
  //   shouldn't surface to anyone without explicit access.
  // Past by its end as well as by status (src/lib/events/event-state.ts): an
  // event whose end has passed never offers tickets, whatever its status says.
  const now = new Date()
  const eventBannerState = eventPageState(event, now)

  if (event.visibility === 'private') {
    return (
      <div className="min-h-screen bg-canvas">
        <SiteHeader staticSafe />
        <main className="mx-auto flex max-w-3xl flex-col items-center px-4 py-24 text-center sm:px-6 lg:px-8">
          <h1 className="font-display text-2xl font-bold text-ink-900">This is a private event</h1>
          <p className="mt-2 text-ink-600">You need an invitation to view this event.</p>
        </main>
        <SiteFooter />
      </div>
    )
  }

  if (event.status === 'draft' || event.status === 'scheduled') {
    return (
      <div className="min-h-screen bg-canvas">
        <SiteHeader staticSafe />
        <main className="mx-auto flex max-w-3xl flex-col items-center px-4 py-24 text-center sm:px-6 lg:px-8">
          <h1 className="font-display text-2xl font-bold text-ink-900">This event is not yet published</h1>
          <p className="mt-2 text-ink-600">Check back soon.</p>
        </main>
        <SiteFooter />
      </div>
    )
  }

  /*
   * WI1. A FREE WALK-IN EVENT IS ITS OWN PAGE (locked design A, "the festival
   * guide"), dispatched HERE: before a ticket, a seat, a price or a sale posture
   * is read or built below. Nothing on the ticketed page is computed for it.
   * scripts/guards/walk-in-page-sells-nothing.mjs holds this line above the
   * first ticket component in this file.
   */
  if (isWalkIn(event)) return <WalkInEventPage event={event} />

  const isTicketingSuspended =
    event.status === 'paused' || event.status === 'postponed' || event.status === 'archived'
  // Embedded joins return in arbitrary order; the organiser's tier order
  // (sort_order, then creation) is the display order everywhere.
  const allTiers = [...event.ticket_tiers].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.created_at.localeCompare(b.created_at)
  )

  /*
   * A PURE READ OF `allTiers`, HOISTED TO WHERE THE READS THAT NEED IT START.
   *
   * `eventIsPaid` runs no query: it answers from the tiers the event row
   * already carried. It was declared four hundred lines down, immediately above
   * the sale-gate await, which is what kept that await out of the page's one
   * parallel stage. The decision it feeds is unchanged and is still made in one
   * place; only the declaration moves.
   */
  const isPaidEvent = eventIsPaid(allTiers)

  const seatsPromise = event.has_reserved_seating
    ? (async () => {
        const seatSupabase = createPublicClient()
        // PostgREST caps a single response at 1,000 rows, which silently
        // truncated charts beyond 1,000 seats (found by the 1,200-seat
        // performance proof). Page in 1,000-seat chunks; hard stop at 10,000.
        // Bound outside the closures: TS null-narrowing on `event` does not
        // flow into deferred functions.
        const seatsEventId = event.id
        /*
         * TWO COLUMNS, NOT TEN, SINCE 25 AUGUST 2026.
         *
         * This query used to select every column SeatData declares, because the
         * whole array was handed to the seat selector as a prop. It is not any
         * more: the selector fetches its own chart from /api/events/[id]/seats
         * after mount, so 1,200 seats stopped being serialised into the document
         * (571KB of HTML on the arena event, 85 percent of it inline script).
         *
         * What the SERVER still needs from the seats is three small facts, and
         * they need exactly two columns between them:
         *
         *   seatedActive        seats exist at all              (any row)
         *   seatBoundTierIds    which tiers are sold by seat    (ticket_tier_id)
         *   hasAccessibleSeats  accessible or companion seating (seat_type)
         *
         * Selecting ten columns to compute three booleans is the server paying
         * five times over for data it discards, on a route whose own response
         * Lighthouse measures at 1,300ms.
         */
        const fetchAllSeats = async () => {
          const PAGE = 1000
          const all: NonNullable<Awaited<ReturnType<typeof firstPage>>['data']> = []
          function firstPage(from: number) {
            return seatSupabase
              .from('seats')
              .select('seat_type, ticket_tier_id')
              .eq('event_id', seatsEventId)
              .order('id')
              .range(from, from + PAGE - 1)
          }
          for (let from = 0; from < 10000; from += PAGE) {
            const { data, error } = await firstPage(from)
            if (error) return { data: all, error }
            all.push(...(data ?? []))
            if (!data || data.length < PAGE) break
          }
          return { data: all, error: null }
        }
        const [seatsResult, sectionsResult, mapResult] = await Promise.all([
          fetchAllSeats(),
          event.seat_map_id
            ? seatSupabase
                .from('seat_map_sections')
                .select('id, name, color')
                .eq('seat_map_id', event.seat_map_id)
                .order('sort_order')
            : Promise.resolve({ data: [] as { id: string; name: string; color: string }[], error: null }),
          // Standing/GA zones drawn on the chart (display-only; they sell
          // through their bound GA tier's normal capacity).
          event.seat_map_id
            ? seatSupabase
                .from('seat_maps')
                .select('layout')
                .eq('id', event.seat_map_id)
                .maybeSingle()
            : Promise.resolve({ data: null, error: null }),
        ])
        // View-from-seat photographs, keyed by section name (item 9).
        const viewsResult = event.seat_map_id
          ? await seatSupabase
              .from('seat_section_views')
              .select('section_name, photo_url')
              .eq('seat_map_id', event.seat_map_id)
          : { data: null }
        return { seatsResult, sectionsResult, mapResult, viewsResult }
      })()
    : Promise.resolve(null)

  /*
   * ONE WAIT, NOT SIX. 20 September 2026, close-out C8.
   *
   * This list is the page's single parallel stage, and four reads were sitting
   * OUTSIDE it, each awaited on its own further down the file: the lineup, the
   * per-tier inventory, the organiser's sale gate and the Founding Organiser
   * badge. None of them depends on anything this list produces. They ran one
   * after another anyway, because each was written beside the markup that uses
   * it, which reads well and costs a round trip every time.
   *
   * MEASURED, on this tree's production build with the route's loading boundary
   * removed so the render is in front of the first byte where it can be seen:
   * warm TTFB 926ms on /events/cat-indie-sounds-live-at-the-enmore-sydney. The
   * chain was the event read -> lineup -> this list -> tier inventory -> sale gate
   * -> consent wording, six stages against a Sydney pool.
   *
   * WHAT IS AND IS NOT SAFE TO MOVE HERE. Every entry added below reads only
   * `event` and `allTiers`, both of which are resolved before this statement:
   * `allTiers` is `event.ticket_tiers` sorted, with no query behind it. The one
   * that CANNOT move is the consent wording, which genuinely needs the
   * placement before it knows whether to ask; that pair is started early
   * instead and is documented where it is awaited.
   */
  // The card image chain's second link on the page: a night with no photograph of its own shows its venue's approved
  // one, credited under the photo; a failed read leaves the typographic hero (src/lib/images/venue-photo-chain.ts).
  const [heroCover] = await withVenuePhotos([{ id: event.id, cover_image_url: event.cover_image_url ?? null }], { use: 'event_page' })
  const [
    dynamicPriceMap,
    eventInventory,
    heroPick,
    seatsData,
    feeRates,
    seatedFlagEnabled,
    surpassEdgesEnabled,
    priceHistoryRows,
    lineup,
    tierInventoryEntries,
    organiserSale,
    foundingBadge,
    bookingLinks,
    collaborators,
  ] = await Promise.all([
    getDynamicPriceMap(allTiers.map(t => t.id)),
    getEventInventoryStatic(event.id),
    // The SAME resolver generateMetadata used to register the preload, so the
    // raster this renders is the raster the head asked for.
    eventPageHero({ ...event, cover_image_url: heroCover.cover_image_url, stand_in_url: heroCover.stand_in_url, stand_in_alt: heroCover.stand_in_alt }),
    seatsPromise,
    // ACCC all-in: resolve this event's live fee VALUES (event > org > region
    // precedence, same rows the charge resolves) so the ticket selector can show
    // the true total incl. fees before checkout.
    getEventFeeRates({
      organisationId: event.organisation_id,
      eventId: event.id,
      currency: allTiers[0]?.currency ?? 'AUD',
    }),
    isFlagEnabled('seated_events'),
    isFlagEnabled('surpass_edges'),
    // How each ticket's price has moved (Scope v5 3.3), written by the database
    // and read with the anon client like the event itself. A read failure is
    // logged inside and yields no history, never a broken ticket panel.
    readPriceHistory(createPublicClient(), event.id),
    // Started above, beside the event, rather than awaited on its own here.
    lineupPromise,
    /*
     * THE PER-TIER INVENTORY, keyed by tier id exactly as before.
     *
     * It used to map `enrichedAllTiers`, which is `allTiers` with three
     * derived display fields added and therefore the SAME ids in the SAME
     * order. `getTierInventoryStatic` reads nothing but the id, so mapping
     * `allTiers` here is the same set of reads one stage earlier.
     */
    Promise.all(allTiers.map(async t => [t.id, await getTierInventoryStatic(t.id)] as const)),
    /*
     * THE SALE GATE AND THE FOUNDING BADGE. Both read the organisation with the
     * service role, and `isPaidEvent` is a pure function of `allTiers`, so
     * neither needed to wait for this list to finish. The comment that used to
     * sit beside them said a second serial round trip would be "paid by every
     * visitor" and put the two of them together; this finishes that thought by
     * putting them with the rest.
     */
    isPaidEvent
      ? organiserCanSell(event.organisation_id)
      : Promise.resolve({ sellable: true, lookupFailed: false }),
    getFoundingBadge(event.organisation_id),
    // WI3: every place the event sells, for the one button, "Also on" and the Offers.
    isExternallyTicketed(event) ? readBookingLinks(event.id) : Promise.resolve([]),
    // Item 15 of the locked plan of 27 October 2026: the venues that joined, named under the organiser.
    readJoinedCollaborators(event.id),
  ])
  // A night whose only image is our composed cover: the title is set in type over the hero, so no raster is drawn
  // behind it (src/lib/images/event-media.ts heroIsTypographic; the layout skips its preload the same way).
  // The night's city, when it has a weekly guide (the subscribe route takes exactly these: resolveCitySlug).
  const guideSlug = resolveCitySlug(event.city_primary ?? event.venue_city ?? null)
  const guideCity = guideSlug ? (getCity(guideSlug)?.name ?? null) : null
  const media = heroPick.media
  const heroIllustrative = heroPick.illustrative
  const typographicHero = heroIsTypographic(media)
  // The ticket column of an event sold on other sites (src/lib/listings/ticket-panel.ts); null with no links read,
  // where the panel falls back to events.external_ticket_url, the database's mirror of the button.
  const ticketPanel = bookingLinks.length > 0 ? ticketPanelOf(event.slug, bookingLinks, now) : null
  const eventFeePassType = (event.fee_pass_type ?? 'pass_to_buyer') as FeePassType

  // One timeline per ticket the visitor may see, and the one-line note under
  // a moved price ("Up from AUD 28.00") keyed by tier id for the ticket panel.
  const priceHistories = summarisePriceHistory(priceHistoryRows, allTiers, now)
  const priceHistoryNotes = priceMoveNotesByTier(priceHistories)

  // Event Media Standard: the gallery (below the hero, lazy) and the one optional
  // allowlisted video embed. The cover raster (media.image) is the video poster so
  // the video never competes for the LCP.
  // NO PHOTO CREDIT LINE ON THE EVENT PAGE (law 17 (d) as narrowed by Lawal, 19 November 2026, 11:36: "You don't put no
  // photo credit"): an organiser's photograph given with permission is shown with no credit; its permission and scope
  // stay recorded in the register (event_image_rights, social_assets), never printed. The register's words are still read
  // for one thing: an archival photograph says it is from a past one (archivalNote, the PM's 29 October 2026 ruling),
  // with no name. Only a licence that asks for a credit (the venue's Creative Commons photograph, below) prints one.
  // A failed read prints nothing and is reported. scripts/guards/no-photo-credit-on-pages.mjs.
  const photoCredits = await readPhotoCredits(createAdminClient(), event.id).catch((error: unknown) => {
    captureException(error, { where: 'app/events/[slug]/page:photoCredits' })
    return new Map<string, string>()
  })
  const gallery = withCredits(parseGallery(event.gallery_urls), photoCredits)
  const coverNote = typographicHero || !heroCover.cover_image_url ? null : archivalNote(photoCredits.get(heroCover.cover_image_url))
  const videoProvider = isVideoProvider(event.video_provider) ? event.video_provider : null
  const hasVideo = !!(event.video_url && videoProvider)

  function resolvePrice(tier: TicketTier): number {
    const dynamic = dynamicPriceMap.get(tier.id)
    return (dynamic && dynamic > 0) ? dynamic : tier.price
  }

  // Server enriches every active tier (including access-code-gated ones).
  // TicketPanelClient filters by visibility + unlock state on the client so
  // unlock can reveal new tiers without a router refresh that would just
  // rehit the static HTML.
  const enrichedAllTiers: EnrichedTier[] = allTiers.map(t => ({
    ...t,
    sale_pending: !!(t.sale_start && new Date(t.sale_start) > now),
    display_price_cents: resolvePrice(t),
    price_history_note: priceHistoryNotes[t.id] ?? null,
  }))

  /**
   * NOT THE SEAT CHART. The three facts the SERVER derives from the seats, and
   * nothing else: whether any seat exists, which tiers are seat-bound, and
   * whether any seat is accessible. The chart itself is fetched by the client.
   */
  let eventSeatFacts: { seat_type: string; ticket_tier_id: string | null }[] = []
  let eventSections: SectionData[] = []
  let eventAreas: SeatAreaData[] = []
  let eventDecor: SeatDecorData = {}
  let sectionViews: Record<string, string> = {}
  if (seatsData) {
    const { seatsResult, sectionsResult, mapResult, viewsResult } = seatsData
    if (seatsResult.error) {
      console.error('[event-detail] failed to load seats:', seatsResult.error)
    }
    // Only the two fields the three server-side facts are derived from. The
    // coordinate normalisation that used to live here moved with the rest of the
    // chart: /api/events/[id]/seats returns x and y and the selector parses
    // them, which is where the numbers are actually used.
    eventSeatFacts = (seatsResult.data ?? []).map(s => ({
      seat_type: s.seat_type,
      ticket_tier_id: s.ticket_tier_id ?? null,
    }))
    eventSections = (sectionsResult.data ?? []) as SectionData[]
    const rawLayout = mapResult?.data?.layout as {
      areas?: SeatAreaData[]
      stage?: SeatDecorData['stage']
      objects?: SeatDecorData['objects']
    } | null
    // A standing/GA zone carries its PRICE on the plan, like every seated
    // polygon. It has no seats, so the price cannot be derived from the chart:
    // it is resolved here from the zone's bound tier by name, the same way
    // materialize_seats binds a section to a tier. It must happen on the
    // server because the client is handed SEAT-BOUND tiers only, and a zone's
    // tier is by definition not seat-bound.
    if (Array.isArray(rawLayout?.areas)) {
      eventAreas = rawLayout.areas.map(a => {
        const tier = a.tier_name
          ? allTiers.find(t => t.name.toLowerCase() === a.tier_name!.toLowerCase())
          : undefined
        return tier ? { ...a, priceCents: resolvePrice(tier) } : a
      })
    }
    eventDecor = {
      stage: rawLayout?.stage ?? null,
      objects: Array.isArray(rawLayout?.objects) ? rawLayout.objects : [],
    }
    sectionViews = Object.fromEntries(
      (viewsResult?.data ?? []).map(v => [v.section_name.toLowerCase(), v.photo_url]),
    )
  }

  // The seated experience runs only when the flag is on AND the event has a
  // materialised chart; otherwise the event sells as general admission.
  // Organiser-assigns mode: the event stays seated (dashboard, tickets, scan)
  // but buyers purchase GA-style and the organiser allocates seats post-sale.
  const organiserAssigns = Boolean(event.organiser_assigns_seats)
  const seatedActive =
    event.has_reserved_seating && seatedFlagEnabled && eventSeatFacts.length > 0 && !organiserAssigns

  // Mixed events: tiers not bound to any seat sell as general admission
  // alongside the chart (a standing-zone tier, a GA balcony). Seat-bound
  // tiers stay out of the GA panel so a buyer cannot bypass seat selection.
  const seatBoundTierIds = new Set(
    eventSeatFacts.map(s => s.ticket_tier_id).filter(Boolean) as string[]
  )
  const gaTiersAlongsideSeats = seatedActive
    ? enrichedAllTiers.filter(t => !seatBoundTierIds.has(t.id) && !t.seat_map_section_id)
    : []

  const tierPriceCentsMap: Record<string, number> = {}
  for (const t of allTiers) tierPriceCentsMap[t.id] = resolvePrice(t)

  const defaultPriceCents = allTiers.length > 0 ? resolvePrice(allTiers[0]) : 0

  const priceTiersForDisplay = allTiers.map(t => ({
    price: resolvePrice(t),
    currency: t.currency ?? 'AUD',
  }))
  const priceLabel = cheapestPrice(priceTiersForDisplay, { rates: feeRates, feePassType: eventFeePassType })
  const shortDate = formatShortDate(event.start_date, event.timezone)
  const venueLabelShort = [shownVenueName(event), event.venue_city].filter(Boolean).join(' · ') || null
  // UX1.2: this used to lead with `event.venue_name` and KnowBeforeYouGo then
  // prepended the name AGAIN, which is how production read
  // "Quakers Centre, Quakers Centre, 484 William Street, ...". The composition
  // rule now lives in one formatter and the name appears exactly once.
  const fullAddress = formatVenueWithAddress({
    name: event.venue_name,
    address: event.venue_address,
    city: event.venue_city,
    state: event.venue_state,
    country: event.venue_country,
  }) ?? ''
  // The Where card prints the venue name as its link, so the line under it is the address alone (each fact once).
  const streetAddress = formatVenueAddress({
    name: event.venue_name,
    address: event.venue_address,
    city: event.venue_city,
    state: event.venue_state,
    country: event.venue_country,
  })

  // Resolved in the page's one parallel stage above, keyed by tier id.
  const tierInventory = Object.fromEntries(tierInventoryEntries)

  const isSoldOut =
    !seatedActive &&
    !!eventInventory &&
    eventInventory.total_capacity > 0 &&
    eventInventory.available === 0

  // Organiser-Stripe sale guard (single source of truth in
  // @/lib/payments/sale-status). A PAID event whose organiser has no
  // connected, charges-enabled Stripe account cannot be checked out, so we
  // show the not-on-sale state and render no selection. FREE events need no
  // Stripe and stay fully sellable.
  //
  // The organiser's Stripe posture is read with the service role by
  // organiserCanSell, NOT from event.organisation: anon lost those two columns
  // to migration 20260808000010, so reading them from the public embed made this
  // guard true for every paid event on the platform. See organiserCanSell.
  /*
   * EXTERNAL TICKETING. Founder ruling 15 August 2026, non-negotiable 3: an
   * externally ticketed event must never render a ticket selector, a price, a
   * quantity stepper, or anything a buyer could mistake for a checkout here.
   *
   * It is read from the event itself rather than passed as a separate flag, and
   * it short-circuits the paid/free split entirely: a free external event is
   * still external. `ticketsOnSale` encodes the same ordering, and this page
   * calls it rather than re-deriving the rule.
   */
  const externallyTicketed = isExternallyTicketed(event)

  // The destination hostname, for the "Opens ..." line. Parsed defensively: a
  // malformed stored URL must not throw a whole event page.
  let externalTicketHost: string | null = null
  if (externallyTicketed && event.external_ticket_url) {
    try {
      externalTicketHost = new URL(event.external_ticket_url).hostname
    } catch {
      externalTicketHost = null
    }
  }

  /*
   * ONE DECISION, CARRYING ITS CAUSE, shared with the client.
   *
   * The boolean is kept because several call sites below branch on it, but the
   * REASON travels with it now and is handed to the selector, so the sentence a
   * buyer reads on a server render and the sentence they read after a click
   * refusal come from the same place and cannot tell different stories.
   */
  /*
   * `isPaidEvent`, the sale gate and the Founding Organiser badge (close-out
   * FO1) are all resolved in the page's one parallel stage above. The badge is
   * still read on the server with the service role, so no column on
   * `organisations` is granted to anon; only the moment of the read moved.
   */

  const saleDecision = ticketsOnSaleDetailed({
    isPaidEvent,
    organiserSellable: organiserSale.sellable,
    event,
    lookupFailed: organiserSale.lookupFailed,
  })
  const saleBlocked = !saleDecision.onSale
  const saleRefusalReason = saleDecision.reason

  const baseUrl = getSiteUrl()

  // What the organiser has said about access (close-out SEO5 step 4). The row
  // is read with `*`, so these columns arrive the moment the founder applies
  // docs/migrations-pending/20260914000002_accessibility_fields.sql and are
  // `undefined` until then, which reads as "not stated" and renders nothing.
  /*
   * CLOSE-OUT SEO5'S REVERSAL CONDITION, RESOLVED ONCE.
   *
   * "One flag hides the availability indicator and the accessibility section
   * while leaving the calendar links in place."
   *
   * Read here and threaded, rather than asked for at each of the four places
   * that need it, so those four can never disagree about it. It governs the
   * remaining-tickets line, the per-tier social-proof badges, the event-level
   * badge beside the title, and the accessibility section. It does NOT govern
   * the calendar links: a date in a diary is never the thing that turns out to
   * be untrue, and the whole point of a reversal is to remove the claim that
   * could be wrong rather than the feature it sits next to.
   *
   * A missing row and an unreachable database both resolve to ON
   * (BROADCAST_FLAG_DEFAULTS), so an outage never blanks a correct page.
   */
  const availabilityAndAccessOn = await availabilityAndAccessPromise

  /*
   * AQ1. THE DISCOVERY QUESTION, WHEN THE PLACEMENT SAYS IT IS ASKED HERE.
   *
   * AQ1's reversal condition moves the capture off the payment step rather
   * than removing it, and this is the surface it moves to. Resolved once and
   * threaded as a SLOT, so a page that is not asking pays nothing for it:
   * the panel is a server component and the client bundle carries one
   * attribute string.
   *
   * THIS PAGE IS ISR (revalidate = 300), SO THE PLACEMENT HERE CAN BE UP TO
   * FIVE MINUTES STALE, and that is stated rather than discovered later. Both
   * stale directions are safe because the PAYMENT STEP is dynamic and decides
   * for itself: a stale question that is answered is refused by the action
   * (the placement no longer says ticket page) and the payment step asks
   * again; a stale page with no question leaves the payment step to ask,
   * which is exactly what it does when the placement is checkout. Neither
   * direction can record twice, because one carried answer per reservation is
   * the primary key.
   */
  /*
   * THE ONE CHAIN THAT CANNOT BE FLATTENED, SHORTENED FROM THREE STAGES TO ONE.
   *
   * The wording genuinely depends on the answer to two questions, so it cannot
   * join the parallel stage above. The two QUESTIONS do not depend on each
   * other or on the event, and they were asked one after the other: placement,
   * then flag, then wording, three round trips at the very end of the render
   * and therefore three the first byte waited behind. Both are now started
   * beside the event (`capturePlacementPromise`, `audienceCapturePromise`) and
   * are almost always resolved by the time this line is reached, which leaves
   * the wording itself as the only read still on the chain.
   *
   * ONE BEHAVIOUR CHANGE, STATED RATHER THAN BURIED. The flag used to be read
   * only when the placement came back `ticket_page`, because `&&` short
   * circuits. Starting it early means it is read on EVERY render of this route.
   * That is a deliberate trade and it is cheap in the currency that matters
   * here: the read is Redis-cached, it overlaps a parallel stage that is longer
   * than it, and it costs the page no wall-clock time. What it buys is the
   * removal of a round trip from the end of the chain, where every millisecond
   * was in front of the first byte. Nothing the visitor sees changes: the
   * wording is still resolved only when the placement is the ticket page AND
   * the flag is on.
   */
  const [capturePlacement, audienceCaptureOn] = await Promise.all([
    capturePlacementPromise,
    audienceCapturePromise,
  ])
  const discoveryWording =
    capturePlacement === 'ticket_page' && audienceCaptureOn
      ? await getCurrentConsentWording(captureAdmin, FACILITATED_MARKETING_PURPOSE)
      : null
  const discoveryConsentSlot = discoveryWording ? (
    <TicketPageDiscoveryConsent
      wording={{
        label: discoveryWording.label,
        body: discoveryWording.body,
        version: discoveryWording.version,
      }}
    />
  ) : null

  const eventAccessibility = availabilityAndAccessOn
    ? accessibilityItems(event as unknown as Record<string, unknown>, 'event')
    : NO_ACCESSIBILITY_INFO

  /*
   * WHAT THE PRIMARY ACTION SAYS, in one place (close-out SEO5 step 5).
   *
   * It used to be the literal "Get tickets" in three places, and a sold-out
   * event rendered all three: the hero CTA, the sticky bar's desktop button and
   * its mobile one, every one of them a gold button promising tickets on an
   * event with none. They anchor to #tickets, where the panel says the room is
   * full, so the buyer was walked to a refusal by a control that had implied a
   * purchase. Found by driving a sold-out fixture at 390, 768 and 1440; nothing
   * static could see it, because the markup was correct.
   *
   * The waitlist IS at that anchor, so the label now names it. One value, three
   * consumers, and the sold-out panel is the thing it scrolls to.
   *
   * THE SAME DEFECT HAD A SECOND CASE AND IT WAS LEFT BEHIND (MONEY FIX, found
   * 20 September 2026 by driving acceptance line 7). When `saleBlocked` is true
   * because the organiser has no connected account, the panel at that anchor
   * reads "Tickets not yet on sale. This organiser is still finishing their
   * payment setup", and all three controls still read "Get tickets" over a
   * price and an "Only 10 left" pill. That is the identical false affordance the
   * paragraph above describes, on the surface where the money actually is, and
   * the fix above never reached it because the condition only asked about
   * `isSoldOut`.
   *
   * `saleBlocked` is tested FIRST, because an event can be both blocked and
   * sold out and "Join the waitlist" would then still promise something the
   * platform cannot deliver: the waitlist exists to convert into a sale, and
   * there is no sale to convert into while the organiser cannot be paid.
   */
  /* The banner's own judgement: a night it calls ended, archived or cancelled offers no ticket and names no price. */
  const nightIsOver = eventBannerState === 'past' || eventBannerState === 'archived' || eventBannerState === 'cancelled'
  // An event sold on another site names the panel's one button (WI3, heroSaleWords).
  /* The one call to action (src/lib/events/cta.ts, the release checklist's section E). */
  const ctaInput: CtaInput = {
    over: nightIsOver,
    entryMode: event.entry_mode ?? null,
    tiers: priceTiersForDisplay,
    isFree: event.is_free ?? null,
    externalTicketUrl: externallyTicketed ? event.external_ticket_url ?? null : null,
  }
  /* What the page may promise about the ticket (a QR ticket, our refund policy, the trust row): only our own ticket. */
  const promises = eventPagePromises(ctaInput)
  const heroSale = heroSaleWords({
    externalUrl: externallyTicketed ? event.external_ticket_url ?? null : null,
    panel: ticketPanel,
    isFree: Boolean(event.is_free),
    saleBlocked,
    isSoldOut,
    priceLabel,
    cta: ctaFor(ctaInput),
  })
  /*
   * ONE BOOKING BUTTON ON AN OUTSIDE NIGHT (the PROJECT MANAGER's 13:10 of 30 October 2026). The hero's
   * "View tickets at <site>" only jumped to the panel's identical button, so the page offered it twice. On a night
   * sold elsewhere that is still on sale, the hero now IS the booking link (the panel's own tracked /out href), the
   * panel keeps the facts with no second button, and the sticky bar goes to the same link.
   */
  const outsideBookingHref =
    externallyTicketed && event.external_ticket_url && !nightIsOver && !ticketPanel?.soldOut
      ? ticketPanel?.button?.href ?? outboundHref(event.slug, event.external_ticket_url)
      : null
  const ticketCtaLabel = heroSale.cta
  const heroPriceLabel = heroSale.price

  const eventStateForSchema =
    eventBannerState === 'cancelled' ? 'cancelled' as const :
    eventBannerState === 'postponed' ? 'postponed' as const :
    eventBannerState === 'past' ? 'past' as const :
    isSoldOut ? 'sold-out' as const :
    'upcoming' as const
  // An archived page is noindex and shown to a ticket holder only; it carries
  // no structured data because there is nothing for a search engine to list.
  const emitSchema = Boolean(event.organisation) && eventBannerState !== 'archived'
  // The claim line shows exactly where the claim page would accept the claim (src/lib/listings/claimable.ts).
  const claimLineShown =
    (await listingClaimsPromise) &&
    listingClaimable({
      listingSource: event.listing_source,
      hasVenue: Boolean(event.venue_id),
      publiclyVisible: isPublicEventRow(event, now, { includeExternal: true }),
    })

  return (
    <div className="min-h-screen bg-canvas">
      {/* Organiser-dependent structured data only renders when the organiser
          record loaded. A sellable organiser excluded from the public query
          (e.g. not yet active) must never crash the page. */}
      {emitSchema && event.organisation && (
        <EventSchemaJsonLd
          event={event}
          organisation={event.organisation}
          // THE TIERS AS THE PAGE SHOWS THEM, not as the rows store them.
          // `allTiers` was passed here, so the markup emitted `tier.price` while
          // the page rendered `display_price_cents`: on any event with a live
          // demand-price move, Google was advertising a price nobody could buy
          // at. Google's own note on offers.price is "Don't forget to update it
          // as prices change or tickets sell out."
          ticketTiers={enrichedAllTiers}
          state={eventStateForSchema}
          baseUrl={baseUrl}
          // WI3: one Offer per place it sells, the button's first.
          bookingLinks={bookingLinks}
          now={now}
          // The same lineup the page renders visibly below. It was already
          // loaded here and never reached the markup, so `performer` was
          // missing on 36 of 36 production event pages.
          performers={lineup}
        />
      )}
      <BreadcrumbJsonLd
        items={[
          { name: 'Home', url: baseUrl },
          { name: 'Events', url: `${baseUrl}/events` },
          { name: event.title, url: `${baseUrl}/events/${event.slug}` },
        ]}
      />
      {/* og:type, which Next will not emit for a type outside its registry.
          React hoists this into the head beside the tags generateMetadata
          produced. See src/lib/seo/og-type.ts. */}
      <EventOpenGraphTypeMeta />
      <EventViewTracker
        eventId={event.id}
        eventTitle={event.title}
        category={event.category?.name ?? 'Uncategorised'}
        venueCity={event.venue_city ?? 'Unknown'}
        priceRange={heroPriceLabel ?? 'Not stated'}
        soldOut={isSoldOut}
      />
      <ShareViewBeacon />
      {/* A buyer whose hold expired mid-payment is returned HERE now, to the
        * event they were actually buying, with an explanation. */}
      {/* empty:hidden: with no notice, which is nearly always, this wrapper's pt-6 drew a 24px strip above the header
          on every event page (the PM's public site audit, 29 October 2026). */}
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 empty:hidden sm:px-6">
        <Suspense fallback={null}>
          <ReservationNotice backHref="#tickets" backLabel="Choose tickets again" />
        </Suspense>
      </div>
      <SiteHeader staticSafe />

      {eventBannerState ? (
        <EventStateBanner
          state={eventBannerState}
          // The shown organiser's page or none: an ended EventLinqs listing linked /organisers/eventlinqs-listings, a
          // 404 (WINDOW 4's car 26 read back, 31 October 2026), so it now offers the upcoming events alone.
          organiserHandle={event.organisation ? shownOrganiser(event, event.organisation).slug : null}
        />
      ) : null}

      <StickyActionBar
        title={event.title}
        dateLabel={shortDate}
        venueLabel={venueLabelShort}
        priceLabel={externallyTicketed || nightIsOver ? heroPriceLabel : priceLabel}
        shareUrl={`/events/${event.slug}`}
        ctaLabel={ticketCtaLabel}
        bookingHref={outsideBookingHref}
      />

      <main>
        {/* Hero at the single platform scale (.hero-marketing). Flattened from
            the retired 55-70vh content tier per the 2026 competitor mirror:
            neither TM nor Eventbrite runs a taller event-detail hero. */}
        <EventSection name="hero">
        {/* LAW 15 (Lawal, 2 November 2026, 14:51: 'full pictures forever'): a night with its own photograph shows it
            WHOLE at its own shape, in its own box (3:2 on a phone, 16:7 from lg, as the walk-in page), never cropped,
            zoomed or washed; the title, date and buttons follow BELOW it on navy, never over it, and the header stays
            solid (no transparent header over a photograph). Only a night with no photograph keeps the locked hero band,
            its words on the navy field. */}
        <section
          aria-label="Event hero"
          className={typographicHero ? 'hero-marketing relative flex items-end overflow-hidden bg-navy-950' : 'bg-navy-950'}
        >
          {typographicHero ? <HeroPresenceMarker /> : null}
          {typographicHero ? null : (
            <div data-hero-photo-whole className="relative aspect-[3/2] w-full overflow-hidden bg-navy-950 lg:mx-auto lg:aspect-[16/7] lg:max-w-7xl">
              <HeroMedia
                image={media.image}
                alt={heroIllustrative ? media.alt : event.cover_image_alt || media.alt}
                videoSrc={media.videoSrc}
                objectPosition="50% 50%"
                fit="contain"
              />
              {/* Law 46 (f), the PM's 10:15 ruling 2: a stand in says so, top left on the photograph. */}
              {heroIllustrative ? <IllustrativeChip /> : null}
            </div>
          )}
          {typographicHero ? (
          <div className="absolute inset-0">
            {/* The header wash only. What used to sit here was this hero's own
                bottom-up ramp, expressed as percentages of a band the text does
                not occupy a fixed share of: at 390 the meta line read 3.85:1 and
                the venue 4.20:1 against the 4.5:1 floor of WCAG 2.2 SC 1.4.3
                (https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html),
                while the identical markup passed at 1440. <HeroCaption> anchors
                the wash to the text instead, which is what makes the floor a
                guarantee. See src/components/media/hero-photo-scrim.ts. */}
            <div
              className="absolute inset-0"
              style={{ background: HERO_HEADER_SCRIM }}
              aria-hidden
            />
          </div>
          ) : null}

          <div className={`relative z-10 mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 ${typographicHero ? 'pb-14 lg:pb-20' : 'pb-10 pt-6 lg:pb-14'}`}>
            <HeroWords photo={!typographicHero} className="max-w-3xl animate-hero-rise">
              {event.category && (
                <span className="inline-flex rounded-full border border-gold-500/40 bg-ink-900/85 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-gold-400 shadow-[var(--shadow-card)]">
                  {event.category.name}
                </span>
              )}

              <h1
                className="mt-4 font-display font-extrabold leading-[1.02] tracking-tight text-white"
                /* Homepage display scale (text-3xl -> text-5xl). Capped at 3rem
                   per the hero law: never text-6xl/7xl. */
                style={{ fontSize: 'clamp(1.875rem, 5vw, 3rem)' }}
              >
                {event.title}
              </h1>

              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-white/80">
                <span className="inline-flex items-center gap-2">
                  <svg className="h-4 w-4 text-gold-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  {formatDateTime(event.start_date, event.timezone)}
                </span>
                {venueLabelShort && (
                  <span className="inline-flex items-center gap-2">
                    <svg className="h-4 w-4 text-gold-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                    {venueLabelShort}
                  </span>
                )}
              </div>

              {/* Not on a night that is over: a cancelled night's page said 'Just Listed' under its own cancellation
                  notice (live, 1 November 2026; tests/unit/events/no-promise-badge-on-a-night-that-is-over.test.ts). */}
              {availabilityAndAccessOn && eventInventory && !nightIsOver && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <SocialProofBadge inventory={eventInventory} createdAt={event.created_at} />
                  {/* Honest social proof: real confirmed sales (total_sold,
                      paid only) drive a "N people going" pill, shown only at
                      or above the floor so a thin event never reads weak.
                      Engine 4 of the demand engine; no new query, ISR-safe. */}
                  <GoingProof totalSold={eventInventory.total_sold} />
                </div>
              )}

              <div className="mt-8 flex flex-wrap items-center gap-3">
                {eventBannerState === 'cancelled' || eventBannerState === 'past' || eventBannerState === 'archived' ? (
                  <Link
                    href="/events"
                    className="inline-flex min-h-11 items-center rounded-lg bg-gold-500 px-6 py-3 text-base font-semibold text-ink-900 shadow-[var(--shadow-card)] transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-card-hover)] hover:bg-gold-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-navy-950)]"
                  >
                    Browse upcoming events
                  </Link>
                ) : outsideBookingHref ? (
                  /* The outside night's one booking button: a plain anchor, it leaves the app (ExternalTicketsPanel's rule). */
                  <a
                    href={outsideBookingHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-booking-button
                    className="inline-flex min-h-11 items-center rounded-lg bg-gold-500 px-6 py-3 text-base font-semibold text-ink-900 shadow-[var(--shadow-card)] transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-card-hover)] hover:bg-gold-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-navy-950)]"
                  >
                    {ticketCtaLabel}
                  </a>
                ) : (
                  <GetTicketsCta className="inline-flex min-h-11 items-center rounded-lg bg-gold-500 px-6 py-3 text-base font-semibold text-ink-900 shadow-[var(--shadow-card)] transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-card-hover)] hover:bg-gold-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-navy-950)]">
                    {ticketCtaLabel}
                  </GetTicketsCta>
                )}
                {!eventBannerState && heroPriceLabel ? (
                  <span className="inline-flex items-center gap-2 text-sm text-white/80">
                    <span className="font-display font-bold text-gold-400">{heroPriceLabel}</span>
                  </span>
                ) : null}
                <SaveEventButton eventId={event.id} variant="dark" />
              </div>
              {/* Batch 11.0 - Trust signals at the purchase-decision
               *  moment, the 2026 contextual pattern. The legacy
               *  sitewide trust band was removed from the homepage in
               *  this batch; trust now lives at the moment that drives
               *  the conversion. */}
              {promises.trustSignals && heroSale.trustSignals ? <EventTrustSignals variant="dark" /> : null}
            </HeroWords>
          </div>
        </section>
        </EventSection>

        {/* Lawal's ruling of 27 October 2026, 08:33: a listing EventLinqs made from
            public information shows its licensed library shot until the host's own
            photo, and says so, here as on the walk-in page, so it is never read as
            the venue. */}
        {isLibraryPhoto(heroCover.cover_image_url) && (
          <p className="mx-auto max-w-7xl px-4 pt-2 text-xs text-ink-600 sm:px-6 lg:px-8">{LIBRARY_PHOTO_CREDIT}</p>
        )}
        {/* The venue's photograph, its credit linked to the file page and the licence (the project manager's 18:57): a
            licence credit, the one kind law 17 (d) keeps. */}
        {heroCover.image_credit && (
          <p className="mx-auto max-w-7xl px-4 pt-2 text-xs font-semibold text-ink-600 sm:px-6 lg:px-8">
            {heroCover.image_credit_file ? (
              <a href={heroCover.image_credit_file} rel="noopener nofollow" className="underline underline-offset-2">{heroCover.image_credit}</a>
            ) : (
              heroCover.image_credit
            )}
            {heroCover.image_credit_licence && (
              <>
                {' · '}
                <a href={heroCover.image_credit_licence} rel="noopener nofollow license" className="underline underline-offset-2">Licence</a>
              </>
            )}
          </p>
        )}
        {/* An archival cover says it is from a past one, in the register's own words, with no name (archivalNote). */}
        {coverNote && !isLibraryPhoto(heroCover.cover_image_url) && (
          <p className="mx-auto max-w-7xl px-4 pt-2 text-xs font-semibold text-ink-600 sm:px-6 lg:px-8">{coverNote}</p>
        )}

        {/* Event Media: the video (allowlisted embed, click-to-play facade so the
            cover raster stays the LCP) and the gallery (lazy, below the fold).
            Rendered directly below the hero per the Event Media Standard. */}
        {(hasVideo || gallery.length > 0) && (
          <Reveal as="section" className="bg-canvas pt-10 sm:pt-12">
            <div className="mx-auto max-w-7xl space-y-8 px-4 sm:px-6 lg:px-8">
              {hasVideo && videoProvider && event.video_url && (
                <EventVideo
                  embedUrl={event.video_url}
                  provider={videoProvider}
                  poster={media.image}
                  posterBlur={event.cover_image_blur ?? undefined}
                  title={event.title}
                />
              )}
              {gallery.length > 0 && (
                <div>
                  <SectionHeader eyebrow="Gallery" title="Event photos" size="sm" />
                  <div className="mt-5">
                    <EventGallery images={gallery} eventTitle={event.title} />
                  </div>
                </div>
              )}
            </div>
          </Reveal>
        )}

        {/* Content column + Ticket panel.
            UX2.3: this carried pt only. The two columns end at different points,
            so whichever ran longer closed straight into the dark footer with no
            terminal spacing at all. It now closes on the rhythm it opens on, and
            loading.tsx carries the identical class so hydration does not shift
            the page. */}
        <section className="bg-canvas pb-12 pt-12 sm:pb-16 sm:pt-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className={seatedActive ? 'space-y-10' : 'flex flex-col gap-10 lg:flex-row'}>
              <div className={seatedActive ? '' : 'flex-1 min-w-0'}>
                {event.is_age_restricted && (
                  <div className="mb-6 inline-flex items-center gap-2 rounded-full bg-warning/15 px-3 py-1.5 text-xs font-semibold text-ink-900">
                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                    </svg>
                    {event.age_restriction_min ?? 18}+ only
                  </div>
                )}

                {/* About. Tested against the STRIPPED text, not the raw column:
                    a description of nothing but markdown punctuation is truthy
                    and renders nothing, which would leave the heading standing
                    over an empty block (UX1.1). */}
                {(stripMarkdown(shownSummary(event.summary)) || stripMarkdown(event.description)) && (
                  <div>
                    <SectionHeader eyebrow="The details" title="About this event" />
                    {/* The lede is a single line, so it takes the strip
                        direction of the one prose rule (UX1.1). */}
                    {stripMarkdown(shownSummary(event.summary)) && (
                      <p className="mt-5 text-base leading-relaxed text-ink-600">
                        {stripMarkdown(shownSummary(event.summary))}
                      </p>
                    )}
                    {/* Organiser description is free-text from a plain textarea, not
                        sanitised HTML. It renders through OrganiserProse, which emits
                        REACT NODES and never an HTML string, so there is still no
                        dangerouslySetInnerHTML on this path and an organiser still
                        cannot inject stored XSS into the public event page. What
                        changed (UX1.1) is that the markdown people type by reflex now
                        renders as formatting instead of showing its asterisks. */}
                    <OrganiserProse
                      text={event.description}
                      className="type-measure mt-5 space-y-4 text-pretty text-base leading-relaxed text-ink-600"
                    />
                  </div>
                )}

                {/* When + Where. Reveal each discrete block (transform+opacity,
                    no reflow) so the sticky ticket panel is untouched. */}
                <EventSection name="facts">
                <Reveal as="div" className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
                  <div className="rounded-2xl border border-ink-200 bg-white p-5">
                    <p className="font-display text-xs font-semibold uppercase tracking-widest text-gold-700">
                      When
                    </p>
                    {/* Each fact once: the hero states the start; this card adds the end, the timezone and the calendar.
                        Only an end someone stated (src/lib/events/stated-end.ts): a listing night whose source gave a
                        start only shows none, never the midnight the occurrence run fills in. */}
                    {statedEnd(event) && (
                      <p className="mt-2 text-sm font-semibold text-ink-900">
                        Ends {formatDateTime(statedEnd(event)!, event.timezone)}
                      </p>
                    )}
                    <p className="mt-2 text-xs text-ink-400">Timezone: {event.timezone}</p>
                    {/*
                      ADD TO CALENDAR (close-out SEO5 step 2), in the WHEN card
                      because that is where a person has just read the date and
                      is deciding whether they are free.
                      
                      It existed only on the ORDER CONFIRMATION until today, which
                      is after payment, and the person who most needs it is the
                      one who has decided to go and has not bought yet.
                      
                      Hidden once the event is over or cancelled: a calendar entry
                      for a night that is not happening is worse than none, and
                      `eventBannerState` is the same signal that already suppresses
                      the ticket panel and the structured data.
                    */}
                    {!eventBannerState && (
                      <div className="mt-4">
                        <AddToCalendar
                          event={{
                            id: event.id,
                            title: event.title,
                            startDate: event.start_date,
                            endDate: statedEnd(event),
                            timezone: event.timezone ?? null,
                            location: [event.venue_name, event.venue_city].filter(Boolean).join(', ') || null,
                            url: `${baseUrl}/events/${event.slug}`,
                          }}
                        />
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl border border-ink-200 bg-white p-5">
                    <p className="font-display text-xs font-semibold uppercase tracking-widest text-gold-700">
                      Where
                    </p>
                    {event.event_type === 'virtual' ? (
                      <p className="mt-2 text-sm font-semibold text-ink-900">Online event</p>
                    ) : (
                      <>
                        {event.venue_name && (
                          <p className="mt-2 text-sm font-semibold text-ink-900">
                            {/* THE VENUE PROFILE HAD NO WAY IN FROM ITS OWN EVENTS.
                              * /venues/[handle] is public, indexable and built from
                              * the events held there, and a crawl on 8 September 2026
                              * found nothing on the platform linking to one
                              * (scripts/verify/internal-reachability.mjs, close-out
                              * C19.1). The event page is the natural parent: the
                              * venue name is already printed here, it just was not a
                              * link. venueSlugify is the same function the route
                              * resolves the handle with, so the two cannot drift. */}
                            <Link
                              href={`/venues/${venueSlugify(event.venue_name)}`}
                              className="underline decoration-ink-300 underline-offset-2 transition-colors hover:text-[var(--brand-accent-strong)] hover:decoration-[var(--brand-accent)]"
                            >
                              {/* Never the title again: an outdoor listing's venue named after the event shows its address. */}
                              {shownVenueName(event) ?? event.venue_name}
                            </Link>
                          </p>
                        )}
                        {streetAddress && <p className="mt-1 text-xs text-ink-600">{streetAddress}</p>}
                      </>
                    )}
                    {event.event_type === 'hybrid' && (
                      <p className="mt-2 inline-flex items-center rounded-full bg-gold-500/10 px-2 py-0.5 text-xs font-semibold text-gold-800">
                        In-person + online
                      </p>
                    )}
                    {/* The livestream's reach, stated before purchase. The link itself is
                      * never here: it is revealed to livestream ticket holders only. */}
                    {event.event_type !== 'in_person' && (
                      <p className="mt-2 text-xs text-ink-600">
                        {(event.stream_geo_allow ?? []).length > 0
                          ? `Livestream available to viewers in ${describeCountries(event.stream_geo_allow)}. The stream link is sent to livestream ticket holders.`
                          : 'The stream link is sent to livestream ticket holders after purchase.'}
                      </p>
                    )}
                  </div>
                </Reveal>
                </EventSection>

                {/* Know before you go: the practical answers in one card
                    (surpass edge B1; rows render only from known data). */}
                {surpassEdgesEnabled && (
                  <Reveal>
                    <KnowBeforeYouGo
                      qrTicket={promises.qrTicket}
                      ageMin={event.is_age_restricted ? (event.age_restriction_min ?? 18) : null}
                      hasAccessibleSeats={eventSeatFacts.some(
                        s => s.seat_type === 'accessible' || s.seat_type === 'companion'
                      )}
                    />
                  </Reveal>
                )}

                {/*
                  ACCESSIBILITY (close-out SEO5 step 4).

                  NOT behind `surpassEdgesEnabled`, and that is deliberate. The
                  card above it is a product experiment and can be switched off;
                  whether a wheelchair user can get into the room is not an
                  experiment, and a flag that hid it would hide it from the one
                  person who cannot work around its absence.

                  The event row is read with `EVENT_PAGE_SELECT`
                  (src/lib/events/event-detail-read.ts), which begins
                  with `*`, so these columns arrive here the moment the founder
                  applies docs/migrations-pending/20260914000002_accessibility_fields.sql
                  and are simply `undefined` until then. Undefined reads as "not
                  stated", which renders as nothing at all, so this line is safe
                  on both sides of that migration.
                */}
                {hasAccessibilityInfo(eventAccessibility) && (
                  <Reveal>
                    <AccessibilitySection info={eventAccessibility} subject="event" />
                  </Reveal>
                )}

                {/* The venue: the ONE section every event page draws (the map with its pin, then getting there with the
                    address and Get directions; src/components/events/event-page/event-venue-section.tsx). */}
                {event.event_type !== 'virtual' && (fullAddress || event.venue_name) && (
                  <Reveal as="div" className="mt-10">
                    <EventVenueSection event={event} heading={<SectionHeader eyebrow="Location" title="Venue" size="sm" />} addressStatedAbove />
                  </Reveal>
                )}

                {/* Organiser card. Guarded: when the organiser record did not
                    load (e.g. a sellable organiser excluded from the public
                    query), the whole card is skipped rather than crashing. */}
                {/* Broadcast Stage 3 (SPEC 4.2): the confirmed lineup. Each
                    name is a working link to the artist profile (Law 5). */}
                {lineup.length > 0 && (
                <Reveal as="div" className="mt-10">
                  <SectionHeader eyebrow="On the lineup" title="Performing" size="sm" />
                  <div className="mt-5 flex flex-wrap gap-2">
                    {lineup.map((artist) => (
                      <Link
                        key={artist.id}
                        href={`/artists/${artist.slug}`}
                        className="inline-flex h-11 items-center rounded-full border border-ink-200 bg-white px-4 text-sm font-semibold text-ink-900 transition-all hover:-translate-y-0.5 hover:border-[var(--brand-accent-strong)]"
                      >
                        {artist.name}
                      </Link>
                    ))}
                  </div>
                </Reveal>
                )}

                {/* REFUND POLICY, BEFORE PURCHASE.
                 *  A policy a buyer cannot read before paying is not a policy, it is a
                 *  surprise. Eventbrite, Humanitix and Ticketmaster all publish the
                 *  event policy on the event page, and the Australian Consumer Law
                 *  posture on unavoidable terms points the same way. The sentence
                 *  comes from the one policy module, so what is promised here is what
                 *  the refund path will actually do. */}
                {/* Only where EventLinqs issues the ticket (eventPagePromises): an outside night's refunds, fees and
                    window are its seller's, never ours to state. */}
                {promises.refundPolicy && (
                <Reveal as="div" className="mt-10">
                  <SectionHeader eyebrow="Before you book" title="Refund policy" size="sm" />
                  <div className="mt-5 rounded-2xl border border-ink-200 bg-white p-6">
                    <span className="inline-flex items-center rounded-full bg-ink-900 px-3 py-1 text-xs font-semibold text-gold-400">
                      {refundPolicyBadge(policyFromEvent(event), event.is_free ?? false)}
                    </span>
                    <p className="type-measure mt-3 text-pretty text-sm leading-relaxed text-ink-600">
                      {describeRefundPolicy(policyFromEvent(event), event.is_free ?? false)}
                    </p>
                  </div>
                </Reveal>
                )}

                {/* An EventLinqs listing names its host, never the listings organisation (ruling A of 23 October 2026,
                    src/lib/listings/shown-organiser.ts): this card linked /organisers/eventlinqs-listings, a 404, on every
                    curated night this page draws (window 5's finish pass, 29 October 2026, Law 5). */}
                <EventSection name="organiser">
                {event.organisation && shownOrganiser(event, event.organisation).slug !== null && (
                <Reveal as="div" className="mt-10">
                  <SectionHeader eyebrow="Organised by" title={event.organisation.name} size="sm" />
                  <CollaboratorsLine collaborators={collaborators} className="mt-2" />
                  {foundingBadge.isFounding ? (
                    <div className="mt-3">
                      <FoundingOrganiserBadge />
                    </div>
                  ) : null}
                  <div className="mt-5 rounded-2xl border border-ink-200 bg-white p-6">
                    <div className="flex flex-wrap items-start gap-4">
                      {/* THE CARD LINKS TO THE ORGANISER (close-out UX1, found
                          by driving the journey on 11 September 2026).
                          It named the organiser, drew their initials, clamped
                          their bio to three lines and led NOWHERE, while this
                          same page's JSON-LD told Google the organiser has a
                          profile at /organisers/<slug>. So the structured data
                          published a URL the page itself never linked to: the
                          organiser's own profile had no inbound link from the
                          one page a buyer reads, the full bio rendered there
                          was unreachable, and a card that reads as tappable did
                          nothing on a phone (Law 5, no dead-end tiles).
                          The Follow control stays a SIBLING, never nested, so
                          this is one link and one button rather than a button
                          inside an anchor. */}
                      <Link
                        href={`/organisers/${event.organisation.slug}`}
                        aria-label={`View profile: ${event.organisation.name}`}
                        className="group flex min-w-0 flex-1 items-start gap-4 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]"
                      >
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-ink-900 text-sm font-bold text-gold-400 transition-transform duration-200 ease-out group-hover:scale-[1.03]">
                          {event.organisation.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          {/* A three-line clamped teaser is a PLAIN-TEXT surface,
                              so it takes the strip direction of the one prose
                              rule (UX1.1). Rendering blocks here would defeat the
                              clamp, and leaving the text raw is what put
                              `**MKL Studios**` on production. */}
                          {stripMarkdown(event.organisation.description) && (
                            <p className="text-sm text-ink-600 line-clamp-3">
                              {stripMarkdown(event.organisation.description)}
                            </p>
                          )}
                          <span className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-[var(--brand-accent-strong)] transition-colors duration-200 group-hover:text-[var(--brand-accent-strong-hover)]">
                            View profile
                          </span>
                        </div>
                      </Link>
                      {/* Demand-graph follow: their next event lands in the
                          follower's feed and alerts the moment it goes live.
                          ONE control, deliberately ungated.
                          There used to be a second FollowButton here for the
                          same organiser, gated on broadcast_follow, from an
                          earlier stage. Two features landed on one card and
                          neither noticed the other, so turning broadcast_follow
                          on rendered TWO Follow buttons side by side for the
                          same organiser: measured, 1 control with the flag off
                          and 2 with it on. Invisible until the day somebody
                          flips the flag, which is the point at which nobody
                          would be looking for it. */}
                      <FollowButton type="organiser" id={event.organisation.id} className="shrink-0" />
                    </div>
                  </div>
                </Reveal>
                )}
                {/* FOLLOW THE HOST (car 57; Lawal, 7 November 06:57: every event shows Follow the host). A night EventLinqs
                    lists names its venue as its host, never the listings organisation (shown-organiser.ts), so exactly
                    where the organiser card is hidden, the venue's own card stands, in that card's design: one link to
                    the venue's page and Follow beside it, a sibling, never nested (Humanitix's host card:
                    C:\dev\EVIDENCE\EL-8NOV\follow-host\leaders-follow-host.md). A follow brings every night we list
                    there into the follower's feed. */}
                {event.organisation && shownOrganiser(event, event.organisation).slug === null && event.venue_id && event.venue_name && (
                <Reveal as="div" className="mt-10" data-host-card="venue">
                  {/* "The venue", never "Hosted by": EventLinqs holds the venue of a night it lists, not always who runs the
                      night (read on www 8 November 2026: Kyivska Perepichka is a community society's night at a hired
                      Wheeler Centre; Cosi is Geelong Repertory Theatre Company's at the Woodbin). */}
                  <SectionHeader eyebrow="The venue" title={shownVenueName(event) ?? event.venue_name} size="sm" />
                  <div className="mt-5 rounded-2xl border border-ink-200 bg-white p-6">
                    <div className="flex flex-wrap items-start gap-4">
                      <Link
                        href={`/venues/${venueSlugify(event.venue_name)}`}
                        aria-label={`View venue: ${shownVenueName(event) ?? event.venue_name}`}
                        className="group flex min-w-0 flex-1 items-start gap-4 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]"
                      >
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-ink-900 text-sm font-bold text-gold-400 transition-transform duration-200 ease-out group-hover:scale-[1.03]">
                          {(shownVenueName(event) ?? event.venue_name).slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-ink-600">Follow to see every night we list here in your feed.</p>
                          <span className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-[var(--brand-accent-strong)] transition-colors duration-200 group-hover:text-[var(--brand-accent-strong-hover)]">
                            View venue
                          </span>
                        </div>
                      </Link>
                      <FollowButton type="venue" id={event.venue_id} className="shrink-0" />
                    </div>
                  </div>
                </Reveal>
                )}
                </EventSection>

                {/* THE WEEKLY GUIDE ON THE EVENT PAGE (the PM's 11:58 of 21 November 2026, item 4, engine 2: the event page
                    had no subscribe point). The city guide's own block, one step (law 50 (a)), shown only where the
                    night's city has a weekly guide, below the night's facts and organiser so the page stays clean. */}
                {guideCity ? (
                  <section aria-label={`${guideCity}'s weekly guide`} data-event-subscribe className="mt-10 rounded-xl border border-ink-200 bg-[var(--surface-1)] p-5 sm:p-6">
                    <CityNewsletterCapture cityName={guideCity} tone="light" />
                  </section>
                ) : null}

                {/* Tags - events.tags is jsonb in the live schema; narrow
                    Json -> string[] before iterating. */}
                {(() => {
                  const tags = jsonAsStringArray(event.tags)
                  return tags.length > 0 && (
                  <div className="mt-8 flex flex-wrap gap-2">
                    {tags.map(tag => (
                      <Link
                        key={tag}
                        href={`/events?q=${encodeURIComponent(tag)}`}
                        className="inline-flex min-h-11 items-center rounded-full border border-ink-200 bg-white px-3 text-xs text-ink-600 transition-colors hover:border-gold-400 hover:text-[var(--brand-accent-strong)]"
                      >
                        #{tag}
                      </Link>
                    ))}
                  </div>
                  )
                })()}

                {/* Share - WhatsApp first per Batch 8.1 brief (community events
                 *  spread through WhatsApp more than any other channel in the
                 *  EventLinqs target communities). */}
                <div className="mt-8">
                  <p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-ink-500">
                    Share this event
                  </p>
                  <EventShareBar
                    eventTitle={event.title}
                    eventDate={shortDate}
                    eventSlug={event.slug}
                    eventUrl={`${baseUrl}/events/${event.slug}`}
                    variant="light"
                  />
                </div>
              </div>

              {/* Ticket panel */}
              <div
                id="tickets"
                className={`w-full shrink-0 ${seatedActive ? '' : 'lg:w-[360px]'}`}
              >
                {eventBannerState === 'past' ? (
                  /*
                   * An event that is over offers nothing to buy, here or
                   * elsewhere: no tier picker, no seats, no outbound ticket link.
                   * The database refuses a reservation for it as well
                   * (create_reservation, 20261023000001).
                   */
                  <TicketsEnded />
                ) : externallyTicketed && event.external_ticket_url ? (
                  /*
                   * FIRST branch, ahead of seating, sold-out and everything
                   * else. An externally ticketed event has no inventory here, so
                   * none of the states below can apply to it: there are no seats
                   * to choose, nothing to sell out of, and no sale to block.
                   */
                  <ExternalTicketsPanel
                    destinationUrl={ticketPanel?.button?.href ?? outboundHref(event.slug, event.external_ticket_url)}
                    // The seller's own name where it is known, never its web address (the PM's 03:14 of 21 November 2026).
                    host={ticketPanel?.button ? (ticketPanel.button.seller ?? ticketPanel.button.host) : (sellerName(event.external_ticket_url) ?? externalTicketHost)}
                    // The checklist's E4: "View tickets at Humanitix", the site named where it can be.
                    label={ticketPanel?.button?.label ?? ticketButtonLabel(event.external_ticket_url)}
                    price={ticketPanel?.button?.price ?? null}
                    also={ticketPanel?.also ?? []}
                    soldOut={ticketPanel?.soldOut ?? null}
                    bookingInHero={outsideBookingHref !== null}
                    // A free night taking registrations on its own site is told as registration, never tickets sold.
                    registration={ctaFor(ctaInput).registrationRequired === true}
                  />
                ) : seatedActive ? (
                  <div className="space-y-6">
                    <div className="rounded-2xl border border-ink-200 bg-white p-6 shadow-[var(--shadow-card)]">
                      <SectionHeader eyebrow="Seating" title="Choose your seats" size="sm" className="mb-5" />
                      {isTicketingSuspended ? (
                        <p className="rounded-lg bg-warning/10 px-4 py-3 text-sm text-ink-900">
                          Ticketing is temporarily paused for this event.
                        </p>
                      ) : saleBlocked ? (
                        <TicketsNotOnSale embedded />
                      ) : (
                        <SeatSelectorLazy
                          eventId={event.id}
                          sections={eventSections}
                          areas={eventAreas}
                          decor={eventDecor}
                          tiers={allTiers
                            .filter(t => seatBoundTierIds.has(t.id))
                            .map(t => ({
                              id: t.id,
                              name: t.name,
                              price_cents: resolvePrice(t),
                              min_per_order: t.min_per_order ?? 1,
                            }))}
                          defaultPriceCents={defaultPriceCents}
                          currency={allTiers[0]?.currency ?? 'AUD'}
                          maxPerOrder={allTiers[0]?.max_per_order ?? 10}
                          tierPriceCentsMap={tierPriceCentsMap}
                          sectionViews={sectionViews}
                        />
                      )}
                    </div>

                    {/* Mixed events: tiers with no seats (standing zones, GA
                        balconies) sell through the standard panel beside the
                        chart. Seat-bound tiers never appear here. */}
                    {gaTiersAlongsideSeats.length > 0 && !saleBlocked && !isTicketingSuspended && (
                      <div className="rounded-2xl border border-ink-200 bg-white p-6 shadow-[var(--shadow-card)] lg:max-w-md">
                        <SectionHeader eyebrow="No seat needed" title="General admission" size="sm" className="mb-5" />
                        <TicketPanelClient
                          eventId={event.id}
                          eventCreatedAt={event.created_at}
                          eventTimezone={event.timezone ?? null}
                          allTiers={gaTiersAlongsideSeats}
                          addons={event.event_addons ?? []}
                          isTicketingSuspended={isTicketingSuspended}
                          defaultCurrency="AUD"
                          waitlistEnabled={event.waitlist_enabled ?? false}
                          squadBookingEnabled={event.squad_booking_enabled ?? false}
                          tierInventory={tierInventory}
                          showAvailability={availabilityAndAccessOn}
                          saleBlocked={saleBlocked}
                          saleRefusalReason={saleRefusalReason}
                          feeRates={feeRates}
                          feePassType={eventFeePassType}
                          discoveryConsentSlot={discoveryConsentSlot}
                        />
                      </div>
                    )}
                    <PriceHistoryPanel histories={priceHistories} timezone={event.timezone ?? null} />
                  </div>
                ) : isSoldOut && !saleBlocked ? (
                  <div className="sticky top-20 space-y-5">
                    <EventSoldOut
                      event={{ id: event.id, slug: event.slug, title: event.title }}
                      primaryTierId={allTiers[0]?.id ?? null}
                      relatedEvents={[]}
                    />
                    {/* A sold out ticket's price history still tells the truth
                        about what it cost, and when. */}
                    <PriceHistoryPanel histories={priceHistories} timezone={event.timezone ?? null} />
                  </div>
                ) : (
                  <div className="sticky top-20 space-y-5">
                    <div className="rounded-2xl border border-ink-200 bg-white p-6 shadow-[var(--shadow-card)]">
                      <SectionHeader eyebrow="Get in" title="Tickets" size="sm" className="mb-5" />

                      {event.has_reserved_seating && organiserAssigns && (
                        <p className="mb-4 rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600">
                          This is a seated event. The organiser allocates your seat after purchase
                          and it appears on your ticket automatically.
                        </p>
                      )}

                      <TicketPanelClient
                        eventId={event.id}
                        eventCreatedAt={event.created_at}
                        eventTimezone={event.timezone ?? null}
                        allTiers={enrichedAllTiers}
                        addons={event.event_addons ?? []}
                        isTicketingSuspended={isTicketingSuspended}
                        defaultCurrency="AUD"
                        waitlistEnabled={event.waitlist_enabled ?? false}
                        squadBookingEnabled={event.squad_booking_enabled ?? false}
                        tierInventory={tierInventory}
                        showAvailability={availabilityAndAccessOn}
                        saleBlocked={saleBlocked}
                        saleRefusalReason={saleRefusalReason}
                        feeRates={feeRates}
                        feePassType={eventFeePassType}
                        discoveryConsentSlot={discoveryConsentSlot}
                      />
                    </div>

                    {/* How the price has moved, under the tickets it describes
                        (Scope v5 3.3). Renders nothing for an event with no
                        recorded history. */}
                    <PriceHistoryPanel histories={priceHistories} timezone={event.timezone ?? null} />

                    {/* The acquisition loop at the decision point: the share
                        card rides with the sticky panel so the ticket column
                        never runs empty on a long page (desktop), and every
                        share link is attributed (share-a-ticket). */}
                    <div className="hidden rounded-2xl border border-gold-500/30 bg-white p-6 shadow-[var(--shadow-card)] lg:block">
                      <p className="font-display text-xs font-semibold uppercase tracking-widest text-gold-700">
                        Bring your people
                      </p>
                      <p className="mt-2 text-sm text-ink-600">
                        Nights out are better booked together. Send this to the group chat.
                      </p>
                      <div className="mt-4">
                        <EventShareBar
                          eventTitle={event.title}
                          eventDate={shortDate}
                          eventUrl={`${baseUrl}/events/${event.slug}`}
                          variant="light"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Founder ruling 2026-07-25: the event page sells THIS event alone.
            No cross-promotion of any other event renders here; discovery
            lives on the city and browse pages only. */}
        <ReportListingLink
          slug={event.slug}
          listingSource={event.listing_source}
          claimable={claimLineShown}
        />
      </main>

      <SiteFooter />
    </div>
  )
}
