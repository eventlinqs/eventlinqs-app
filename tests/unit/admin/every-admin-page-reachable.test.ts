import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { ADMIN_NAV, ADMIN_NAV_GROUPS, matchPages, filterNavGroups } from '@/components/admin/admin-nav'

/*
 * NONE LOST (EL-ADMIN-PROMPT-6DEC.md item 4, on Lawal's 15:56 of 6 December 2026: "every one of today's 41 pages kept
 * and reachable, none lost (a test lists all 41 routes and fails if any is unreachable)"). This walks the app's admin
 * folder for every page there is, so a page added later without a place in the navigation fails here too:
 * - every page without a [param] is a link in the navigation, or is named below with the link that reaches it, and
 *   that link is read from its source;
 * - every page with a [param] is a record page whose list is in the navigation;
 * - Ctrl K search finds every navigation page by its name.
 */
const ROOT = join(process.cwd(), 'src/app/admin/(authed)')

function pages(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...pages(p))
    else if (name === 'page.tsx') out.push(p)
  }
  return out
}

const routes = pages(ROOT).map((p) => {
  const rel = relative(ROOT, p).replace(/\\/g, '/').replace(/\/?page\.tsx$/, '')
  return rel === '' ? '/admin' : `/admin/${rel}`
})

/** The pages reached other than by the navigation, each with the file whose link reaches it. */
const REACHED_ELSEWHERE: Record<string, { from: string; link: string }> = {
  '/admin/search': { from: 'src/components/admin/admin-topbar.tsx', link: 'action="/admin/search"' },
  '/admin/enrol-2fa': { from: 'src/lib/admin/auth.ts', link: '/admin/enrol-2fa' },
}

/** The list page each record page is opened from. */
function parentOf(route: string): string {
  return route.slice(0, route.indexOf('/['))
}

describe('every admin page is reachable, none lost', () => {
  it('finds the pages the console had on 6 December 2026 and more, never fewer', () => {
    // 54 page files on main at 8f809268b (46 without a parameter), plus Calendar, Decisions and the four pages Today's
    // long sections moved to.
    expect(routes.length).toBeGreaterThanOrEqual(60)
  })

  it('every page without a parameter is in the navigation or reached by a named link', () => {
    const nav = new Set(ADMIN_NAV.map((i) => i.href))
    const lost: string[] = []
    for (const r of routes.filter((x) => !x.includes('['))) {
      if (nav.has(r)) continue
      const elsewhere = REACHED_ELSEWHERE[r]
      if (elsewhere && readFileSync(join(process.cwd(), elsewhere.from), 'utf8').includes(elsewhere.link)) continue
      lost.push(r)
    }
    expect(lost).toEqual([])
  })

  it('every record page opens from a list in the navigation', () => {
    const nav = new Set(ADMIN_NAV.map((i) => i.href))
    const orphans = routes.filter((r) => r.includes('[')).filter((r) => {
      const parent = parentOf(r)
      return !nav.has(parent) && !(parent === '/admin/crm/organisers' && nav.has('/admin/organisers'))
    })
    expect(orphans).toEqual([])
  })

  it('every navigation link answers a page that exists, once', () => {
    const hrefs = ADMIN_NAV.map((i) => i.href)
    expect(new Set(hrefs).size).toBe(hrefs.length)
    for (const h of hrefs) expect(existsSync(join(ROOT, h === '/admin' ? '' : h.replace(/^\/admin\//, ''), 'page.tsx')), h).toBe(true)
  })

  it("keeps all 40 links the sidebar held on 6 December 2026", () => {
    const before = [
      '/admin/today', '/admin', '/admin/growth', '/admin/comms', '/admin/health', '/admin/events', '/admin/submissions', '/admin/collected',
      '/admin/venues/photos', '/admin/organisers', '/admin/kyc', '/admin/partners', '/admin/users', '/admin/acquisition', '/admin/page-checks',
      '/admin/campaigns', '/admin/eligibility', '/admin/matches', '/admin/opportunity', '/admin/network', '/admin/audience', '/admin/social',
      '/admin/roundup', '/admin/traffic', '/admin/attribution', '/admin/automation', '/admin/engine', '/admin/flags', '/admin/orders',
      '/admin/orders/unfulfilled', '/admin/refunds', '/admin/disputes', '/admin/payouts', '/admin/pricing', '/admin/promotions', '/admin/analytics',
      '/admin/venues', '/admin/staff', '/admin/marketplace', '/admin/audit',
    ]
    expect(before.length).toBe(40)
    const hrefs = new Set(ADMIN_NAV.map((i) => i.href))
    expect(before.filter((h) => !hrefs.has(h))).toEqual([])
  })

  it('Ctrl K search finds every navigation page by its own name', () => {
    const everyone = filterNavGroups([...new Set(ADMIN_NAV.map((i) => i.capability))])
    for (const g of ADMIN_NAV_GROUPS) {
      for (const item of g.items) {
        expect(matchPages(item.label, everyone).map((p) => p.href), item.label).toContain(item.href)
      }
    }
    expect(matchPages('', everyone)).toEqual([])
  })
})
