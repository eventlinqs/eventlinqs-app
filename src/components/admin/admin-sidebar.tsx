'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { activeHref, activeSection, type AdminNavGroupLinks } from './admin-nav'
import { SECTION_ICONS } from './admin-section-icons'
import { PANEL_COOKIE, panelCookieValue } from './admin-panel-state'

/**
 * THE RAIL AND ITS PANEL (desktop, 1024 and wider). A slim rail of the eleven sections, each an icon with its word
 * under it, opening that section's first page; beside it the open section's own short list of pages, the page you are
 * on marked in gold (Eventbrite's workspaces, Humanitix's host menu; START-16OCT/EL-ADMIN-REDESIGN/research-6dec.md).
 * Both are sticky under the top bar with their own scroll, so a page is as tall as its content and never scrolls into
 * the empty field the long sidebar made (the PM's 15:58 read: 2,125 px for four sections). The panel hides and the
 * choice is remembered in a cookie the server reads, so it never flashes open (Vercel: "a resizable sidebar that can be
 * hidden when not needed").
 */
export function AdminSidebar({ groups, initialPanelOpen }: { groups: AdminNavGroupLinks[]; initialPanelOpen: boolean }) {
  const pathname = usePathname() ?? ''
  const [panelOpen, setPanelOpen] = useState(initialPanelOpen)
  const current = activeSection(pathname, groups)
  const section = groups.find((g) => g.key === current) ?? null
  const active = activeHref(pathname, groups.flatMap((g) => g.items))

  function toggle() {
    const next = !panelOpen
    setPanelOpen(next)
    document.cookie = `${PANEL_COOKIE}=${panelCookieValue(next)}; path=/admin; max-age=31536000; samesite=lax`
  }

  return (
    <div data-admin-nav className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] shrink-0 lg:flex">
      <nav aria-label="Admin sections" className="flex w-24 flex-col overflow-y-auto overflow-x-hidden border-r border-[var(--admin-line)] bg-[var(--admin-paper)] py-3">
        <ul className="flex flex-col gap-1 px-2">
          {groups.map((g) => {
            const Icon = SECTION_ICONS[g.key]
            const on = g.key === current
            return (
              <li key={g.key}>
                <Link
                  prefetch={false}
                  href={g.items[0].href}
                  data-rail={g.key}
                  title={g.label}
                  aria-current={on ? 'true' : undefined}
                  className={`flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-lg px-1 text-center text-xs font-semibold leading-tight transition ${
                    on
                      ? 'bg-[var(--admin-ink)] text-white'
                      : 'text-[var(--admin-soft)] hover:bg-[var(--admin-tint-strong)] hover:text-[var(--admin-ink)]'
                  }`}
                >
                  <Icon aria-hidden className={`h-5 w-5 ${on ? 'text-[var(--brand-accent)]' : ''}`} strokeWidth={1.75} />
                  <span>{g.short}</span>
                </Link>
              </li>
            )
          })}
        </ul>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={panelOpen}
          aria-controls="admin-section-panel"
          aria-label={panelOpen ? 'Hide the section menu' : 'Show the section menu'}
          title={panelOpen ? 'Hide the section menu' : 'Show the section menu'}
          className="mx-auto mt-auto inline-flex h-11 w-11 items-center justify-center rounded-lg text-[var(--admin-soft)] transition hover:bg-[var(--admin-tint-strong)] hover:text-[var(--admin-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]"
        >
          {panelOpen ? <PanelLeftClose aria-hidden className="h-5 w-5" /> : <PanelLeftOpen aria-hidden className="h-5 w-5" />}
        </button>
      </nav>
      {panelOpen && section ? (
        <nav
          id="admin-section-panel"
          aria-label={`${section.label} pages`}
          className="w-56 overflow-y-auto border-r border-[var(--admin-line)] bg-[var(--admin-paper)] px-3 py-5"
        >
          <p className="px-3 font-display text-xs font-bold uppercase tracking-[0.14em] text-[var(--brand-accent-strong)]">{section.label}</p>
          <ul className="mt-3 flex flex-col gap-0.5">
            {section.items.map((i) => {
              const on = i.href === active
              return (
                <li key={i.href}>
                  <Link
                    prefetch={false}
                    href={i.href}
                    aria-current={on ? 'page' : undefined}
                    className={`flex min-h-[40px] items-center rounded-md border-l-2 px-3 text-sm transition ${
                      on
                        ? 'border-[var(--brand-accent)] bg-[var(--admin-tint-strong)] font-semibold text-[var(--admin-ink)]'
                        : 'border-transparent text-[var(--admin-soft)] hover:bg-[var(--admin-tint-strong)] hover:text-[var(--admin-ink)]'
                    }`}
                  >
                    {i.label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>
      ) : null}
    </div>
  )
}
