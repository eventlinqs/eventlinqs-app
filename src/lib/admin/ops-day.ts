import type { AdminCapability } from '@/lib/admin/rbac'
import { dayBefore, melbourneDay, melbourneDayBounds } from '@/lib/listings/discovery-day'

/**
 * THE OPERATIONS CALENDAR, ITS PURE PART (founder directive of 5 December 2026, sections 7 and 9). One Melbourne day at
 * a time, chosen by the founder; within it, one tab per activity, each read from its own records for that day only, so
 * the page never loads the whole history to show one day. Week and month views give each day's counts and lead into the
 * day. The research behind the shape: C:/dev/EVIDENCE/EL-5DEC/admin-research/PRINCIPLES.md (tabs group related
 * content; progressive disclosure; a calendar picker for dates near today; paging on the server).
 */

const OPS_ZONE = 'Australia/Melbourne'
export const PAGE_SIZE = 50

export type DayTab = 'overview' | 'social' | 'email' | 'outreach' | 'events' | 'campaigns' | 'automation' | 'approvals' | 'exceptions'
export type DayView = 'day' | 'week' | 'month'

/** The day's tabs, in the directive's order, each with the capability its records need. */
export const DAY_TABS: readonly { readonly key: DayTab; readonly label: string; readonly capability: AdminCapability; readonly holds: string }[] = [
  { key: 'overview', label: 'Overview', capability: 'admin.dashboard.view', holds: 'the day in numbers, each leading to its tab' },
  { key: 'social', label: 'Social posts', capability: 'admin.network.manage', holds: 'posts due to publish or published this day, by platform' },
  { key: 'email', label: 'Email', capability: 'admin.network.manage', holds: 'newsletters, reminders, campaign emails and approved letters sent this day' },
  { key: 'outreach', label: 'Outreach', capability: 'admin.network.manage', holds: 'letters drafted, due or sent this day, and the replies received' },
  { key: 'events', label: 'Events', capability: 'admin.events.manage', holds: 'events starting, published or created this day' },
  { key: 'campaigns', label: 'Campaigns', capability: 'admin.network.manage', holds: 'campaigns created and newsletter editions sent this day' },
  { key: 'automation', label: 'Automation', capability: 'admin.dashboard.view', holds: 'every scheduled job: runs and failures this day' },
  { key: 'approvals', label: 'Approvals', capability: 'admin.network.manage', holds: 'approvals given this day, and what waits now' },
  { key: 'exceptions', label: 'Exceptions', capability: 'admin.dashboard.view', holds: 'failed runs, failed checks, held posts, failed letters and business mail due this day' },
]

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/** A YYYY-MM-DD the calendar can show (a real date from 2024 to 2100), else today in Melbourne. Pure. */
export function parseDay(value: string | undefined | null, now: Date): string {
  const m = DAY_RE.exec(value ?? '')
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
    const at = new Date(Date.UTC(y, mo - 1, d))
    if (y >= 2024 && y <= 2100 && at.getUTCFullYear() === y && at.getUTCMonth() === mo - 1 && at.getUTCDate() === d) return m[0]
  }
  return melbourneDay(now)
}

export function parseTab(value: string | undefined | null): DayTab {
  return DAY_TABS.some((t) => t.key === value) ? (value as DayTab) : 'overview'
}

export function parseView(value: string | undefined | null): DayView {
  return value === 'week' || value === 'month' ? value : 'day'
}

/** A page number from 1 to 2000, else 1. Pure. */
export function parsePage(value: string | undefined | null): number {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 && n <= 2000 ? n : 1
}

/** The day n days after (n may be negative). Pure. */
export function shiftDay(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Monday to Sunday of the week holding the day. Pure. */
export function weekOf(day: string): string[] {
  const weekday = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7 // Monday 0
  const monday = shiftDay(day, -weekday)
  return Array.from({ length: 7 }, (_, i) => shiftDay(monday, i))
}

/** The month holding the day, as Monday-first weeks; days outside the month are null. Pure. */
export function monthGrid(day: string): { readonly first: string; readonly last: string; readonly weeks: readonly (string | null)[][] } {
  const first = `${day.slice(0, 8)}01`
  const next = new Date(`${first}T12:00:00Z`)
  next.setUTCMonth(next.getUTCMonth() + 1)
  const last = dayBefore(next.toISOString().slice(0, 10))
  const weeks: (string | null)[][] = []
  let week: (string | null)[] = Array.from({ length: (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7 }, () => null)
  for (let d = first; d <= last; d = shiftDay(d, 1)) {
    week.push(d)
    if (week.length === 7) {
      weeks.push(week)
      week = []
    }
  }
  if (week.length > 0) weeks.push([...week, ...Array.from({ length: 7 - week.length }, () => null)])
  return { first, last, weeks }
}

/** The instants bounding a range of Melbourne days, first day's midnight to the midnight after the last. Pure. */
export function rangeBounds(firstDay: string, lastDay: string): { readonly from: string; readonly to: string } {
  return { from: melbourneDayBounds(firstDay).from, to: melbourneDayBounds(lastDay).to }
}

/** The day in words, as the founder reads it: 'Saturday 5 December 2026'. Pure. */
export function dayWords(day: string): string {
  return new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${day}T12:00:00Z`)).replace(',', '')
}

/** The month in words: 'December 2026'. Pure. */
export function monthWords(day: string): string {
  return new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${day}T12:00:00Z`))
}

/** A Melbourne time of day, 24 hour: '07:05'. Pure. */
export function melbourneTime(iso: string): string {
  return new Intl.DateTimeFormat('en-AU', { timeZone: OPS_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
}

/** A Melbourne date and time: '5 Dec 07:05', with the year when it is not the given day's year. Pure. */
export function melbourneStamp(iso: string, sameYearAs: string): string {
  const at = new Date(iso)
  const year = melbourneDay(at).slice(0, 4)
  const date = new Intl.DateTimeFormat('en-AU', { timeZone: OPS_ZONE, day: 'numeric', month: 'short', ...(year === sameYearAs.slice(0, 4) ? {} : { year: 'numeric' }) }).format(at)
  return `${date} ${melbourneTime(iso)}`
}

/** The calendar link for a day, tab and view, carrying only what differs from the defaults. Pure. */
export function calendarHref(input: { readonly day: string; readonly tab?: DayTab; readonly view?: DayView; readonly page?: number; readonly q?: string }): string {
  const p = new URLSearchParams({ date: input.day })
  if (input.view && input.view !== 'day') p.set('view', input.view)
  if (input.tab && input.tab !== 'overview') p.set('tab', input.tab)
  if (input.q) p.set('q', input.q)
  if (input.page && input.page > 1) p.set('page', String(input.page))
  return `/admin/calendar?${p.toString()}`
}

/** A search a person typed, kept to what a filter may carry: 80 characters, no PostgREST syntax. Pure. */
export function cleanQuery(value: string | undefined | null): string {
  return (value ?? '').replace(/[,()*%\\:"']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
}

/** The pages a list of `total` rows has, and whether a pager prints (GOV.UK: none for one page). Pure. */
export function pagesOf(total: number, pageSize: number = PAGE_SIZE): { readonly pages: number; readonly showPager: boolean } {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return { pages, showPager: pages > 1 }
}
