import type { SupabaseClient } from '@supabase/supabase-js'
import { failureOf } from './correction'
import { applyPublicEventVisibility } from '@/lib/events/public-visibility'

/**
 * M6, THE ADVANCE APPROVAL WORKFLOW'S TWO DAILY GUARDS (Lawal's directive of 12:35 on 27 November 2026, the PM's 12:55,
 * items 4, 6 and 7). Founder approval and the image rights gates are unchanged; nothing here approves or posts.
 *   - A piece still unapproved 24 hours and 3 hours before its slot is named again to hello@ (reminderDue).
 *   - Every day at 21:00 what was scheduled to now is compared with what was published; every gap is a FAILURE with its
 *     reason; a day with no content planned is not a failure (Lawal's version 2 of 16:00) (publishedCheck).
 */

type Db = SupabaseClient

/** Which reminder an unapproved piece is due this hour, by its slot: 24 or 3 hours ahead, else none. Pure. */
export function reminderDue(slotIso: string, now: Date): 24 | 3 | null {
  const hours = (Date.parse(slotIso) - now.getTime()) / 3_600_000
  if (hours > 23 && hours <= 24) return 24
  if (hours > 2 && hours <= 3) return 3
  return null
}

export type ScheduleRow = { readonly label: string; readonly platform: string; readonly goAt: string; readonly state: string; readonly heldReason: string | null }

/** The 21:00 line and whether the day failed: every PLANNED post scheduled to now that did not publish. Pure. */
export function publishedCheck(rows: readonly ScheduleRow[], now: Date): { readonly line: string; readonly failures: string[]; readonly failed: boolean } {
  const due = rows.filter((r) => Date.parse(r.goAt) <= now.getTime())
  const published = due.filter((r) => r.state === 'published')
  const failures = due
    .filter((r) => r.state !== 'published')
    .map((r) => `${r.label} on ${r.platform}, due ${new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(r.goAt))}: ${r.state}${r.heldReason ? `, ${r.heldReason}` : ''}`)
  const line = `published check: ${due.length} scheduled to now, ${published.length} published${failures.length ? `; FAILURE: ${failures.join('; ')}` : '; every scheduled post published'}`
  return { line, failures, failed: failures.length > 0 }
}

/**
 * EVERY POST THAT DID NOT PUBLISH, BY NAME (the PM's 22:50 of 28 November 2026, fix (c)): one held or withdrawn at any
 * hour, and one past its slot that did not go, each as "<label> on <network>, due <day> <time>: <state>" in slot order;
 * a post that went, and one still to come, is none. The daily state names these and never reads ALL GREEN beside one
 * (the 13:58 email of 28 November led with ALL GREEN beside four held). Pure.
 */
export function notPublishedNames(rows: readonly ScheduleRow[], now: Date): string[] {
  const day = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short' })
  const clock = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  return rows
    .filter((r) => r.state !== 'published' && (Date.parse(r.goAt) <= now.getTime() || r.state === 'held' || r.state === 'expired'))
    .sort((a, b) => Date.parse(a.goAt) - Date.parse(b.goAt))
    .map((r) => `${r.label} on ${r.platform}, due ${day.format(new Date(r.goAt))} ${clock.format(new Date(r.goAt))}: ${r.state}`)
}

const LABEL = (p: { kind: string; city: string; partner_name: string | null }) => `${p.kind.replace(/_/g, ' ')}${p.partner_name ? `, ${p.partner_name}` : ''}, ${p.city}`

/**
 * The whole of today's (Melbourne) schedule with its pieces' labels; publishedCheck picks the rows due by now. It reads
 * the whole day, never 'up to now': this check fires nothing, it reports, so it is no reader of a passed slot (the class
 * test in tests/unit/ops/stale-slot.test.ts). A read that fails throws.
 */
export async function readTodaySchedule(db: Db, dayStart: Date): Promise<ScheduleRow[]> {
  const dayEnd = new Date(dayStart.getTime() + 24 * 3_600_000)
  const s = await db.from('social_piece_schedules').select('piece_id, platform, go_at, state, held_reason').gte('go_at', dayStart.toISOString()).lt('go_at', dayEnd.toISOString()).limit(500)
  if (s.error) throw new Error(`today's schedule could not be read: ${s.error.message}`)
  const rows = (s.data ?? []) as { piece_id: string; platform: string; go_at: string; state: string; held_reason: string | null }[]
  const ids = [...new Set(rows.map((r) => r.piece_id))]
  const p = ids.length ? await db.from('social_pieces').select('id, kind, city, partner_name').in('id', ids) : { data: [], error: null }
  if (p.error) throw new Error(`today's pieces could not be read: ${p.error.message}`)
  const label = new Map(((p.data ?? []) as { id: string; kind: string; city: string; partner_name: string | null }[]).map((x) => [x.id, LABEL(x)]))
  return rows.map((r) => ({ label: label.get(r.piece_id) ?? 'a piece', platform: r.platform, goAt: r.go_at, state: r.state, heldReason: r.held_reason }))
}

/** The unapproved pieces whose slot is 24 or 3 hours away this hour, by name. A read that fails throws. */
export async function readRemindersDue(db: Db, pieceIds: readonly string[], now: Date): Promise<string[]> {
  if (pieceIds.length === 0) return []
  const p = await db.from('social_pieces').select('id, kind, city, partner_name, planned_at').in('id', [...pieceIds])
  if (p.error) throw new Error(`the unapproved pieces' slots could not be read: ${p.error.message}`)
  return ((p.data ?? []) as { id: string; kind: string; city: string; partner_name: string | null; planned_at: string | null }[])
    .flatMap((x) => {
      const due = x.planned_at ? reminderDue(x.planned_at, now) : null
      return due ? [`${LABEL(x)} (its slot in ${due} hours)`] : []
    })
}

/**
 * THE DAY'S VERDICT, JUDGED AGAINST ITS OPPORTUNITIES (the marketplace intelligence of 5 December 2026, section 22: 'A day
 * with no publications despite numerous relevant eligible opportunities is an operational failure requiring
 * investigation. A day with genuinely insufficient eligible opportunities must be distinguished from production
 * failure'; master order item 6, NO_ELIGIBLE_INPUT). The 21:00 check said only 'every scheduled post published' on a
 * day nothing was scheduled, the same words on a day nothing was eligible as on a day eligible pieces sat unused.
 *
 * In the spec's statuses (automation architecture, section 30), each FAIL with its cause:
 *   PASS                       every post scheduled to now published
 *   FAIL (NOT_PUBLISHED)       a post scheduled to now did not publish (publishedCheck's gaps)
 *   FAIL (ELIGIBLE_UNUSED)     nothing scheduled to now, yet pieces of the week passed every check
 *   FAIL (NOTHING_MADE)        nothing scheduled, no piece drafted for the week, and nights ahead in the guide's cities
 *   NO_ELIGIBLE_INPUT          nothing scheduled and nothing eligible: not a failure, with each refusal counted by its
 *                              code (./correction.ts failureOf) so the reason is read, never guessed
 * Pure.
 */
export type DayStatus = 'PASS' | 'FAIL' | 'NO_ELIGIBLE_INPUT'
export type DayCause = 'NOT_PUBLISHED' | 'ELIGIBLE_UNUSED' | 'NOTHING_MADE' | null

export type DayOpportunities = {
  /** The week's pieces still drafted (the standing policy's dry run reads these). */
  readonly drafted: number
  /** Those that passed every check. */
  readonly eligible: number
  /** Each refused piece's reasons, as the dry run gave them. */
  readonly refused: readonly (readonly string[])[]
  /** Published public nights in the next seven days in the guide's cities. */
  readonly nightsAhead: number
}

export function dayVerdict(rows: readonly ScheduleRow[], now: Date, o: DayOpportunities): { readonly status: DayStatus; readonly cause: DayCause; readonly line: string; readonly failures: string[]; readonly failed: boolean } {
  const base = publishedCheck(rows, now)
  const due = rows.filter((r) => Date.parse(r.goAt) <= now.getTime()).length
  const codes = new Map<string, number>()
  for (const reasons of o.refused) for (const code of new Set(reasons.map((r) => failureOf(r).code))) codes.set(code, (codes.get(code) ?? 0) + 1)
  const refusedSaid = codes.size === 0 ? 'none refused' : `refused by code: ${[...codes].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(', ')}`
  const context = `${o.eligible} of ${o.drafted} drafted piece(s) eligible; ${refusedSaid}; ${o.nightsAhead} night(s) ahead in the guide's cities`
  if (due > 0 && !base.failed) return { status: 'PASS', cause: null, line: `PASS: ${base.line}; ${context}`, failures: [], failed: false }
  if (due > 0) return { status: 'FAIL', cause: 'NOT_PUBLISHED', line: `FAIL (NOT_PUBLISHED): ${base.line}; ${context}`, failures: base.failures, failed: true }
  if (o.eligible > 0) {
    const why = `nothing was scheduled to now while ${o.eligible} piece(s) passed every check`
    return { status: 'FAIL', cause: 'ELIGIBLE_UNUSED', line: `FAIL (ELIGIBLE_UNUSED): ${why}; ${context}`, failures: [why], failed: true }
  }
  if (o.drafted === 0 && o.nightsAhead > 0) {
    const why = `no piece was made for the week while ${o.nightsAhead} night(s) are ahead`
    return { status: 'FAIL', cause: 'NOTHING_MADE', line: `FAIL (NOTHING_MADE): ${why}; ${context}`, failures: [why], failed: true }
  }
  return { status: 'NO_ELIGIBLE_INPUT', cause: null, line: `NO_ELIGIBLE_INPUT: nothing was scheduled to now and nothing was eligible; ${context}`, failures: [], failed: false }
}

/**
 * Public nights in the guide's cities (cities.free_guide: configuration) that start within the next seven days and have
 * not ended, by the one public rule (src/lib/events/public-visibility.ts: published, public, inside the listing window,
 * fresh), so a night running now still counts, as it may still be posted while it runs. The guide lists nights whose
 * tickets are sold elsewhere, so those count too (includeExternal). Throws.
 */
export async function readNightsAhead(db: Db, now: Date): Promise<number> {
  const cities = await db.from('cities').select('slug').eq('free_guide', true).eq('is_active', true)
  if (cities.error) throw new Error(`the guide's cities could not be read: ${cities.error.message}`)
  const slugs = ((cities.data ?? []) as { slug: string }[]).map((c) => c.slug)
  if (slugs.length === 0) return 0
  const n = await applyPublicEventVisibility(db.from('events').select('id', { count: 'exact', head: true }), { now, includeExternal: true })
    .in('city_primary', slugs)
    .lt('start_date', new Date(now.getTime() + 7 * 24 * 3_600_000).toISOString())
  if (n.error) throw new Error(`the nights ahead could not be counted: ${n.error.message}`)
  return n.count ?? 0
}

/**
 * The newest 21:00 day verdict for the 08:00 report (automation architecture, sections 27 and 30; master order items 6
 * and 7): the evening row the social run wrote (ops_phase_runs, phase evening, ride social), led by its status. None
 * in the last 26 hours is UNVERIFIED, never a calm line. A read that fails throws; the caller names it. The phase has two
 * rows an evening on production (read 5 December 2026: the publish run's at 19:40 and the check's at 21:40), so the
 * check's own row is the one led by a status or by the old check's words.
 */
export const CHECK_ROW = /^(PASS|FAIL|NO_ELIGIBLE_INPUT|published check)\b/
export async function readSocialDayLine(db: Db, now: Date): Promise<string> {
  const since = new Date(now.getTime() - 26 * 3_600_000).toISOString()
  const r = await db.from('ops_phase_runs').select('result, started_at').eq('phase', 'evening').eq('ride', 'social').gte('started_at', since).order('started_at', { ascending: false }).limit(10)
  if (r.error) throw new Error(`the evening check could not be read: ${r.error.message}`)
  const row = ((r.data ?? []) as { result: string; started_at: string }[]).find((x) => CHECK_ROW.test(x.result))
  return row ? row.result : 'UNVERIFIED: no 21:00 check was recorded in the last 26 hours'
}
