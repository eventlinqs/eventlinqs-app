import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { activeHref, activeSection, ADMIN_NAV, ADMIN_NAV_GROUPS, filterNav, filterNavGroups } from '@/components/admin/admin-nav'

/*
 * ONE NAVIGATION BY SECTION (Lawal, 5 December 2026, 20:53, section 2: "Today, Calendar, Events, Organisers, Marketing,
 * Communications, Ticketing and finance, Analytics, Automation, Decisions and Settings", each opening a short list of
 * its pages; it replaces his eight workflow groups of 15 November 2026, item 2). Every admin page sits in exactly one
 * section, every link answers a page that exists, and the page and section you are on are marked.
 */

describe("the admin navigation in Lawal's eleven sections", () => {
  it('holds the eleven sections in his order', () => {
    expect(ADMIN_NAV_GROUPS.map((g) => g.label)).toEqual([
      'Today', 'Calendar', 'Events', 'Organisers', 'Marketing', 'Communications', 'Ticketing and finance', 'Analytics', 'Automation', 'Decisions', 'Settings',
    ])
  })

  it('places every page once: the 40 links of 6 December 2026, the five pages they missed, and the six the rebuild made', () => {
    const hrefs = ADMIN_NAV.map((i) => i.href)
    expect(new Set(hrefs).size).toBe(hrefs.length)
    expect(hrefs.length).toBe(49)
    for (const h of [
      '/admin/automation', '/admin/engine', '/admin/today', '/admin', '/admin/submissions', '/admin/social', '/admin/acquisition', '/admin/payouts', '/admin/audit', '/admin/comms', '/admin/page-checks',
      // On no link before 6 December 2026 (EL-ADMIN-PROMPT-6DEC.md item 4: "none lost").
      '/admin/notifications', '/admin/growth/social-report', '/admin/venues/google-photos',
      // Made by the rebuild: the calendar, the decisions, and the four pages Today's long sections moved to.
      '/admin/calendar', '/admin/decisions', '/admin/outreach', '/admin/social/week', '/admin/plan', '/admin/figures',
    ]) {
      expect(hrefs).toContain(h)
    }
  })

  it('every link answers a page in the app', () => {
    for (const { href } of ADMIN_NAV) {
      const rel = href === '/admin' ? '' : href.replace(/^\/admin\//, '')
      const page = join(process.cwd(), 'src/app/admin/(authed)', rel, 'page.tsx')
      expect(existsSync(page), href).toBe(true)
    }
  })

  it('shows a viewer only what they may open, and leaves an empty section out', () => {
    const groups = filterNavGroups(['admin.dashboard.view'])
    expect(groups.map((g) => g.label)).toEqual(['Today', 'Calendar', 'Communications', 'Analytics', 'Automation', 'Decisions'])
    expect(groups.flatMap((g) => g.items).map((i) => i.href)).toEqual([
      '/admin/today', '/admin', '/admin/health', '/admin/calendar', '/admin/notifications', '/admin/plan', '/admin/figures', '/admin/automation', '/admin/engine', '/admin/decisions',
    ])
    expect(filterNav(['admin.dashboard.view']).length).toBe(10)
  })

  it('marks the page you are on, the deepest match winning', () => {
    const links = ADMIN_NAV.map(({ label, href }) => ({ label, href }))
    expect(activeHref('/admin/orders/unfulfilled', links)).toBe('/admin/orders/unfulfilled')
    expect(activeHref('/admin/orders/123', links)).toBe('/admin/orders')
    expect(activeHref('/admin', links)).toBe('/admin')
    expect(activeHref('/admin/automation', links)).toBe('/admin/automation')
    expect(activeHref('/admin/venues/photos', links)).toBe('/admin/venues/photos')
    expect(activeHref('/admin/social/week', links)).toBe('/admin/social/week')
  })

  it('marks the section you are in, a record page and a page off the list included', () => {
    const groups = filterNavGroups([...new Set(ADMIN_NAV.map((i) => i.capability))])
    expect(activeSection('/admin/orders/123', groups)).toBe('finance')
    expect(activeSection('/admin/venues/photos', groups)).toBe('events')
    expect(activeSection('/admin/crm/organisers/abc', groups)).toBe('organisers')
    expect(activeSection('/admin/search', groups)).toBe('today')
    expect(activeSection('/admin/decisions', groups)).toBe('decisions')
  })
})
