import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { globalAdminSearch, type SearchHit } from '@/lib/admin/search'
import { filterNavGroups, matchPages } from '@/components/admin/admin-nav'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Search | EventLinqs Admin',
  robots: { index: false, follow: false },
}

type SearchParams = Promise<{ q?: string }>

interface Group {
  title: string
  hits: SearchHit[]
  href: (id: string) => string
  allHref: string
}

function ResultGroup({ title, hits, href, allHref }: Group) {
  return (
    <section className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)]">
      <div className="flex items-center justify-between border-b border-[var(--admin-line)] px-4 py-3">
        <h2 className="font-display text-sm uppercase tracking-widest text-[var(--admin-soft)]">
          {title} <span className="text-[var(--admin-muted)]">({hits.length})</span>
        </h2>
        <Link prefetch={false} href={allHref} className="text-xs uppercase tracking-[0.18em] text-[var(--brand-accent-strong)] hover:underline">
          View all
        </Link>
      </div>
      {hits.length === 0 ? (
        <p className="px-4 py-6 text-sm text-[var(--admin-muted)]">No matches.</p>
      ) : (
        <ul>
          {hits.map(h => (
            <li key={h.id} className="border-t border-[var(--admin-line)] first:border-t-0">
              <Link prefetch={false} href={href(h.id)} className="block px-4 py-3 transition hover:bg-[var(--admin-tint)]">
                <span className="block text-sm text-[var(--admin-ink)]">{h.primary}</span>
                {h.secondary ? <span className="mt-0.5 block text-xs text-[var(--admin-muted)]">{h.secondary}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default async function AdminSearchPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireAdminSession()
  if (!can(session, 'admin.dashboard.view')) redirect('/admin')

  const sp = await searchParams
  const query = sp.q?.trim() ?? ''

  await recordAuditEvent({ action: 'admin.search', session, metadata: { query: query || null } })

  const results = await globalAdminSearch(query)
  // Every admin page the viewer may open, found by its name or its section (admin-nav.ts matchPages).
  const pageHits = matchPages(query, filterNavGroups(session.capabilities))
  const total = results.organisations.length + results.events.length + results.users.length + pageHits.length

  return (
    <div>
      <header className="mb-8">
        <p className="font-display text-xs uppercase tracking-[0.2em] text-[var(--admin-muted)]">Search</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">
          {query ? `Results for "${query}"` : 'Search'}
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-[var(--admin-soft)]">
          Find any organiser, event, or user, then open the record. Use the search box in the top bar at any time.
        </p>
      </header>

      <form method="GET" action="/admin/search" className="mb-8 flex flex-wrap items-end gap-3 rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4">
        <label className="block flex-1 min-w-[240px]">
          <span className="mb-1.5 block text-xs uppercase tracking-[0.18em] text-[var(--admin-muted)]">Search</span>
          <input
            type="search"
            name="q"
            placeholder="Organiser, event, or user"
            defaultValue={query}
            className="w-full rounded-md border border-[var(--admin-line)] bg-[var(--admin-tint)] px-3 py-2 text-sm text-[var(--admin-ink)] outline-none focus:border-[var(--brand-accent)] focus:ring-2 focus:ring-[var(--brand-accent)]"
          />
        </label>
        <button type="submit" className="min-h-[44px] rounded-md bg-[var(--brand-accent)] px-4 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--text-primary)]">
          Search
        </button>
      </form>

      {!query ? (
        <p className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] px-4 py-10 text-center text-[var(--admin-muted)]">
          Type a name, title, or email above to search across the platform.
        </p>
      ) : total === 0 ? (
        <p className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] px-4 py-10 text-center text-[var(--admin-muted)]">
          Nothing matched &quot;{query}&quot;. Try a different name, title, or email.
        </p>
      ) : (
        <>
        {pageHits.length > 0 ? (
          <section aria-label="Pages" className="mb-4 rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)]">
            <h2 className="border-b border-[var(--admin-line)] px-4 py-3 font-display text-sm uppercase tracking-widest text-[var(--admin-soft)]">
              Pages <span className="text-[var(--admin-muted)]">({pageHits.length})</span>
            </h2>
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
              {pageHits.map((p) => (
                <li key={p.href} className="border-t border-[var(--admin-line)] first:border-t-0">
                  <Link prefetch={false} href={p.href} className="block px-4 py-3 transition hover:bg-[var(--admin-tint-strong)]">
                    <span className="block text-sm font-semibold text-[var(--admin-ink)]">{p.label}</span>
                    <span className="mt-0.5 block text-xs text-[var(--admin-muted)]">{p.section}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <ResultGroup
            title="Organisers"
            hits={results.organisations}
            href={id => `/admin/organisers/${id}`}
            allHref={`/admin/organisers?q=${encodeURIComponent(query)}`}
          />
          <ResultGroup
            title="Events"
            hits={results.events}
            href={id => `/admin/events/${id}`}
            allHref={`/admin/events?q=${encodeURIComponent(query)}`}
          />
          <ResultGroup
            title="Users"
            hits={results.users}
            href={id => `/admin/users/${id}`}
            allHref={`/admin/users?q=${encodeURIComponent(query)}`}
          />
        </div>
        </>
      )}
    </div>
  )
}
