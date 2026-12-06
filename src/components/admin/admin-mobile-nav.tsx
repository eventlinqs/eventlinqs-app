'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Ellipsis, Menu, X } from 'lucide-react'
import { activeHref, activeSection, type AdminNavGroupKey, type AdminNavGroupLinks, type AdminNavLink } from './admin-nav'
import { SECTION_ICONS } from './admin-section-icons'

/**
 * THE PHONE AND TABLET NAVIGATION (below 1024). The rail is hidden there, so a menu button in the top bar and a
 * floating bottom bar of the four most used sections and More (Vercel's 2026 navigation: "a floating bottom bar
 * optimized for one-handed use"; START-16OCT/EL-ADMIN-REDESIGN/research-6dec.md) open one sheet that holds all eleven
 * sections and their pages, from the same list as the desktop rail (admin-nav.ts), so the two never drift.
 *
 * Accessibility: the sheet mounts only while open (no off-screen tabbable links), Escape and the backdrop close it,
 * body scroll is locked while open, following a link closes it, and every target is at least 44px.
 */
const BAR: AdminNavGroupKey[] = ['today', 'decisions', 'calendar', 'events']

export function AdminMobileNav({ items, groups }: { items: AdminNavLink[]; groups?: AdminNavGroupLinks[] }) {
  const [open, setOpen] = useState(false)
  const pathname = usePathname() ?? ''

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
    }
  }, [open])

  const current = groups ? activeSection(pathname, groups) : null
  const active = activeHref(pathname, groups ? groups.flatMap((g) => g.items) : items)
  const bar = groups ? BAR.map((k) => groups.find((g) => g.key === k)).filter((g): g is AdminNavGroupLinks => Boolean(g)) : []

  return (
    <div className="lg:hidden">
      <button
        type="button"
        aria-label="Open admin menu"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="inline-flex h-11 w-11 items-center justify-center rounded-md text-white transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]"
      >
        <Menu aria-hidden className="h-6 w-6" />
      </button>

      {bar.length > 0 ? (
        <nav
          aria-label="Main sections"
          data-admin-bottom-bar
          className="fixed inset-x-3 bottom-3 z-30 rounded-2xl border border-[var(--admin-line)] bg-[var(--admin-paper)] shadow-[var(--shadow-modal)]"
        >
          <ul className="grid grid-cols-5">
            {bar.map((g) => {
              const Icon = SECTION_ICONS[g.key]
              const on = g.key === current
              return (
                <li key={g.key}>
                  <Link
                    prefetch={false}
                    href={g.items[0].href}
                    aria-current={on ? 'true' : undefined}
                    className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-xs font-semibold ${on ? 'text-[var(--admin-ink)]' : 'text-[var(--admin-muted)]'}`}
                  >
                    <Icon aria-hidden className={`h-5 w-5 ${on ? 'text-[var(--brand-accent-strong)]' : ''}`} strokeWidth={1.75} />
                    {g.short}
                  </Link>
                </li>
              )
            })}
            <li>
              <button
                type="button"
                onClick={() => setOpen(true)}
                aria-label="More sections"
                className="flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 text-xs font-semibold text-[var(--admin-muted)]"
              >
                <Ellipsis aria-hidden className="h-5 w-5" />
                More
              </button>
            </li>
          </ul>
        </nav>
      ) : null}

      {open ? (
        <>
          <button type="button" aria-label="Close admin menu" onClick={() => setOpen(false)} className="fixed inset-0 z-40 cursor-default bg-black/60" />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Admin menu"
            className="fixed inset-y-0 left-0 z-50 w-80 max-w-[88%] overflow-y-auto bg-[var(--admin-paper)]"
          >
            <div className="flex items-center justify-between bg-[var(--admin-ink)] px-5 py-3">
              <span className="font-display text-base font-extrabold tracking-tight text-white">
                EVENTLINQS<span className="text-[var(--brand-accent)]">.</span> <span className="font-semibold text-white/80">Admin</span>
              </span>
              <button
                type="button"
                aria-label="Close admin menu"
                autoFocus
                onClick={() => setOpen(false)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-md text-white transition hover:bg-white/10"
              >
                <X aria-hidden className="h-5 w-5" />
              </button>
            </div>
            <nav className="px-3 pb-8 pt-4" aria-label="Admin sections">
              {groups ? (
                <ul className="flex flex-col gap-4">
                  {groups.map((g) => {
                    const Icon = SECTION_ICONS[g.key]
                    return (
                      <li key={g.key} data-nav-group={g.key}>
                        <p className="flex items-center gap-2 px-3 font-display text-xs font-bold uppercase tracking-[0.14em] text-[var(--brand-accent-strong)]">
                          <Icon aria-hidden className="h-4 w-4" />
                          {g.label}
                        </p>
                        <ul className="mt-1 flex flex-col">
                          {g.items.map((i) => (
                            <li key={i.href}>
                              <Link
                                prefetch={false}
                                href={i.href}
                                onClick={() => setOpen(false)}
                                aria-current={i.href === active ? 'page' : undefined}
                                className={`flex min-h-[44px] items-center rounded-md px-3 text-sm ${i.href === active ? 'bg-[var(--admin-tint-strong)] font-semibold text-[var(--admin-ink)]' : 'text-[var(--admin-soft)] hover:bg-[var(--admin-tint-strong)]'}`}
                              >
                                {i.label}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <ul className="flex flex-col gap-1">
                  {items.map((i) => (
                    <li key={i.href}>
                      <Link
                        prefetch={false}
                        href={i.href}
                        onClick={() => setOpen(false)}
                        className="flex min-h-[44px] items-center rounded-md px-3 text-sm text-[var(--admin-ink)] transition hover:bg-[var(--admin-tint-strong)]"
                      >
                        {i.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </nav>
          </div>
        </>
      ) : null}
    </div>
  )
}

/**
 * THE OPEN SECTION'S PAGES AS TABS ABOVE THE PAGE, below 1024 only (the desktop panel does this job there): one tap to
 * a sibling page, scrolling sideways when they do not fit. Hidden when the section has one page.
 */
export function AdminSectionTabs({ groups }: { groups: AdminNavGroupLinks[] }) {
  const pathname = usePathname() ?? ''
  const current = activeSection(pathname, groups)
  const section = groups.find((g) => g.key === current)
  const active = activeHref(pathname, groups.flatMap((g) => g.items))
  if (!section || section.items.length < 2) return null
  return (
    <nav aria-label={`${section.label} pages`} className="-mx-4 mb-5 overflow-x-auto border-b border-[var(--admin-line)] px-4 sm:-mx-6 sm:px-6 lg:hidden">
      <ul className="flex gap-1">
        {section.items.map((i) => (
          <li key={i.href} className="shrink-0">
            <Link
              prefetch={false}
              href={i.href}
              aria-current={i.href === active ? 'page' : undefined}
              className={`flex min-h-[44px] items-center whitespace-nowrap border-b-2 px-3 text-sm ${i.href === active ? 'border-[var(--brand-accent)] font-semibold text-[var(--admin-ink)]' : 'border-transparent text-[var(--admin-soft)]'}`}
            >
              {i.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
