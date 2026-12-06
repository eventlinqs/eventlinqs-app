import type { AdminCapability } from '@/lib/admin/rbac'

/**
 * Single source of truth for the admin navigation. The desktop rail and panel, the phone's bottom bar and its sheet,
 * the section tabs and the page search all render from this list, filtered by the viewer's effective capabilities,
 * so they can never drift.
 *
 * WORKSPACES, NOT A LIST (Lawal, 5 December 2026, 20:53, section 2, and 6 December 2026, 15:56: "41 links ... long and
 * badly organised"). Eleven sections in his order: Today, Calendar, Events, Organisers, Marketing, Communications,
 * Ticketing and finance, Analytics, Automation, Decisions, Settings. Each is one icon on a slim rail that opens its own
 * short list of pages, as Eventbrite's left navigation "features six key workspaces ... Simply click the associated
 * icon" and Humanitix's host menu holds "promote > discount codes" and "comms > messages"
 * (START-16OCT/EL-ADMIN-REDESIGN/research-6dec.md). Every page the console had on 6 December 2026 sits in exactly one
 * section (tests/unit/admin/admin-nav-groups.test.ts and every-admin-page-reachable.test.ts hold it).
 */
export interface AdminNavItem {
  label: string
  href: string
  capability: AdminCapability
}

export type AdminNavGroupKey =
  | 'today'
  | 'calendar'
  | 'events'
  | 'organisers'
  | 'marketing'
  | 'communications'
  | 'finance'
  | 'analytics'
  | 'automation'
  | 'decisions'
  | 'settings'

export interface AdminNavGroup {
  key: AdminNavGroupKey
  /** The section's full name, as Lawal's 20:53 names it: the panel's heading and the sheet's. */
  label: string
  /** The rail's word under the icon: the full name where it fits the rail, otherwise its one common short form. */
  short: string
  items: AdminNavItem[]
}

export const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
  {
    key: 'today',
    label: 'Today',
    short: 'Today',
    items: [
      { label: 'Today', href: '/admin/today', capability: 'admin.dashboard.view' },
      { label: 'Dashboard', href: '/admin', capability: 'admin.dashboard.view' },
      { label: 'Platform health', href: '/admin/health', capability: 'admin.dashboard.view' },
    ],
  },
  {
    key: 'calendar',
    label: 'Calendar',
    short: 'Calendar',
    items: [{ label: 'Calendar', href: '/admin/calendar', capability: 'admin.dashboard.view' }],
  },
  {
    key: 'events',
    label: 'Events',
    short: 'Events',
    items: [
      { label: 'Events', href: '/admin/events', capability: 'admin.events.manage' },
      { label: 'Submitted events', href: '/admin/submissions', capability: 'admin.events.manage' },
      { label: 'Collected events', href: '/admin/collected', capability: 'admin.events.manage' },
      { label: 'Venue photographs', href: '/admin/venues/photos', capability: 'admin.venues.manage' },
      { label: 'Google venue photos', href: '/admin/venues/google-photos', capability: 'admin.venues.manage' },
    ],
  },
  {
    key: 'organisers',
    label: 'Organisers',
    short: 'Organisers',
    items: [
      { label: 'Organisers', href: '/admin/organisers', capability: 'admin.users.manage' },
      { label: 'Organiser pipeline', href: '/admin/acquisition', capability: 'admin.network.manage' },
      { label: 'Page checks', href: '/admin/page-checks', capability: 'admin.network.manage' },
      { label: 'Matches', href: '/admin/matches', capability: 'admin.network.manage' },
      { label: 'Opportunity', href: '/admin/opportunity', capability: 'admin.network.manage' },
      { label: 'KYC review', href: '/admin/kyc', capability: 'admin.users.manage' },
      { label: 'Partners', href: '/admin/partners', capability: 'admin.network.manage' },
      { label: 'Users', href: '/admin/users', capability: 'admin.users.manage' },
    ],
  },
  {
    key: 'marketing',
    label: 'Marketing',
    short: 'Marketing',
    items: [
      { label: 'Social posts', href: '/admin/social', capability: 'admin.network.manage' },
      { label: "This week's posts", href: '/admin/social/week', capability: 'admin.network.manage' },
      { label: 'Weekly roundup', href: '/admin/roundup', capability: 'admin.network.manage' },
      { label: 'Promotions', href: '/admin/promotions', capability: 'admin.pricing.manage' },
      { label: 'Audience', href: '/admin/audience', capability: 'admin.network.manage' },
      { label: 'Demand signal', href: '/admin/network', capability: 'admin.network.manage' },
      { label: 'Free traffic', href: '/admin/traffic', capability: 'admin.network.manage' },
    ],
  },
  {
    key: 'communications',
    label: 'Communications',
    short: 'Comms',
    items: [
      { label: 'Communications centre', href: '/admin/comms', capability: 'admin.network.manage' },
      { label: 'Outreach letters', href: '/admin/outreach', capability: 'admin.network.manage' },
      { label: 'Campaigns', href: '/admin/campaigns', capability: 'admin.network.manage' },
      { label: 'Campaign eligibility', href: '/admin/eligibility', capability: 'admin.network.manage' },
      { label: 'Operations inbox', href: '/admin/notifications', capability: 'admin.dashboard.view' },
    ],
  },
  {
    key: 'finance',
    label: 'Ticketing and finance',
    short: 'Finance',
    items: [
      { label: 'Orders', href: '/admin/orders', capability: 'admin.refunds.process' },
      { label: 'Money taken, no ticket', href: '/admin/orders/unfulfilled', capability: 'admin.refunds.process' },
      { label: 'Refunds', href: '/admin/refunds', capability: 'admin.refunds.process' },
      { label: 'Disputes', href: '/admin/disputes', capability: 'admin.disputes.manage' },
      { label: 'Payouts', href: '/admin/payouts', capability: 'admin.payouts.disburse' },
      { label: 'Pricing and fees', href: '/admin/pricing', capability: 'admin.pricing.manage' },
      { label: 'Venue revenue', href: '/admin/venues', capability: 'admin.venues.manage' },
    ],
  },
  {
    key: 'analytics',
    label: 'Analytics',
    short: 'Analytics',
    items: [
      { label: 'Sales (GMV)', href: '/admin/analytics', capability: 'admin.pricing.manage' },
      { label: 'Growth plan', href: '/admin/growth', capability: 'admin.pricing.manage' },
      { label: 'Plan and tasks', href: '/admin/plan', capability: 'admin.dashboard.view' },
      { label: 'Figures', href: '/admin/figures', capability: 'admin.dashboard.view' },
      { label: 'Social report', href: '/admin/growth/social-report', capability: 'admin.network.manage' },
      { label: 'Attribution', href: '/admin/attribution', capability: 'admin.network.manage' },
    ],
  },
  {
    key: 'automation',
    label: 'Automation',
    short: 'Automation',
    items: [
      // Lawal's home screen as employee one (his 13:55 of 15 November 2026).
      { label: 'Automation', href: '/admin/automation', capability: 'admin.dashboard.view' },
      // One row per automation from its own records (the operating model's A4 and A5, 19 November 2026).
      { label: 'Engine', href: '/admin/engine', capability: 'admin.dashboard.view' },
      { label: 'Feature flags', href: '/admin/flags', capability: 'admin.flags.manage' },
    ],
  },
  {
    key: 'decisions',
    label: 'Decisions',
    short: 'Decisions',
    items: [{ label: 'Decisions', href: '/admin/decisions', capability: 'admin.dashboard.view' }],
  },
  {
    key: 'settings',
    label: 'Settings',
    short: 'Settings',
    items: [
      { label: 'Admin staff', href: '/admin/staff', capability: 'admin.invites.manage' },
      { label: 'Marketplace', href: '/admin/marketplace', capability: 'admin.marketplace.manage' },
      { label: 'Audit', href: '/admin/audit', capability: 'admin.audit.read' },
    ],
  },
]

/** Every item, in section order: the flat list older readers take. */
export const ADMIN_NAV: AdminNavItem[] = ADMIN_NAV_GROUPS.flatMap((g) => g.items)

export interface AdminNavLink {
  label: string
  href: string
}

export interface AdminNavGroupLinks {
  key: AdminNavGroupKey
  label: string
  short: string
  items: AdminNavLink[]
}

/** The nav links the given capabilities may see, label + href only. */
export function filterNav(capabilities: readonly string[]): AdminNavLink[] {
  return ADMIN_NAV.filter((i) => capabilities.includes(i.capability)).map(({ label, href }) => ({ label, href }))
}

/** The sections the given capabilities may see, each with only its visible links; an empty section is left out. */
export function filterNavGroups(capabilities: readonly string[]): AdminNavGroupLinks[] {
  return ADMIN_NAV_GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    short: g.short,
    items: g.items.filter((i) => capabilities.includes(i.capability)).map(({ label, href }) => ({ label, href })),
  })).filter((g) => g.items.length > 0)
}

/** The link a path belongs to, for the active state: the longest href that is the path or a parent of it. */
export function activeHref(pathname: string, links: readonly AdminNavLink[]): string | null {
  let best: string | null = null
  for (const l of links) {
    const hit = pathname === l.href || (l.href !== '/admin' && pathname.startsWith(`${l.href}/`))
    if (hit && (best === null || l.href.length > best.length)) best = l.href
  }
  if (best === null && pathname === '/admin') return '/admin'
  return best
}

/**
 * The section a path belongs to: the section holding its active link. A record page under no listed link (a search
 * result, an organiser's CRM card) falls back to the section whose pages share its first path segment, else Today.
 */
export function activeSection(pathname: string, groups: readonly AdminNavGroupLinks[]): AdminNavGroupKey | null {
  if (groups.length === 0) return null
  const href = activeHref(pathname, groups.flatMap((g) => g.items))
  if (href !== null) return groups.find((g) => g.items.some((i) => i.href === href))?.key ?? null
  const segment = pathname.split('/')[2] ?? ''
  const near: Record<string, AdminNavGroupKey> = { crm: 'organisers', search: 'today', 'enrol-2fa': 'settings' }
  const key = near[segment]
  return key && groups.some((g) => g.key === key) ? key : groups[0].key
}

/** The pages a person can jump to by name from the search (Ctrl K): every visible page with its section. */
export function pageIndex(groups: readonly AdminNavGroupLinks[]): { label: string; href: string; section: string }[] {
  return groups.flatMap((g) => g.items.map((i) => ({ label: i.label, href: i.href, section: g.label })))
}

/** The pages whose name or section matches a query, case and spacing ignored; an empty query matches nothing. Pure. */
export function matchPages(query: string, groups: readonly AdminNavGroupLinks[]): { label: string; href: string; section: string }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  return pageIndex(groups).filter((p) => {
    const hay = `${p.label} ${p.section} ${p.href.replace(/[/-]/g, ' ')}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}
