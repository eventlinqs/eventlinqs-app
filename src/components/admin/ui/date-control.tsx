'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { listQuery, periodLabel, periodQuery, readPeriod, stepPeriod, type Period, type PeriodKind } from '@/lib/admin/period'

/**
 * THE ONE DATE CONTROL (Lawal, 5 December 2026, 20:53, section 4; the review's "[ < Previous ] [ Today ] [ Next > ]
 * [ Calendar ] [ Day ] [ Week ] [ Month ] [ Custom period ]"). Previous, Today and Next are plain links, so the period
 * is in the address and survives a refresh and a shared link; the calendar and the custom range move the address too.
 * Stripe's home: "Select a preset or custom date range" (START-16OCT/EL-ADMIN-REDESIGN/research-6dec.md). Melbourne's
 * business days throughout (src/lib/admin/period.ts).
 *
 * On a list page (allDates given) the control also offers "All dates", the list's own default, and every link names its
 * period in full and keeps the page's own filters (keep), such as the search (section 11 (d)).
 */
type Plain = Pick<Period, 'kind' | 'from' | 'to' | 'today'>

export function DateControl({
  path,
  period,
  kinds = ['day', 'week', 'month', 'custom'],
  allDates,
  keep = {},
}: {
  path: string
  /** The period chosen; with allDates 'selected', the day to start from (today), not a filter. */
  period: Plain
  kinds?: PeriodKind[]
  /** A list page: 'offered' when a period is chosen, 'selected' when the list shows all dates. */
  allDates?: 'offered' | 'selected'
  keep?: Readonly<Record<string, string>>
}) {
  const router = useRouter()
  const list = allDates !== undefined
  const all = allDates === 'selected'
  const [custom, setCustom] = useState(period.kind === 'custom' && !all)
  const noonToday = new Date(`${period.today}T02:00:00Z`)
  const full = readPeriod({ period: period.kind, date: period.from, from: period.from, to: period.to }, noonToday)
  const prev = stepPeriod(full, -1)
  const next = stepPeriod(full, 1)
  const todayP = readPeriod({ period: period.kind === 'custom' ? 'day' : period.kind }, noonToday)
  const go = (p: Plain) => `${path}${list ? listQuery(p, keep) : periodQuery(p)}`

  const tab = (k: PeriodKind) =>
    `inline-flex min-h-[40px] items-center rounded-md px-3 text-sm font-semibold transition ${
      (k === 'custom' ? custom : !custom && !all && period.kind === k)
        ? 'bg-[var(--admin-ink)] text-white'
        : 'text-[var(--admin-soft)] hover:bg-[var(--admin-tint-strong)] hover:text-[var(--admin-ink)]'
    }`
  const btn =
    'inline-flex h-10 min-w-10 items-center justify-center rounded-md border border-[var(--admin-line)] bg-[var(--admin-paper)] px-2 text-sm font-semibold text-[var(--admin-ink)] transition hover:bg-[var(--admin-tint-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]'

  return (
    <div data-date-control className="flex flex-col gap-3 rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-3 md:flex-row md:items-center md:justify-between">
      <div className="flex flex-wrap items-center gap-2">
        {all ? null : (
          <Link prefetch={false} href={go(prev)} aria-label={`Previous: ${periodLabel(prev)}`} className={btn}>
            <ChevronLeft aria-hidden className="h-4 w-4" />
          </Link>
        )}
        <Link prefetch={false} href={go(todayP)} className={`${btn} px-3`} aria-current={full.includesToday && !all ? 'date' : undefined}>
          Today
        </Link>
        {all ? null : (
          <Link prefetch={false} href={go(next)} aria-label={`Next: ${periodLabel(next)}`} className={btn}>
            <ChevronRight aria-hidden className="h-4 w-4" />
          </Link>
        )}
        <label className="relative">
          <span className="sr-only">Choose a date</span>
          <input
            type="date"
            value={all ? '' : period.from}
            onChange={(e) => {
              if (!e.target.value) return
              const k = period.kind === 'custom' ? 'day' : period.kind
              router.push(go(readPeriod({ period: k, date: e.target.value }, noonToday)))
            }}
            className="h-10 rounded-md border border-[var(--admin-line)] bg-[var(--admin-paper)] px-2 text-sm text-[var(--admin-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent)]"
          />
        </label>
        <p data-period-label className="ml-1 font-display text-sm font-semibold text-[var(--admin-ink)]">
          {all ? 'All dates' : periodLabel(full)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Period">
        {list ? (
          <Link prefetch={false} href={`${path}${listQuery(null, keep)}`} className={`inline-flex min-h-[40px] items-center rounded-md px-3 text-sm font-semibold transition ${all && !custom ? 'bg-[var(--admin-ink)] text-white' : 'text-[var(--admin-soft)] hover:bg-[var(--admin-tint-strong)] hover:text-[var(--admin-ink)]'}`} aria-pressed={all && !custom}>
            All dates
          </Link>
        ) : null}
        {kinds
          .filter((k) => k !== 'custom')
          .map((k) => (
            <Link key={k} prefetch={false} href={go(readPeriod({ period: k, date: period.from }, noonToday))} className={tab(k)} aria-pressed={!custom && !all && period.kind === k}>
              {k === 'day' ? 'Day' : k === 'week' ? 'Week' : 'Month'}
            </Link>
          ))}
        {kinds.includes('custom') ? (
          <button type="button" className={tab('custom')} aria-pressed={custom} onClick={() => setCustom((c) => !c)}>
            Custom
          </button>
        ) : null}
      </div>
      {custom ? (
        <form
          className="flex flex-wrap items-end gap-2 md:basis-full"
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            const p = readPeriod({ period: 'custom', from: String(data.get('from') ?? ''), to: String(data.get('to') ?? '') }, noonToday)
            router.push(go(p))
          }}
        >
          <label className="text-xs font-semibold text-[var(--admin-muted)]">
            From
            <input name="from" type="date" defaultValue={period.from} required className="mt-1 block h-10 rounded-md border border-[var(--admin-line)] px-2 text-sm text-[var(--admin-ink)]" />
          </label>
          <label className="text-xs font-semibold text-[var(--admin-muted)]">
            To
            <input name="to" type="date" defaultValue={period.to} required className="mt-1 block h-10 rounded-md border border-[var(--admin-line)] px-2 text-sm text-[var(--admin-ink)]" />
          </label>
          <button type="submit" className="inline-flex h-10 items-center rounded-md bg-[var(--admin-ink)] px-4 text-sm font-semibold text-white">
            Show
          </button>
        </form>
      ) : null}
    </div>
  )
}
