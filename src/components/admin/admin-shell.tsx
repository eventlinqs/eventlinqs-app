import type { ReactNode } from 'react'
import { cookies } from 'next/headers'
import { AdminSidebar } from './admin-sidebar'
import { AdminTopbar } from './admin-topbar'
import { AdminSectionTabs } from './admin-mobile-nav'
import { filterNavGroups } from './admin-nav'
import { PANEL_COOKIE, panelOpenFromCookie } from './admin-panel-state'
import type { AdminSession } from '@/lib/admin/types'

interface AdminShellProps {
  session: AdminSession
  children: ReactNode
}

/**
 * THE ADMIN SHELL, ONE FRAME FOR EVERY PAGE (Lawal, 5 December 2026, 20:53, section 2; 6 December 2026, 15:56).
 * The public site's navy top bar; under it the slim rail of eleven sections and the open section's page list, sticky
 * with their own scroll; the page beside them, white, as tall as its content and no taller. Below 1024 the rail gives
 * way to a menu sheet, a floating bottom bar and the section's pages as tabs (START-16OCT/EL-ADMIN-REDESIGN/
 * research-6dec.md).
 *
 * Every admin colour is a role defined once under .admin-light in globals.css, each from an existing token: white
 * working surfaces, the ink scale for words and lines, gold the one accent. No cream.
 */
export async function AdminShell({ session, children }: AdminShellProps) {
  const groups = filterNavGroups(session.capabilities)
  const jar = await cookies()
  const panelOpen = panelOpenFromCookie(jar.get(PANEL_COOKIE)?.value)
  return (
    <div className="admin-light min-h-dvh bg-[var(--admin-canvas)] text-[var(--admin-ink)]">
      <AdminTopbar session={session} />
      <div className="flex">
        <AdminSidebar groups={groups} initialPanelOpen={panelOpen} />
        <main id="admin-main" className="min-w-0 flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-10 lg:pt-7">
          <AdminSectionTabs groups={groups} />
          <div className="mx-auto w-full max-w-[1400px]">{children}</div>
        </main>
      </div>
    </div>
  )
}
