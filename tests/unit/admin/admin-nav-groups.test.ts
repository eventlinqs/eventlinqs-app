import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { activeHref, ADMIN_NAV, ADMIN_NAV_GROUPS, filterNav, filterNavGroups } from '@/components/admin/admin-nav'

/*
 * ONE NAVIGATION BY BUSINESS AREA (the founder directive of 5 December 2026, section 6, which by law 56 supersedes the
 * eight groups of his 15 November 2026, 20:52 ruling: "Organise the administration system into coherent functional
 * areas based on actual EventLinqs responsibilities"). Every admin page sits in exactly one group, no page the old list
 * held is lost, every link answers a page that exists, and the page you are on is marked.
 */

describe('the admin navigation by business area', () => {
  it("holds the directive's areas in order", () => {
    expect(ADMIN_NAV_GROUPS.map((g) => g.label)).toEqual([
      'Overview',
      'Marketing',
      'Email and outreach',
      'Events',
      'Organisers',
      'Ticketing and money',
      'Audience',
      'Automation',
      'Analytics',
      'Settings',
    ])
  })

  it('places every page once: the 40 of the 15 November list and its additions, the operations calendar, the scheduled jobs and the business inbox (5 December 2026)', () => {
    const hrefs = ADMIN_NAV.map((i) => i.href)
    expect(new Set(hrefs).size).toBe(hrefs.length)
    expect(hrefs.length).toBe(43)
    const before = [
      '/admin/today', '/admin', '/admin/growth', '/admin/comms', '/admin/health', '/admin/events', '/admin/submissions', '/admin/collected', '/admin/venues/photos',
      '/admin/organisers', '/admin/kyc', '/admin/partners', '/admin/users', '/admin/acquisition', '/admin/page-checks', '/admin/campaigns', '/admin/eligibility',
      '/admin/matches', '/admin/opportunity', '/admin/network', '/admin/audience', '/admin/social', '/admin/roundup', '/admin/traffic', '/admin/attribution',
      '/admin/automation', '/admin/engine', '/admin/flags', '/admin/orders', '/admin/orders/unfulfilled', '/admin/refunds', '/admin/disputes', '/admin/payouts',
      '/admin/pricing', '/admin/promotions', '/admin/analytics', '/admin/venues', '/admin/staff', '/admin/marketplace', '/admin/audit',
    ]
    expect(before).toHaveLength(40)
    for (const h of [...before, '/admin/calendar', '/admin/automation/jobs', '/admin/accounts']) expect(hrefs, h).toContain(h)
  })

  it('every link answers a page in the app', () => {
    for (const { href } of ADMIN_NAV) {
      const rel = href === '/admin' ? '' : href.replace(/^\/admin\//, '')
      const page = join(process.cwd(), 'src/app/admin/(authed)', rel, 'page.tsx')
      expect(existsSync(page), href).toBe(true)
    }
  })

  it('shows a viewer only what they may open, and leaves an empty group out', () => {
    const groups = filterNavGroups(['admin.dashboard.view'])
    expect(groups.map((g) => g.label)).toEqual(['Overview', 'Automation'])
    expect(groups.flatMap((g) => g.items).map((i) => i.href)).toEqual([
      '/admin/today',
      '/admin/calendar',
      '/admin',
      '/admin/automation/jobs',
      '/admin/automation',
      '/admin/engine',
      '/admin/health',
    ])
    expect(filterNav(['admin.dashboard.view']).length).toBe(7)
  })

  it('marks the page you are on, the deepest match winning', () => {
    const links = ADMIN_NAV.map(({ label, href }) => ({ label, href }))
    expect(activeHref('/admin/orders/unfulfilled', links)).toBe('/admin/orders/unfulfilled')
    expect(activeHref('/admin/orders/123', links)).toBe('/admin/orders')
    expect(activeHref('/admin', links)).toBe('/admin')
    expect(activeHref('/admin/automation', links)).toBe('/admin/automation')
    expect(activeHref('/admin/automation/jobs/social-publish', links)).toBe('/admin/automation/jobs')
    expect(activeHref('/admin/calendar', links)).toBe('/admin/calendar')
    expect(activeHref('/admin/venues/photos', links)).toBe('/admin/venues/photos')
  })
})
