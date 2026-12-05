import { EventlinqsLogo } from '@/components/ui/eventlinqs-logo'
import { FirstNationsFlags } from '@/components/features/home/first-nations-flags'
import { FooterAccordion } from '@/components/layout/footer-accordion'
import { PLATFORM_TIME_ZONE } from '@/lib/dates/event-time'
import { BRAND_STRAPLINE } from '@/lib/brand/positioning'
import { withSignupSource } from '@/lib/organisers/signup-source'
import { PLATFORM_ENTITY } from '@/lib/legal/platform-entity'
import { contactAddress, contactMailto } from '@/lib/email/sender'
import { SHOWN_PROFILES, type SocialLabel } from '@/lib/brand/social-profiles'

/**
 * SiteFooter v4 (Batch 5.5) - 4-column desktop, 2-column mobile, ~50%
 * shorter vertical than v3.
 *
 * Mobile (<768px): 2-col grid of 4 accordions, brand strip above,
 * compact sub-footer below.
 * Desktop (768px+): horizontal brand strip on top, 4-col link grid,
 * compact sub-footer.
 *
 * Link sets simplified to founder spec: Discover (6), Communities (top 6
 * marketed-rhythm + All communities), For organisers (4), Company (4).
 *
 * Background: ink-950. Sentence-case heads. Australian English. No
 * em-dashes, no exclamation marks.
 */

// Exported so tests/unit/footer-links.test.ts can assert every /events?…
// href the footer emits is recognised by the parser at
// src/lib/events/search-params.ts. Adding a new link with a wrong param
// name (e.g. `?free=1`, `?when=this-week`) will fail that test.
export const DISCOVER = [
  { label: 'Browse all events', href: '/events' },
  // "By city" and "By community" go to the dedicated index pages, not to
  // an /events view mode - the parser only recognises view=grid|map.
  { label: 'By city',           href: '/cities' },
  { label: 'By community',        href: '/communities' },
  // Preset values come from PRESETS in search-params.ts:
  //   7d = next 7 days, weekend = upcoming weekend, free = preset=free.
  { label: 'This week',         href: '/events?preset=7d' },
  // The weekend is the one preset with a real page of its own (close-out AQ3).
  // A footer link is a crawlable link, and pointing it at a query string that
  // self-canonicalises to /events spent it on a page that already has one.
  { label: 'This weekend',      href: '/this-weekend' },
  { label: 'Free events',       href: '/events?preset=free' },
  // The email alerts sign up (the CONTROLLER's 22:06 of 4 November 2026): the one real sign up, with its versioned
  // consent, Resend confirmation and one click unsubscribe (src/app/waitlist).
  { label: 'Email alerts',      href: '/waitlist' },
  // The newsletter's own page, THE WEEK and THE WEEKEND per city (law 45). Nothing on the site linked to it, so a page
  // we want ranked was an orphan: the security release's drives, run 47469963231, "/newsletter is classed always ...
  // and NOTHING on the crawled site links to it". The brief's section 7 places a signup on every high intent page.
  { label: 'Newsletter',        href: '/newsletter' },
]

export const COMMUNITIES = [
  { label: 'First Nations',  href: '/community/aboriginal-torres-strait-islander' },
  { label: 'African',        href: '/community/african' },
  { label: 'Caribbean',      href: '/community/caribbean' },
  { label: 'Indian',         href: '/community/indian' },
  { label: 'Latin American', href: '/community/latin-american' },
  { label: 'Italian',        href: '/community/italian' },
  { label: 'All communities',   href: '/communities' },
]

/**
 * THE FOOTER'S OWN SOURCE, close-out OL1 and AN1.
 *
 * Found by driving /organisers: three buttons on the page carried
 * src=organisers and the footer's "Sell tickets" carried nothing, on every page
 * of the platform. A signup through it is a signup nobody can attribute, and it
 * is invisible, because the link works perfectly. The footer's source is
 * `footer` rather than `organisers` because this link appears everywhere, and
 * saying "the organiser page sent them" when the homepage did would be worse
 * than saying nothing.
 */
export const FOR_ORGANISERS = [
  // One door (Lawal's 16:13 of 8 November 2026): selling or listing, chosen at /start.
  { label: 'Sell tickets',        href: withSignupSource('/start', 'footer') },
  { label: 'Pricing',             href: '/pricing' },
  // Close-out FT1. The free forecast tool, in the footer because FT1 asks for
  // it to be reachable from here and because a page nothing links to is a page
  // Google cannot reach either (the lesson C19's reachability crawl taught).
  { label: 'Event forecast',      href: '/forecast' },
  // Close-out OL1: named "Organisers", because that is the page every outreach
  // message sends a stranger to and "Organiser guide" reads as help content
  // rather than as the page itself. The header already links to it, as
  // "Event Organisers", which is the founder's own wording from the launch
  // blocker list and is not touched here.
  { label: 'Organisers',          href: '/organisers' },
  { label: 'Step-by-step guides', href: '/guides' },
  { label: 'Help centre',         href: '/help/selling-tickets' },
]

export const COMPANY = [
  { label: 'About',     href: '/about' },
  { label: 'Careers',   href: '/careers' },
  { label: 'Press',     href: '/press' },
  { label: 'Contact',   href: '/contact' },
]

export const LEGAL = [
  { label: 'Terms',                href: '/legal/terms' },
  { label: 'Privacy',              href: '/legal/privacy' },
  { label: 'Refund policy',        href: '/legal/refunds' },
  { label: 'Organiser agreement',  href: '/legal/organiser-terms' },
  { label: 'Cookie policy',        href: '/legal/cookies' },
  { label: 'Accessibility',        href: '/legal/accessibility' },
]

function InstagramIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
    </svg>
  )
}

function TikTokIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V8.69a8.18 8.18 0 004.79 1.52V6.75a4.85 4.85 0 01-1.02-.06z" />
    </svg>
  )
}

function XIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.748l7.73-8.835L1.254 2.25H8.08l4.253 5.622 5.911-5.622zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  )
}

function LinkedInIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
    </svg>
  )
}

function FacebookIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
    </svg>
  )
}

interface FooterColumnProps {
  title: string
  links: { label: string; href: string }[]
}

function DesktopColumn({ title, links }: FooterColumnProps) {
  return (
    <div>
      <p className="chrome-footer-title">{title}</p>
      <ul className="mt-3 space-y-2">
        {links.map(link => (
          <li key={link.href}>
            <a href={link.href} className="chrome-footer-link">
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

function SocialRow() {
  // The URLs come from src/lib/brand/social-profiles.ts, the one list, which the
  // contact page and the Organization structured-data block also read. They were
  // typed here and typed again on the contact page, and the two disagreed.
  const icons: Record<SocialLabel, React.ReactNode> = {
    Instagram: <InstagramIcon />,
    TikTok: <TikTokIcon />,
    X: <XIcon />,
    LinkedIn: <LinkedInIcon />,
    Facebook: <FacebookIcon />,
  }
  // Only accounts that are ours (SHOWN_PROFILES; the PM's 17:42 of 19 November 2026).
  const items = SHOWN_PROFILES.map(p => ({ label: p.label, href: p.href, icon: icons[p.label] }))
  return (
    <div className="flex items-center gap-4">
      {items.map(it => (
        <a
          key={it.label}
          href={it.href}
          aria-label={`EventLinqs on ${it.label}`}
          className="chrome-footer-social"
        >
          {it.icon}
        </a>
      ))}
    </div>
  )
}

// The footer renders this TWICE, once in the desktop strip and once in the
// mobile sub-footer, so a hardcoded id shipped a duplicate on every page of the
// platform. The id is passed in by each call site instead.
function LanguagePicker({ id }: { id: string }) {
  return (
    <label className="flex min-h-11 items-center gap-2 text-xs text-white/60">
      <span className="sr-only">Language</span>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <path d="M2 12h20" />
        <path d="M12 2a15 15 0 010 20M12 2a15 15 0 000 20" />
      </svg>
      <select
        id={id}
        name="language"
        defaultValue="en-AU"
        className="h-11 bg-transparent text-xs text-white/70 outline-none focus:text-white"
        aria-label="Language"
      >
        <option value="en-AU" className="bg-ink-950">English (AU)</option>
      </select>
    </label>
  )
}

export function SiteFooter() {
  // getFullYear() reads the RUNTIME zone, so for a few hours either side of
  // New Year the server and the browser disagreed on the year in the footer of
  // every page on the platform.
  const year = new Intl.DateTimeFormat('en-AU', {
    year: 'numeric',
    timeZone: PLATFORM_TIME_ZONE,
  }).format(new Date())

  return (
    /*
     * THE FOOTER PAINTS THE STRIP THE MOBILE NAV RESERVES.
     *
     * THE DEFECT, measured on every page at 390: 64px of page background sat
     * BELOW the dark footer, so the platform ended on a pale band under a
     * full-bleed dark block. It read as a mistake because it was one.
     *
     * THE CAUSE was correct intent in the wrong place. MobileBottomNav is
     * `fixed bottom-0 h-16 md:hidden`, and src/app/layout.tsx reserves its
     * height with `pb-16 md:pb-0` on the wrapper that contains EVERYTHING,
     * the footer included. Padding sits outside its child, so the reserved
     * strip could only ever show the page background.
     *
     * THE FIX, and why it is shaped like this rather than moving the padding.
     * `-mb-16 pb-16` pulls the footer down over the reserved strip by exactly
     * the nav height and gives that height back as its own padding. The
     * document height is UNCHANGED, so nothing below or after it moves, and no
     * other surface is touched. Moving the clearance out of the root wrapper
     * instead would have meant adding it to seven separate shells and betting
     * that no surface with neither a footer nor one of those shells lost its
     * clearance in the process. This cannot lose it anywhere.
     *
     * The last footer row keeps its 64px of air above the nav, so the ABN line
     * is never sitting under the tab bar. Above `md` both classes are zero and
     * the footer is exactly what it was.
     *
     * A page's own bar above the tab bar (venue, organiser, city: 60px at
     * bottom-16) adds its height through --el-foot-bar while it is mounted
     * (foot-bar-clearance.ts), so the ABN line clears both bars (round 2,
     * item 8). Where no such bar exists the variable is unset and this is 4rem.
     */
    <footer
      className="-mb-16 bg-[var(--color-ink-900)] pb-[calc(4rem+var(--el-foot-bar,0px))] text-white md:mb-0 md:pb-0"
      aria-label="Site footer"
    >
      <div className="mx-auto max-w-7xl px-4 pt-10 pb-6 sm:px-6 sm:pt-12 lg:px-8">

        {/* Desktop: brand strip + 4-col link grid */}
        <div className="hidden md:block">
          <div className="flex flex-wrap items-center justify-between gap-6 border-b border-white/10 pb-6">
            <div className="flex items-center gap-5">
              <EventlinqsLogo size="md" variant="inverted" />
              <p className="max-w-xs text-pretty text-sm leading-6 text-white/70">
                {BRAND_STRAPLINE}
              </p>
            </div>
            <div className="flex items-center gap-6">
              <SocialRow />
              <LanguagePicker id="footer-language-desktop" />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-x-8 gap-y-6 pt-8">
            <DesktopColumn title="Discover"       links={DISCOVER} />
            <DesktopColumn title="Communities"    links={COMMUNITIES} />
            <DesktopColumn title="For organisers" links={FOR_ORGANISERS} />
            <DesktopColumn title="Company"        links={COMPANY} />
          </div>
        </div>

        {/* Mobile: brand strip + 2-col accordion grid */}
        <div className="md:hidden">
          {/*
           * STACKED BELOW 640, side by side above it (close-out UX6.2, driven
           * 10 September 2026). Five 44px social targets plus their four 16px
           * gaps are 284px, and the logo is 113px: side by side inside px-4 that
           * needs 413px and a 390 viewport offers 358. The row overflowed by
           * 51px, and because html/body carry `overflow-x: clip` there was no
           * horizontal scroll, so the last two links were clipped and
           * unreachable on every mobile page of the platform, checkout included.
           * Shrinking the targets was not an option: 44px is the floor.
           */}
          <div className="flex flex-col items-start gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-center sm:justify-between">
            <EventlinqsLogo size="md" variant="inverted" />
            <SocialRow />
          </div>

          {/* Full-width STACKED accordions, one per row, each independent.
              No 2-col grid: a grid row stretches to its tallest cell and drags
              the neighbour column down when one expands (the coupling bug).
              Stacked blocks move only the content below an expanded section. */}
          <div className="pt-2">
            <FooterAccordion title="Discover"       links={DISCOVER} />
            <FooterAccordion title="Communities"    links={COMMUNITIES} />
            <FooterAccordion title="For organisers" links={FOR_ORGANISERS} />
            <FooterAccordion title="Company"        links={COMPANY} />
          </div>

          <div className="mt-4 border-t border-white/10 pt-4">
            <LanguagePicker id="footer-language-mobile" />
          </div>
        </div>
      </div>

      {/* First Nations acknowledgement.
       *  Per docs/M5-DESIGN-SPEC.md "What EventLinqs has that no competitor
       *  has": "Aboriginal and Torres Strait Islander Flag SVG in footer
       *  + first position in heritage filtering". Both flags are placed
       *  at first position with attribution carried in their inline SVG
       *  <title> elements. Acknowledgement copy follows the standard
       *  Reconciliation Australia template; refresh on community review. */}
      <div className="border-t border-white/10">
        <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
            {/* Light wrapper so the flags remain legible against the
             *  ink-950 footer background (the Aboriginal flag's black
             *  top half would otherwise blend with the surface). */}
            <span className="inline-flex items-center rounded-lg border border-white/10 bg-white/5 px-2 py-1.5">
              <FirstNationsFlags />
            </span>
            {/* type-measure: 52ch, about 72 characters of Manrope (C14.12). max-w-3xl ran the
                acknowledgement to 103 characters a line at 1440. */}
            <p className="type-measure text-pretty text-xs leading-relaxed text-white/70 sm:text-sm">
              EventLinqs acknowledges the Traditional Custodians of Country
              throughout Australia and recognises their continuing connection
              to land, waters, and community. We pay our respects to Elders
              past and present.
            </p>
          </div>
        </div>
      </div>

      {/* Sub-footer: legal + trust + ABN + copyright */}
      <div className="border-t border-white/10">
        <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8">

          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <ul className="flex flex-wrap items-center gap-x-5 gap-y-1">
              {LEGAL.map(link => (
                <li key={link.href}>
                  <a href={link.href} className="chrome-footer-legal">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-3 flex flex-col gap-1 text-xs text-white/50 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3">
            <span>ABN {PLATFORM_ENTITY.abnFormatted}</span>
            <span aria-hidden className="hidden sm:inline">·</span>
            <span>{PLATFORM_ENTITY.locality.replace(/\.$/, '')}</span>
            <span aria-hidden className="hidden sm:inline">·</span>
            <a href={contactMailto('hello')} className="inline-flex min-h-11 items-center transition-colors hover:text-white/80">
              {contactAddress('hello')}
            </a>
            <span aria-hidden className="hidden sm:inline">·</span>
            <span>© {year} EventLinqs</span>
          </div>
        </div>
      </div>

    </footer>
  )
}
