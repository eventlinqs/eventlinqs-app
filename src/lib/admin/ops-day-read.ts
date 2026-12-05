import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ChipTone } from '@/components/admin/ui/admin-kit'
import { melbourneDay, melbourneDayBounds } from '@/lib/listings/discovery-day'
import { classifyJob, dueBetween, parseCron, type JobVerdict } from '@/lib/ops/cron-schedule'
import { JOB_CATALOGUE, SCHEDULED_JOBS, type JobArea } from '@/lib/ops/job-catalogue'
import { countOf } from '@/lib/text/plural'
import { PAGE_SIZE, type DayTab } from './ops-day'

/**
 * THE OPERATIONS CALENDAR, ITS READS (founder directive of 5 December 2026, sections 7 to 9). Each tab of a day holds
 * one or more SOURCES: one table read on one of its own date columns for that Melbourne day only, counted and paged on
 * the server (50 rows a page), searched on the server where it has a name to search. A source names which date it is
 * read on, and every row shows its other dates beside it (created, due, published, sent), so the date an item was made
 * is never confused with the date it runs. A read that fails says so in its own place, never a calm zero. Service role
 * reads, behind the admin's own session and capability checks on the page.
 */

type Db = SupabaseClient
type R = Record<string, unknown>
type Answer = { data: unknown; count: number | null; error: { message: string } | null }
/** The part of PostgREST's filter builder these reads use; each method returns the builder, and it is awaited for its answer. */
interface Q extends PromiseLike<Answer> {
  eq(column: string, value: unknown): Q
  neq(column: string, value: unknown): Q
  not(column: string, operator: string, value: unknown): Q
  is(column: string, value: null | boolean): Q
  gte(column: string, value: string): Q
  lt(column: string, value: string): Q
  ilike(column: string, pattern: string): Q
  order(column: string, options: { ascending: boolean }): Q
  range(from: number, to: number): Q
}

export type DayRow = {
  readonly key: string
  readonly title: string
  readonly detail: string | null
  readonly chip: { readonly tone: ChipTone; readonly words: string }
  readonly times: readonly { readonly label: string; readonly at: string | null }[]
  readonly href: string | null
}

export type Source = {
  readonly key: string
  readonly tab: DayTab
  readonly label: string
  /** What the day is read on, said on the page: "Due this day". */
  readonly readOn: string
  readonly table: string
  readonly at: string
  readonly select: string
  readonly countColumn?: string
  readonly where?: (q: Q) => Q
  readonly search?: string
  readonly row: (r: R) => DayRow
}

const chip = (tone: ChipTone, words: string) => ({ tone, words })
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v))
const words = (v: unknown): string => str(v).replace(/[_-]+/g, ' ').trim()
const cap = (v: unknown): string => {
  const w = words(v)
  return w ? w[0].toUpperCase() + w.slice(1) : ''
}
const clip = (v: unknown, n = 160): string | null => {
  const t = str(v).replace(/\s+/g, ' ').trim()
  if (!t) return null
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}
const one = (v: unknown): R | null => (Array.isArray(v) ? ((v[0] as R) ?? null) : ((v as R) ?? null))
const at = (r: R, col: string): string | null => (r[col] ? str(r[col]) : null)

function pieceTitle(piece: R | null, platform?: unknown): string {
  const kind = cap(piece?.kind) || 'Post'
  const city = piece?.city ? ` for ${cap(piece.city)}` : ''
  return `${kind}${city}${platform ? ` on ${cap(platform)}` : ''}`
}

function scheduleChip(state: unknown) {
  const word = str(state)
  if (word === 'published') return chip('ok', 'Published')
  if (word === 'scheduled') return chip('waits', 'Scheduled')
  if (word === 'held') return chip('fault', 'Held')
  if (word === 'expired') return chip('off', 'Expired')
  return chip('info', cap(word) || 'Unknown')
}

function touchChip(state: unknown) {
  const word = str(state)
  if (word === 'sent') return chip('ok', 'Sent')
  if (word === 'failed') return chip('fault', 'Failed')
  if (word === 'void') return chip('off', 'Withdrawn')
  if (word === 'queued') return chip('waits', 'Queued')
  return chip('waits', cap(word) || 'Unknown')
}

function eventChip(status: unknown) {
  const word = str(status)
  if (word === 'published') return chip('ok', 'Published')
  if (word === 'cancelled') return chip('fault', 'Cancelled')
  if (word === 'draft' || word === 'archived' || word === 'ended') return chip('off', cap(word))
  return chip('waits', cap(word) || 'Unknown')
}

/** The organiser a contact belongs to: its name, the person, the address, and the CRM record's link. */
function contactOf(v: unknown): { name: string; address: string | null; href: string | null } {
  const c = one(v)
  const o = one(c?.organisers)
  const name = str(o?.name) || str(c?.person_name) || 'An organiser'
  return { name, address: c?.address ? str(c.address) : null, href: c?.organiser_id ? `/admin/crm/organisers/${str(c.organiser_id)}` : null }
}

const CONTACT = 'organiser_contacts(person_name, address, organiser_id, organisers(name))'

const SCHEDULE_ROW = (r: R): DayRow => ({
  key: str(r.id),
  title: pieceTitle(one(r.social_pieces), r.platform),
  detail: clip(r.held_reason) ?? clip(one(r.social_pieces)?.purpose),
  chip: scheduleChip(r.state),
  times: [
    { label: 'Created', at: at(r, 'created_at') },
    { label: 'Due', at: at(r, 'go_at') },
    { label: 'Published', at: at(r, 'published_at') },
  ],
  href: r.piece_id ? `/admin/social/piece/${str(r.piece_id)}` : null,
})
const SCHEDULE_SELECT = 'id, piece_id, platform, state, go_at, published_at, held_reason, created_at, social_pieces(kind, city, purpose)'

const TOUCH_ROW = (r: R): DayRow => {
  const c = contactOf(r.organiser_contacts)
  return {
    key: str(r.id),
    title: c.name,
    detail: [clip(r.subject, 120) ?? cap(r.purpose), c.address ? `to ${c.address}` : null, r.failed_reason ? `failed: ${clip(r.failed_reason, 120)}` : null].filter(Boolean).join(' · ') || null,
    chip: touchChip(r.state),
    times: [
      { label: 'Drafted', at: at(r, 'drafted_at') },
      { label: 'Due', at: at(r, 'scheduled_for') },
      { label: 'Sent', at: at(r, 'sent_at') },
    ],
    href: c.href,
  }
}
const TOUCH_SELECT = `id, state, subject, purpose, comms_subtype, drafted_at, scheduled_for, sending_at, sent_at, failed_reason, ${CONTACT}`

const RUN_ROW = (r: R): DayRow => ({
  key: str(r.id),
  title: str(r.job),
  detail: clip(r.summary),
  chip: r.ok ? chip('ok', `HTTP ${str(r.http_status)}`) : chip('fault', `HTTP ${str(r.http_status)}`),
  times: [
    { label: 'Started', at: at(r, 'started_at') },
    { label: 'Ended', at: at(r, 'ended_at') },
  ],
  href: `/admin/automation/jobs/${encodeURIComponent(str(r.job))}`,
})

const PHASE_ROW = (r: R): DayRow => ({
  key: str(r.id),
  title: `${cap(r.phase)} (${words(r.ride)})`,
  detail: clip(r.result),
  chip: r.failed ? chip('fault', 'Failed') : chip('ok', 'Done'),
  times: [
    { label: 'Started', at: at(r, 'started_at') },
    { label: 'Ended', at: at(r, 'ended_at') },
  ],
  href: null,
})

const SENTINEL_ROW = (r: R): DayRow => ({
  key: str(r.id),
  title: `${cap(r.sentinel)} sentinel`,
  detail: r.ok ? 'every check passed' : `${countOf(Number(r.failing) || 0, 'check')} failing`,
  chip: r.ok ? chip('ok', 'Passed') : chip('fault', 'Failing'),
  times: [{ label: 'Ran', at: at(r, 'ran_at') }],
  href: '/admin/health',
})

const LETTER_APPROVAL_ROW = (r: R): DayRow => {
  const c = contactOf(r.organiser_contacts)
  return {
    key: str(r.id),
    title: `Letter to ${c.name}`,
    detail: [`from ${str(r.mailbox)}`, c.address ? `to ${c.address}` : null, r.refused_because ? `refused: ${clip(r.refused_because, 120)}` : null].filter(Boolean).join(' · '),
    chip: r.sent_at ? chip('ok', 'Sent') : r.refused_because ? chip('fault', 'Refused') : chip('waits', 'Approved'),
    times: [
      { label: 'Approved', at: at(r, 'approved_at') },
      { label: 'Sent', at: at(r, 'sent_at') },
    ],
    href: c.href,
  }
}
const LETTER_APPROVAL_SELECT = `id, mailbox, approved_at, sent_at, refused_because, ${CONTACT}`

/** A newsletter send opens the edition as it was sent: its web copy, drawn by the builder the send used. */
export function newsletterHref(r: R): string | null {
  const edition = str(r.edition)
  const city = str(r.city_slug)
  const sent = r.sent_at ? new Date(str(r.sent_at)) : null
  if ((edition !== 'week' && edition !== 'weekend') || !/^[a-z0-9-]+$/.test(city) || !sent || Number.isNaN(sent.getTime())) return null
  return `/newsletter/${edition}/${city}/${melbourneDay(sent)}`
}

/** Every source the calendar reads, by tab, in the order each tab shows them. */
export const SOURCES: readonly Source[] = [
  // SOCIAL
  { key: 'due', tab: 'social', label: 'Due', readOn: 'Due to publish this day', table: 'social_piece_schedules', at: 'go_at', select: SCHEDULE_SELECT, row: SCHEDULE_ROW },
  { key: 'published', tab: 'social', label: 'Published', readOn: 'Published this day', table: 'social_piece_schedules', at: 'published_at', select: SCHEDULE_SELECT, row: SCHEDULE_ROW },
  {
    key: 'posted', tab: 'social', label: 'Posting records', readOn: 'Posted this day (the platform’s own record)', table: 'social_piece_postings', at: 'posted_at',
    // Public posts only: a partner kit marked sent by hand is a posting row with post_url 'sent', and whether a kit went
    // is decided in src/lib/social/kit-sent.ts alone (scripts/guards/kit-sent-reads-the-touch.mjs).
    where: (q) => q.neq('post_url', 'sent'),
    select: 'id, piece_id, platform, post_url, posted_at, recorded_at, social_pieces(kind, city)',
    row: (r) => ({ key: str(r.id), title: pieceTitle(one(r.social_pieces), r.platform), detail: clip(r.post_url), chip: chip('ok', 'Posted'), times: [{ label: 'Posted', at: at(r, 'posted_at') }, { label: 'Recorded', at: at(r, 'recorded_at') }], href: `/admin/social/piece/${str(r.piece_id)}` }),
  },
  // EMAIL
  {
    key: 'newsletters', tab: 'email', label: 'Newsletters', readOn: 'Sent this day', table: 'digest_sends', at: 'sent_at', select: 'id, city_slug, edition, recipient_count, event_count, sent_at, completed_at', search: 'city_slug',
    row: (r) => ({ key: str(r.id), title: `${cap(r.edition)} newsletter, ${cap(r.city_slug)}`, detail: `${str(r.recipient_count)} recipients, ${str(r.event_count)} events`, chip: r.completed_at ? chip('ok', 'Sent') : chip('waits', 'Sending'), times: [{ label: 'Started', at: at(r, 'sent_at') }, { label: 'Completed', at: at(r, 'completed_at') }], href: newsletterHref(r) }),
  },
  {
    key: 'platform', tab: 'email', label: 'Platform notices', readOn: 'Occurred this day', table: 'platform_notifications', at: 'occurred_at', select: 'id, kind, summary, delivery_state, channel, sent_at, occurred_at, last_error, admin_path', search: 'summary',
    row: (r) => ({
      key: str(r.id), title: cap(r.kind), detail: [clip(r.summary, 140), r.last_error ? `error: ${clip(r.last_error, 100)}` : null].filter(Boolean).join(' · ') || null,
      chip: r.delivery_state === 'sent' ? chip('ok', `Sent${r.channel ? ` by ${str(r.channel)}` : ''}`) : r.delivery_state === 'failed' ? chip('fault', 'Failed') : chip('waits', cap(r.delivery_state)),
      times: [{ label: 'Occurred', at: at(r, 'occurred_at') }, { label: 'Sent', at: at(r, 'sent_at') }], href: str(r.admin_path).startsWith('/admin') ? str(r.admin_path) : null,
    }),
  },
  {
    key: 'sales', tab: 'email', label: 'Organiser sales digests', readOn: 'Sent this day', table: 'organiser_sales_digest_sends', at: 'sent_at', countColumn: 'organisation_id', select: 'organisation_id, digest_date, sent_at',
    row: (r) => ({ key: `${str(r.organisation_id)}:${str(r.digest_date)}`, title: 'Daily sales digest', detail: `for ${str(r.digest_date)}`, chip: chip('ok', 'Sent'), times: [{ label: 'Sent', at: at(r, 'sent_at') }], href: `/admin/organisers/${str(r.organisation_id)}` }),
  },
  {
    key: 'reminders', tab: 'email', label: 'Reminders', readOn: 'Claimed for sending this day', table: 'event_reminder_sends', at: 'claimed_at', select: 'id, kind, claimed_at, sent_at, error',
    row: (r) => ({ key: str(r.id), title: `${cap(r.kind)} reminder`, detail: r.error ? `error: ${clip(r.error, 140)}` : null, chip: r.sent_at ? chip('ok', 'Sent') : r.error ? chip('fault', 'Failed') : chip('waits', 'Sending'), times: [{ label: 'Claimed', at: at(r, 'claimed_at') }, { label: 'Sent', at: at(r, 'sent_at') }], href: null }),
  },
  {
    key: 'notifications', tab: 'email', label: 'Audience emails', readOn: 'Sent this day', table: 'notifications', at: 'sent_at', select: 'id, type, comms_category, sent_at, opened_at, created_at, event_id', where: (q) => q.eq('channel', 'email'),
    row: (r) => ({ key: str(r.id), title: cap(r.type), detail: r.comms_category ? `category ${str(r.comms_category)}` : null, chip: r.opened_at ? chip('ok', 'Opened') : chip('info', 'Sent'), times: [{ label: 'Created', at: at(r, 'created_at') }, { label: 'Sent', at: at(r, 'sent_at') }, { label: 'Opened', at: at(r, 'opened_at') }], href: r.event_id ? `/admin/events/${str(r.event_id)}` : null }),
  },
  {
    key: 'marketing', tab: 'email', label: 'Campaign emails', readOn: 'Sent this day', table: 'marketing_send', at: 'sent_at', select: 'id, rendered_subject, destination, state, sent_at, delivered_at, bounced_at, complained_at, campaign_id, created_at', search: 'rendered_subject',
    row: (r) => ({
      key: str(r.id), title: clip(r.rendered_subject, 100) ?? 'Campaign email', detail: `to ${str(r.destination)}`,
      chip: r.bounced_at ? chip('fault', 'Bounced') : r.complained_at ? chip('fault', 'Complaint') : r.delivered_at ? chip('ok', 'Delivered') : chip('info', cap(r.state)),
      times: [{ label: 'Created', at: at(r, 'created_at') }, { label: 'Sent', at: at(r, 'sent_at') }, { label: 'Delivered', at: at(r, 'delivered_at') }], href: `/admin/campaigns/${str(r.campaign_id)}/proof`,
    }),
  },
  { key: 'letters', tab: 'email', label: 'Approved letters', readOn: 'Sent this day', table: 'comms_send_approvals', at: 'sent_at', select: LETTER_APPROVAL_SELECT, row: LETTER_APPROVAL_ROW },
  // OUTREACH
  { key: 'sent', tab: 'outreach', label: 'Sent', readOn: 'Sent this day', table: 'outreach_touches', at: 'sent_at', select: TOUCH_SELECT, where: (q) => q.eq('state', 'sent'), search: 'subject', row: TOUCH_ROW },
  { key: 'due', tab: 'outreach', label: 'Due', readOn: 'Queued to send this day', table: 'outreach_touches', at: 'scheduled_for', select: TOUCH_SELECT, where: (q) => q.eq('state', 'queued'), search: 'subject', row: TOUCH_ROW },
  { key: 'drafted', tab: 'outreach', label: 'Drafted', readOn: 'Drafted this day', table: 'outreach_touches', at: 'drafted_at', select: TOUCH_SELECT, search: 'subject', row: TOUCH_ROW },
  {
    key: 'replies', tab: 'outreach', label: 'Replies', readOn: 'Received this day', table: 'outreach_replies', at: 'received_at', select: `id, received_at, outcome, wording, needs_lawal, ${CONTACT}`,
    row: (r) => {
      const c = contactOf(r.organiser_contacts)
      return { key: str(r.id), title: c.name, detail: clip(r.wording, 160), chip: r.needs_lawal ? chip('waits', 'Needs you') : chip('ok', cap(r.outcome) || 'Read'), times: [{ label: 'Received', at: at(r, 'received_at') }], href: c.href }
    },
  },
  // EVENTS
  ...(['starts', 'published', 'created'] as const).map(
    (kind): Source => ({
      key: kind, tab: 'events', label: kind === 'starts' ? 'Starting' : kind === 'published' ? 'Published' : 'Created',
      readOn: kind === 'starts' ? 'Starting this day' : kind === 'published' ? 'Published this day' : 'Created this day',
      table: 'events', at: kind === 'starts' ? 'start_date' : kind === 'published' ? 'published_at' : 'created_at',
      select: 'id, title, status, venue_city, start_date, published_at, created_at', search: 'title',
      row: (r) => ({ key: str(r.id), title: str(r.title) || 'Untitled event', detail: r.venue_city ? str(r.venue_city) : null, chip: eventChip(r.status), times: [{ label: 'Created', at: at(r, 'created_at') }, { label: 'Published', at: at(r, 'published_at') }, { label: 'Starts', at: at(r, 'start_date') }], href: `/admin/events/${str(r.id)}` }),
    }),
  ),
  // CAMPAIGNS
  {
    key: 'marketing', tab: 'campaigns', label: 'Email campaigns', readOn: 'Created this day', table: 'marketing_campaign', at: 'created_at', select: 'id, name, state, reference, created_at', search: 'name',
    row: (r) => ({ key: str(r.id), title: str(r.name) || str(r.reference), detail: str(r.reference) || null, chip: chip('info', cap(r.state)), times: [{ label: 'Created', at: at(r, 'created_at') }], href: `/admin/campaigns/${str(r.id)}/proof` }),
  },
  {
    key: 'social', tab: 'campaigns', label: 'Social weeks', readOn: 'Planned this day', table: 'social_campaigns', at: 'planned_at', select: 'id, week_start, planned_at',
    row: (r) => ({ key: str(r.id), title: `Social week from ${str(r.week_start)}`, detail: null, chip: chip('ok', 'Planned'), times: [{ label: 'Planned', at: at(r, 'planned_at') }], href: '/admin/social' }),
  },
  {
    key: 'paid', tab: 'campaigns', label: 'Paid campaigns', readOn: 'Created this day', table: 'paid_campaigns', at: 'created_at', select: 'id, objective, status, status_reason, budget_cents, city_slug, created_at, approved_at',
    row: (r) => ({ key: str(r.id), title: cap(r.objective) || 'Paid campaign', detail: [r.city_slug ? cap(r.city_slug) : null, `budget $${(Number(r.budget_cents ?? 0) / 100).toFixed(2)}`, clip(r.status_reason, 100)].filter(Boolean).join(' · '), chip: chip(r.approved_at ? 'ok' : 'waits', cap(r.status)), times: [{ label: 'Created', at: at(r, 'created_at') }, { label: 'Approved', at: at(r, 'approved_at') }], href: null }),
  },
  // AUTOMATION (the first, 'jobs', is read by readJobsOfDay below)
  { key: 'runs', tab: 'automation', label: 'Every run', readOn: 'Started this day', table: 'cron_runs', at: 'started_at', select: 'id, job, started_at, ended_at, http_status, ok, summary', search: 'job', row: RUN_ROW },
  { key: 'phases', tab: 'automation', label: 'Timetable phases', readOn: 'Started this day', table: 'ops_phase_runs', at: 'started_at', select: 'id, phase, ride, started_at, ended_at, result, failed', search: 'phase', row: PHASE_ROW },
  {
    key: 'publish', tab: 'automation', label: 'Social publish runs', readOn: 'Started this day', table: 'social_publish_runs', at: 'started_at', select: 'id, started_at, ended_at, ok, result, published, held, failed, due',
    row: (r) => ({ key: str(r.id), title: 'Social publish run', detail: `${str(r.due)} due, ${str(r.published)} published, ${str(r.held)} held, ${str(r.failed)} failed${r.result ? ` · ${clip(r.result, 100)}` : ''}`, chip: r.ok ? chip('ok', 'Done') : chip('fault', 'Failed'), times: [{ label: 'Started', at: at(r, 'started_at') }, { label: 'Ended', at: at(r, 'ended_at') }], href: '/admin/social' }),
  },
  { key: 'checks', tab: 'automation', label: 'Health checks', readOn: 'Ran this day', table: 'health_sentinel_runs', at: 'ran_at', select: 'id, sentinel, ran_at, ok, failing', search: 'sentinel', row: SENTINEL_ROW },
  // APPROVALS
  {
    key: 'social', tab: 'approvals', label: 'Social posts', readOn: 'Approved this day', table: 'social_piece_approvals', at: 'approved_at', select: 'id, piece_id, revision, approved_at, social_pieces(kind, city)',
    row: (r) => ({ key: str(r.id), title: pieceTitle(one(r.social_pieces)), detail: `drawing ${str(r.revision)}`, chip: chip('ok', 'Approved'), times: [{ label: 'Approved', at: at(r, 'approved_at') }], href: `/admin/social/piece/${str(r.piece_id)}` }),
  },
  { key: 'letters', tab: 'approvals', label: 'Letters', readOn: 'Approved this day', table: 'comms_send_approvals', at: 'approved_at', select: LETTER_APPROVAL_SELECT, row: LETTER_APPROVAL_ROW },
  {
    key: 'plays', tab: 'approvals', label: 'Outreach plays', readOn: 'Approved this day', table: 'outreach_plays', at: 'approved_at', select: 'id, name, state, approved_at, created_at',
    row: (r) => ({ key: str(r.id), title: str(r.name), detail: null, chip: chip(r.state === 'paused' ? 'off' : 'ok', cap(r.state)), times: [{ label: 'Created', at: at(r, 'created_at') }, { label: 'Approved', at: at(r, 'approved_at') }], href: '/admin/acquisition' }),
  },
  {
    key: 'roundups', tab: 'approvals', label: 'Weekly roundups', readOn: 'Approved this day', table: 'roundup_approvals', at: 'approved_at', select: 'id, city_slug, period_start, event_count, approved_at',
    row: (r) => ({ key: str(r.id), title: `Roundup, ${cap(r.city_slug)}`, detail: `week from ${str(r.period_start)}, ${str(r.event_count)} events`, chip: chip('ok', 'Approved'), times: [{ label: 'Approved', at: at(r, 'approved_at') }], href: '/admin/roundup' }),
  },
  {
    key: 'campaigns', tab: 'approvals', label: 'Campaign sends', readOn: 'Approved this day', table: 'marketing_send_approval', at: 'approved_at', select: 'id, campaign_id, approved_at',
    row: (r) => ({ key: str(r.id), title: 'Campaign send', detail: null, chip: chip('ok', 'Approved'), times: [{ label: 'Approved', at: at(r, 'approved_at') }], href: `/admin/campaigns/${str(r.campaign_id)}/proof` }),
  },
  // EXCEPTIONS
  { key: 'runs', tab: 'exceptions', label: 'Failed job runs', readOn: 'Started this day', table: 'cron_runs', at: 'started_at', select: 'id, job, started_at, ended_at, http_status, ok, summary', where: (q) => q.eq('ok', false), search: 'job', row: RUN_ROW },
  { key: 'phases', tab: 'exceptions', label: 'Failed phases', readOn: 'Started this day', table: 'ops_phase_runs', at: 'started_at', select: 'id, phase, ride, started_at, ended_at, result, failed', where: (q) => q.eq('failed', true), row: PHASE_ROW },
  { key: 'checks', tab: 'exceptions', label: 'Failed checks', readOn: 'Ran this day', table: 'health_sentinel_runs', at: 'ran_at', select: 'id, sentinel, ran_at, ok, failing', where: (q) => q.eq('ok', false), row: SENTINEL_ROW },
  { key: 'held', tab: 'exceptions', label: 'Held posts', readOn: 'Due this day', table: 'social_piece_schedules', at: 'go_at', select: SCHEDULE_SELECT, where: (q) => q.eq('state', 'held'), row: SCHEDULE_ROW },
  { key: 'letters', tab: 'exceptions', label: 'Failed letters', readOn: 'Sending this day', table: 'outreach_touches', at: 'sending_at', select: TOUCH_SELECT, where: (q) => q.not('failed_reason', 'is', null), row: TOUCH_ROW },
  {
    key: 'bounces', tab: 'exceptions', label: 'Bounces and complaints', readOn: 'Occurred this day', table: 'outreach_delivery_events', at: 'occurred_at', select: 'id, kind, detail, occurred_at, touch_id',
    row: (r) => ({ key: str(r.id), title: cap(r.kind), detail: clip(r.detail, 160), chip: chip('fault', cap(r.kind)), times: [{ label: 'Occurred', at: at(r, 'occurred_at') }], href: null }),
  },
  {
    key: 'notices', tab: 'exceptions', label: 'Failed notices', readOn: 'Occurred this day', table: 'platform_notifications', at: 'occurred_at', select: 'id, kind, summary, delivery_state, last_error, occurred_at, admin_path', where: (q) => q.eq('delivery_state', 'failed'),
    row: (r) => ({ key: str(r.id), title: cap(r.kind), detail: [clip(r.summary, 120), r.last_error ? `error: ${clip(r.last_error, 100)}` : null].filter(Boolean).join(' · '), chip: chip('fault', 'Failed'), times: [{ label: 'Occurred', at: at(r, 'occurred_at') }], href: str(r.admin_path).startsWith('/admin') ? str(r.admin_path) : null }),
  },
  {
    key: 'reminders', tab: 'exceptions', label: 'Failed reminders', readOn: 'Claimed this day', table: 'event_reminder_sends', at: 'claimed_at', select: 'id, kind, claimed_at, sent_at, error', where: (q) => q.not('error', 'is', null),
    row: (r) => ({ key: str(r.id), title: `${cap(r.kind)} reminder`, detail: clip(r.error, 160), chip: chip('fault', 'Failed'), times: [{ label: 'Claimed', at: at(r, 'claimed_at') }], href: null }),
  },
  {
    // THE BUSINESS INBOX (master order section 9: deadlines 'shown in the admin day view and Exceptions'): each message
    // waiting for a person whose deadline falls this day; past it, it reads Missed.
    key: 'business_mail', tab: 'exceptions', label: 'Business mail due', readOn: 'Due this day', table: 'outreach_message_mailboxes', at: 'deadline_at',
    select: 'internet_message_id, mailbox, inbox_class, inbox_from, subject, deadline_at, deadline_stated, only_lawal, step, message_at, handled_at',
    countColumn: 'internet_message_id',
    where: (q) => q.is('handled_at', null).not('inbox_class', 'is', null),
    row: (r) => ({
      key: str(r.internet_message_id),
      title: `${str(r.inbox_from) || 'A person'}: ${clip(r.subject, 120) ?? '(no subject)'}`,
      detail: [r.only_lawal ? 'Only Lawal' : null, clip(r.step, 140), str(r.mailbox)].filter(Boolean).join(' · '),
      chip: Date.parse(str(r.deadline_at)) <= Date.now() ? chip('fault', 'Missed') : chip('waits', r.deadline_stated ? 'Deadline' : 'Answer time'),
      times: [{ label: 'Received', at: at(r, 'message_at') }, { label: 'Due', at: at(r, 'deadline_at') }],
      href: '/admin/accounts',
    }),
  },
]

/** The sources of a tab, in order; the automation tab leads with every job, read by readJobsOfDay. */
export function sourcesOf(tab: DayTab): Source[] {
  return SOURCES.filter((s) => s.tab === tab)
}

function ranged(db: Db, s: Source, from: string, to: string, select: string, opts: { count: 'exact'; head?: boolean }): Q {
  const q = (db.from(s.table).select(select, opts) as unknown as Q).gte(s.at, from).lt(s.at, to)
  return s.where ? s.where(q) : q
}

/** Each source's count for the day, read alone; a failed count is named. */
export async function readSourceCounts(db: Db, sources: readonly Source[], day: string): Promise<{ readonly key: string; readonly label: string; readonly count: number | null; readonly failed: string | null }[]> {
  const { from, to } = melbourneDayBounds(day)
  return Promise.all(
    sources.map(async (s) => {
      const { count, error } = await ranged(db, s, from, to, s.countColumn ?? 'id', { count: 'exact', head: true })
      return { key: s.key, label: s.label, count: error ? null : (count ?? 0), failed: error ? error.message : null }
    }),
  )
}

/** One page of a source's rows for the day, oldest first, searched on the server when asked. */
export async function readSourcePage(db: Db, s: Source, day: string, page: number, query: string): Promise<{ readonly rows: DayRow[]; readonly total: number; readonly failed: string | null }> {
  const { from, to } = melbourneDayBounds(day)
  let q = ranged(db, s, from, to, s.select, { count: 'exact' })
  if (query && s.search) q = q.ilike(s.search, `%${query}%`)
  const start = (page - 1) * PAGE_SIZE
  const { data, count, error } = await q.order(s.at, { ascending: true }).range(start, start + PAGE_SIZE - 1)
  if (error) return { rows: [], total: 0, failed: error.message }
  return { rows: ((data ?? []) as R[]).map(s.row), total: count ?? 0, failed: null }
}

export type JobOfDay = {
  readonly job: string
  readonly area: JobArea | 'Unlisted'
  readonly purpose: string
  readonly schedule: string
  readonly due: number
  readonly runs: number
  readonly failed: number
  readonly lastAt: string | null
  readonly lastOk: boolean | null
  readonly verdict: JobVerdict
}

type Summary = { job: string; runs: number; failed: number; last_at: string | null; last_ok: boolean | null; last_success_at: string | null }

/** The ledger's first run, or null when it has none yet: before it, a silent job is Unverified, never Failed. */
export async function readLedgerSince(db: Db): Promise<Date | null> {
  const { data, error } = await db.from('cron_runs').select('started_at').order('started_at', { ascending: true }).limit(1)
  if (error) throw new Error(`cron_runs could not be read: ${error.message}`)
  const first = (data as { started_at: string }[] | null)?.[0]?.started_at
  return first ? new Date(first) : null
}

/** Each job's runs between two instants, one query (admin_cron_run_summary). */
async function readRunSummary(db: Db, from: string, to: string): Promise<Map<string, Summary>> {
  const { data, error } = await db.rpc('admin_cron_run_summary', { p_from: from, p_to: to })
  if (error) throw new Error(`the job runs could not be read: ${error.message}`)
  return new Map(((data ?? []) as Summary[]).map((s) => [s.job, s]))
}

/** Every scheduled job judged over the part of the day that has passed: due runs against recorded runs. */
export async function readJobsOfDay(db: Db, day: string, now: Date): Promise<JobOfDay[]> {
  const { from, to } = melbourneDayBounds(day)
  return readJobsBetween(db, new Date(from), new Date(Math.min(Date.parse(to), now.getTime())))
}

/** Every scheduled job judged between two instants (the end no later than now): due runs against recorded runs. */
export async function readJobsBetween(db: Db, start: Date, end: Date): Promise<JobOfDay[]> {
  const [summary, ledgerSince] = await Promise.all([readRunSummary(db, start.toISOString(), end.toISOString()), readLedgerSince(db)])
  const ORDER: readonly JobVerdict[] = ['FAIL', 'PARTIAL', 'UNVERIFIED', 'BLOCKED_EXTERNAL', 'BLOCKED_AUTHORITY', 'NO_ELIGIBLE_INPUT', 'PASS', 'NOT_DUE']
  return SCHEDULED_JOBS.map(({ job, schedule }) => {
    const s = summary.get(job)
    const due = end > start ? dueBetween(parseCron(schedule), start, end) : 0
    const verdict = classifyJob({ due, runs: s?.runs ?? 0, failed: s?.failed ?? 0, lastOk: s?.last_ok ?? null, ledgerSince, windowStart: start })
    const entry = JOB_CATALOGUE[job]
    return { job, area: entry?.area ?? 'Unlisted', purpose: entry?.purpose ?? 'Not in the job catalogue.', schedule, due, runs: s?.runs ?? 0, failed: s?.failed ?? 0, lastAt: s?.last_at ?? null, lastOk: s?.last_ok ?? null, verdict }
  }).sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) || a.job.localeCompare(b.job))
}

export type DayCounts = {
  readonly day: string
  readonly posts_due: number
  readonly posts_published: number
  readonly letters_sent: number
  readonly replies: number
  readonly events_starting: number
  readonly events_published: number
  readonly emails_sent: number
  readonly runs: number
  readonly runs_failed: number
  readonly checks_failed: number
  readonly phases_failed: number
  readonly approvals: number
}

/** Each Melbourne day's counts from first to last (at most 63 days), one query (admin_day_counts). */
export async function readDayCounts(db: Db, first: string, last: string): Promise<DayCounts[]> {
  const { data, error } = await db.rpc('admin_day_counts', { p_first: first, p_last: last })
  if (error) throw new Error(`the day counts could not be read: ${error.message}`)
  return ((data ?? []) as DayCounts[]).map((d) => ({ ...d, day: String(d.day).slice(0, 10) }))
}
