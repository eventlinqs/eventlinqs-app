import type { ReactNode } from 'react'

/**
 * THE ADMIN'S SHARED PARTS (Lawal, 15 November 2026, 20:52, item 2: "every page a clear header, the numbers that matter as
 * cards, tables with status chips, one primary action per screen"). Researched on the leaders' own screens
 * (C:/dev/EVIDENCE/EL-15NOV/admin/leaders/leaders-admin.md): Humanitix's host console puts one filled primary button top
 * right ("New event") and a coloured chip on every row (Published, Draft); its analytics lead with a strip of labelled
 * numbers; Shopify's admin home leads with the day's tasks and its numbers; Stripe's home shows what needs attention
 * first. Server components only; the pressed state and the toast are in pending-button.tsx and admin-toast.tsx.
 */

export function PageHeader({ eyebrow, title, description, action }: { eyebrow: string; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-col gap-4 border-b border-[var(--admin-line)] pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="font-display text-xs font-semibold uppercase tracking-[0.2em] text-[var(--brand-accent-strong)]">{eyebrow}</p>
        <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-[var(--admin-ink)] sm:text-3xl">{title}</h1>
        {description ? <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--admin-soft)]">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  )
}

export type ChipTone = 'ok' | 'waits' | 'off' | 'fault' | 'info'

const CHIP: Record<ChipTone, string> = {
  ok: 'bg-emerald-400/15 text-emerald-800 ring-emerald-400/30',
  waits: 'bg-[var(--brand-accent)]/15 text-[var(--brand-accent-strong)] ring-[var(--brand-accent)]/30',
  off: 'bg-[var(--admin-tint-strong)] text-[var(--admin-soft)] ring-[var(--admin-line)]',
  fault: 'bg-rose-500/15 text-rose-800 ring-rose-400/30',
  info: 'bg-sky-400/15 text-sky-800 ring-sky-300/30',
}
const DOT: Record<ChipTone, string> = {
  ok: 'bg-emerald-400',
  waits: 'bg-[var(--brand-accent)]',
  off: 'bg-[var(--admin-line-strong)]',
  fault: 'bg-rose-400',
  info: 'bg-sky-300',
}

export function StatusChip({ tone, children }: { tone: ChipTone; children: ReactNode }) {
  return (
    <span data-chip={tone} className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${CHIP[tone]}`}>
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${DOT[tone]}`} />
      {children}
    </span>
  )
}

/** A number that matters, with its label, what it is measured against, and how far along it is. */
export function StatCard({ label, value, sub, progress }: { label: string; value: ReactNode; sub?: ReactNode; progress?: number | null }) {
  const pct = typeof progress === 'number' && Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : null
  return (
    <div data-card className="flex h-full flex-col rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-5">
      <p className="text-xs font-medium text-[var(--admin-muted)]">{label}</p>
      <p className="mt-2 font-display text-3xl font-bold tracking-tight text-[var(--admin-ink)]">{value}</p>
      {pct !== null ? (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--admin-tint-strong)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)} aria-label={`${label}: ${Math.round(pct * 100)}% of target`}>
          <div className="h-full rounded-full bg-[var(--brand-accent)]" style={{ width: `${Math.max(2, pct * 100)}%` }} />
        </div>
      ) : null}
      {sub ? <p className="mt-2 text-xs text-[var(--admin-muted)]">{sub}</p> : null}
    </div>
  )
}

/** A panel with a heading, an optional count and an optional link, holding a section of a page. */
export function Panel({ title, count, aside, children }: { title: string; count?: number; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)]">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--admin-line)] px-5 py-4">
        <h2 className="font-display text-base font-semibold text-[var(--admin-ink)]">
          {title}
          {typeof count === 'number' ? <span className="ml-2 rounded-full bg-[var(--admin-tint-strong)] px-2 py-0.5 text-xs font-semibold text-[var(--admin-soft)]">{count}</span> : null}
        </h2>
        {aside}
      </div>
      <div className="p-5">{children}</div>
    </section>
  )
}

/**
 * Stripe's home is analytics and alerts while reports hold the exact figures, read 6 December 2026 at
 * https://docs.stripe.com/dashboard/basics and https://support.stripe.com/questions/dashboard-home-charts-overview,
 * quoted in START-16OCT/EL-ADMIN-REDESIGN/research-6dec.md.
 * ONE SUMMARY CARD THAT LINKS DOWN (Lawal's order of 5 December 2026, section 5: "summary first, detail on demand").
 * A grid of these is always even: each card fills its row's height (h-full in a stretched grid row), so a label that
 * wraps never leaves its neighbours short (the PM's 15:58 read: health cards of 98 and 114 px in one row).
 */
export function SummaryCard({
  label,
  value,
  sub,
  href,
  linkLabel = 'Open',
  tone,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  href?: string | null
  linkLabel?: string
  tone?: ChipTone
}) {
  return (
    <div data-card className="flex h-full flex-col rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--admin-muted)]">{label}</p>
        {tone ? <span aria-hidden className={`mt-1 h-2 w-2 shrink-0 rounded-full ${DOT[tone]}`} /> : null}
      </div>
      <p className="mt-2 font-display text-2xl font-bold tracking-tight text-[var(--admin-ink)]">{value}</p>
      {sub ? <p className="mt-1 text-xs leading-snug text-[var(--admin-muted)]">{sub}</p> : null}
      {href ? (
        <a
          href={href}
          className="mt-auto inline-flex min-h-[40px] items-end pt-2 text-sm font-semibold text-[var(--brand-accent-strong)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]"
        >
          {linkLabel}
          <span aria-hidden className="ml-1">→</span>
        </a>
      ) : null}
    </div>
  )
}

/**
 * A section of a page: its heading, an optional line under it and an optional link to the full page, then its body.
 * It sets no outer margin (the page's own stack spaces its sections), and its body stretches, so two sections side by
 * side start on one line and their cards end on one line.
 */
export function Section({ title, note, href, linkLabel = 'View all', children }: { title: string; note?: ReactNode; href?: string; linkLabel?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col">
      <div className="mb-3">
        <div className="flex min-h-[40px] items-center justify-between gap-3">
          <h2 className="min-w-0 font-display text-base font-bold uppercase tracking-[0.08em] text-[var(--admin-ink)]">{title}</h2>
          {href ? (
            <a href={href} className="inline-flex min-h-[40px] shrink-0 items-center text-sm font-semibold text-[var(--brand-accent-strong)] underline-offset-4 hover:underline">
              {linkLabel}
              <span aria-hidden className="ml-1">→</span>
            </a>
          ) : null}
        </div>
        {note ? <p className="text-sm text-[var(--admin-muted)]">{note}</p> : null}
      </div>
      <div className="flex flex-1 flex-col *:flex-1">{children}</div>
    </section>
  )
}

/** The one empty state: what is not there, in words, and where to go instead. */
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div data-empty className="rounded-xl border border-dashed border-[var(--admin-line)] bg-[var(--admin-paper)] px-5 py-8 text-center">
      <p className="font-display text-sm font-semibold text-[var(--admin-ink)]">{title}</p>
      {children ? <div className="mx-auto mt-1 max-w-xl text-sm text-[var(--admin-muted)]">{children}</div> : null}
    </div>
  )
}

/** The last change made to a switch, in words: who, what and when, read from the admin audit log. */
export function AuditLine({ line }: { line: string | null }) {
  return <p className="mt-3 text-xs text-[var(--admin-muted)]">{line ?? 'No change recorded yet.'}</p>
}

export const PRIMARY =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[var(--brand-accent)] px-5 text-sm font-semibold text-[var(--color-navy-950)] transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0F1A] disabled:cursor-not-allowed disabled:opacity-60'
export const SECONDARY =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[var(--admin-line-strong)] px-5 text-sm font-semibold text-[var(--admin-ink)] transition hover:bg-[var(--admin-tint-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)] disabled:cursor-not-allowed disabled:opacity-60'
