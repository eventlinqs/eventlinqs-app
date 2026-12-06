import Link from 'next/link'
import { Bell, Search } from 'lucide-react'
import type { AdminSession } from '@/lib/admin/types'
import { ROLE_LABELS } from '@/lib/admin/rbac'
import { EventlinqsLogo } from '@/components/ui/eventlinqs-logo'
import { filterNav, filterNavGroups } from './admin-nav'
import { AdminMobileNav } from './admin-mobile-nav'
import { AdminSearchShortcut } from './admin-search-shortcut'
import { ADMIN_SEARCH_INPUT_ID } from './admin-search-id'

/**
 * THE TOP BAR: the public site's own header chrome (CLAUDE.md, Chrome consistency: "solid navy #0A1628 + gold accent
 * border", no blur), so the console reads as EventLinqs and not a generic theme (Lawal's 15:56). It holds the
 * wordmark, the one search (Ctrl K, which finds pages by name as well as organisers, events and users), the operations
 * inbox and the signed in person. Sticky, so the rail and panel sit under it with their own scroll.
 */
export function AdminTopbar({ session }: { session: AdminSession }) {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-[rgba(212,164,55,0.30)] bg-[var(--admin-ink)] px-3 sm:px-5">
      <AdminMobileNav items={filterNav(session.capabilities)} groups={filterNavGroups(session.capabilities)} />
      <AdminSearchShortcut />
      <Link prefetch={false} href="/admin/today" aria-label="EventLinqs admin, Today" className="flex shrink-0 items-baseline gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]">
        <EventlinqsLogo size="md" variant="inverted" />
        <span className="hidden text-xs font-semibold uppercase tracking-[0.18em] text-white/80 sm:inline">Admin</span>
      </Link>
      <form method="GET" action="/admin/search" role="search" className="ml-2 hidden min-w-0 flex-1 sm:block lg:ml-6">
        <label className="relative block max-w-xl">
          <span className="sr-only">Search pages, organisers, events and users (Ctrl K)</span>
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/80" />
          <input
            id={ADMIN_SEARCH_INPUT_ID}
            type="search"
            name="q"
            aria-keyshortcuts="Control+K Meta+K"
            placeholder="Search pages, organisers, events, users (Ctrl K)"
            className="h-10 w-full rounded-lg border border-white/20 bg-white/10 pl-9 pr-3 text-sm text-white placeholder:text-white/80 focus:border-[var(--brand-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent)]"
          />
        </label>
      </form>
      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        {/* The phone width hides the box above, so search is one tap here. */}
        <Link
          prefetch={false}
          href="/admin/search"
          aria-label="Search pages, organisers, events and users"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-white transition hover:bg-white/10 sm:hidden"
        >
          <Search aria-hidden className="h-5 w-5" />
        </Link>
        <Link
          prefetch={false}
          href="/admin/notifications"
          aria-label="Operations inbox"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-white transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]"
        >
          <Bell aria-hidden className="h-5 w-5" />
        </Link>
        <div className="flex min-w-0 items-center gap-2 pl-1">
          <div className="hidden min-w-0 text-right md:block">
            <p className="max-w-[14rem] truncate whitespace-nowrap text-sm font-semibold leading-tight text-white">{session.admin.display_name}</p>
            <p className="whitespace-nowrap text-xs leading-tight text-white/80">{ROLE_LABELS[session.admin.role]}</p>
          </div>
          <span aria-hidden className="grid h-9 w-9 place-items-center rounded-full bg-[var(--brand-accent)] text-xs font-bold text-[var(--admin-ink)]">
            {initialsOf(session.admin.display_name)}
          </span>
        </div>
      </div>
    </header>
  )
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2)
  return parts.map((p) => p[0]?.toUpperCase() ?? '').join('') || 'A'
}
