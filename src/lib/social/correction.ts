import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { weekStartOf } from './campaign'
import { briefIdOf, CAROUSEL_CITIES, storyBriefIdOf } from './carousel-make'

type Db = SupabaseClient<Database>

/**
 * THE CORRECTION MAP (spec of 5 December 2026, sections 7, 11, 13 and 14; directive 0817 section 3: 'Rejection is an
 * intermediate diagnostic outcome requiring an appropriate subsequent action'). Production, 23 November to 5 December
 * 2026: the standing policy's dry run refused the same pieces six times a day with the same reasons and nothing acted on
 * them (EVIDENCE/EL-5DEC/part2/social-refusals.txt: 731 file refusals, 114 language, 156 destination, 17 expired, over 42
 * dry runs). Each refusal now carries a failure code, whether it can be corrected, and the correction:
 *
 *   EVENT_EXPIRED            the piece is expired with its reason: it never posts, and the next piece is drawn instead.
 *   TITLE_FORMAT_INVALID     the code in force would draw it again (pieceCorrections: titles, language, the older look, a
 *   CODE_CHANGED             day already over): the server's own piece is made again by its make step, which corrects it.
 *   DESTINATION_INVALID      the destination does not list a night: made again, the post's own page as its link.
 *   ASSET_PERMISSION_MISSING a photograph's licence is not current: made again, a slide with no permitted photograph is
 *                            drawn on our own design (restsOnOfSlides).
 *   ASSET_UNREAD             a file whose record does not show what it rests on: waits for a person (law 17), never redrawn.
 *   UNKNOWN_FAILURE          recorded and isolated; the rest of the week goes on.
 *
 * Only a piece the server made itself (its intake record's brief is the carousel's or the story's own, for a city it makes)
 * is made again; a studio piece is never redrawn here. Bounded: a brief corrected MAX_CORRECTIONS times is isolated with
 * its reasons, never corrected again by the same path (spec section 14: no unlimited regeneration loops).
 */

export type FailureCode =
  | 'EVENT_EXPIRED'
  | 'TITLE_FORMAT_INVALID'
  | 'CODE_CHANGED'
  | 'DESTINATION_INVALID'
  | 'ASSET_PERMISSION_MISSING'
  | 'ASSET_UNREAD'
  | 'UNKNOWN_FAILURE'

export type CorrectionAction = 'expire' | 'redraw' | 'wait'

/** One refusal, read: its code, whether a correction exists, and which. Pure. */
export function failureOf(reason: string): { readonly code: FailureCode; readonly action: CorrectionAction } {
  if (/\[timing\] EXPIRED|is never published/i.test(reason)) return { code: 'EVENT_EXPIRED', action: 'expire' }
  // A night the facts gate no longer reads as public and still to come (intake.ts factFaults: ended, sold out, unpublished or
  // out of a guide city) can never be promoted by this version: the Friday night left in Saturday's weekend carousel
  // (production, 5 December 2026: 9a7ea5ed, 'Vince Jones- JL Room') was read as UNKNOWN and waited for a person.
  if (/\[facts\][^\n]*not read as a public night still to come/.test(reason)) return { code: 'EVENT_EXPIRED', action: 'expire' }
  if (/not yet looked at and passed as printing no photo credit/.test(reason)) return { code: 'ASSET_UNREAD', action: 'wait' }
  if (/^The code in force would draw it again: \[language\]/.test(reason)) return { code: 'TITLE_FORMAT_INVALID', action: 'redraw' }
  if (/^The code in force would draw it again/.test(reason) || /a day already over; draw it again/.test(reason)) return { code: 'CODE_CHANGED', action: 'redraw' }
  if (/does not list it, so the post would send people to a page without it|\[destination\]/.test(reason)) return { code: 'DESTINATION_INVALID', action: 'redraw' }
  if (/licence|\[rights\]|no approved, (?:unexpired|current) licence/i.test(reason)) return { code: 'ASSET_PERMISSION_MISSING', action: 'redraw' }
  return { code: 'UNKNOWN_FAILURE', action: 'wait' }
}

/** A brief this server makes itself: the week's carousel or a day's story of a city it makes. Pure. */
export function serverBrief(briefId: string, weeks: readonly string[], days: readonly string[]): boolean {
  return CAROUSEL_CITIES.some((city) => weeks.some((w) => briefIdOf(city, w) === briefId) || days.some((d) => storyBriefIdOf(city, d) === briefId))
}

/** How many times a brief may be made again by a correction before it is isolated. */
export const MAX_CORRECTIONS = 2
/** The mark a correction leaves on the record it holds, counted for the bound. */
export const CORRECTION_MARK = '[correction]'

export type CorrectionPlan = {
  readonly pieceId: string
  readonly action: CorrectionAction
  readonly codes: readonly FailureCode[]
  /** Why, in one line, for the record, the run's log and the 08:00 report. */
  readonly why: string
}

/**
 * The correction for one refused piece (spec section 14's loop): expired wins; else made again only when every refusal is
 * one a redraw corrects, the piece is the server's own, and its brief has corrections left; else it waits, isolated, with
 * its codes. Pure.
 */
export function correctionPlan(input: {
  readonly pieceId: string
  readonly reasons: readonly string[]
  readonly serverMade: boolean
  readonly correctionsSoFar: number
}): CorrectionPlan {
  const read = input.reasons.map(failureOf)
  const codes = [...new Set(read.map((r) => r.code))]
  const said = input.reasons.join(' ').slice(0, 600)
  if (read.some((r) => r.action === 'expire')) return { pieceId: input.pieceId, action: 'expire', codes, why: `expired: ${said}` }
  if (read.length > 0 && read.every((r) => r.action === 'redraw')) {
    if (!input.serverMade) return { pieceId: input.pieceId, action: 'wait', codes, why: `waits for a person: not made by this server, so not made again here (${codes.join(', ')})` }
    if (input.correctionsSoFar >= MAX_CORRECTIONS) {
      return { pieceId: input.pieceId, action: 'wait', codes, why: `isolated: made again ${input.correctionsSoFar} times and still refused (${codes.join(', ')}); never made again by the same path` }
    }
    return { pieceId: input.pieceId, action: 'redraw', codes, why: `made again by the code in force (${codes.join(', ')}): ${said}` }
  }
  const stuck = [...new Set(read.filter((r) => r.action === 'wait').map((r) => r.code))]
  return { pieceId: input.pieceId, action: 'wait', codes, why: `waits: no automatic correction for ${stuck.join(', ') || 'a piece with no reason'} (${said})` }
}

export type Corrected = { readonly lines: readonly string[]; readonly expired: number; readonly redrawn: number; readonly waiting: number }

/**
 * Acts on the dry run's refusals for creative pieces (the server's carousel and story, and studio pieces): an expired
 * one is rejected with its reason and its intake record expired; one the code in force corrects is rejected and its record
 * held with the correction's mark, so the make step makes it again on its next run (carousel-make.ts: 'one held or expired
 * is made again on the next day's run'). Dry unless asked to apply. A failure on one piece is said and the rest go on.
 */
export async function correctRefusedPieces(
  db: Db,
  input: {
    readonly refused: readonly { readonly id: string; readonly reasons: readonly string[] }[]
    readonly now: Date
    readonly by: string | null
    readonly apply: boolean
    readonly reject: (pieceId: string, reason: string) => Promise<{ readonly state: string; readonly reason?: string }>
  },
): Promise<Corrected> {
  const lines: string[] = []
  let expired = 0
  let redrawn = 0
  let waiting = 0
  if (input.refused.length === 0) return { lines, expired, redrawn, waiting }
  const ids = input.refused.map((r) => r.id)
  const { data: pieces, error: perr } = await db.from('social_pieces').select('id, kind').in('id', ids)
  if (perr) throw new Error(`the refused pieces could not be read: ${perr.message}`)
  const creative = new Set(((pieces ?? []) as { id: string; kind: string }[]).filter((p) => p.kind === 'creative').map((p) => p.id))
  const { data: records, error: rerr } = creative.size > 0 ? await db.from('creative_intake').select('id, brief_id, piece_id, state').in('piece_id', [...creative]) : { data: [], error: null }
  if (rerr) throw new Error(`their intake records could not be read: ${rerr.message}`)
  const recordOf = new Map(((records ?? []) as { id: string; brief_id: string; piece_id: string; state: string }[]).map((r) => [r.piece_id, r]))
  // The weeks and days a server brief can name now, in Melbourne's own days as the make step names them (never UTC's: at
  // 07:00 in Melbourne the UTC day is the day before, the newsletter's fault of 4 December 2026): last week to the week
  // after next, and the days from a week ago to a week ahead.
  const DAY = 86_400_000
  const melbourneDay = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t))
  const now = input.now.getTime()
  const weeks = [-7, 0, 7, 14].map((d) => weekStartOf(new Date(now + d * DAY)))
  const days = Array.from({ length: 15 }, (_, i) => melbourneDay(now + (i - 7) * DAY))
  for (const r of input.refused) {
    if (!creative.has(r.id)) continue
    const record = recordOf.get(r.id) ?? null
    let correctionsSoFar = 0
    if (record) {
      const { data: earlier, error: eerr } = await db.from('creative_intake').select('check_reasons').eq('brief_id', record.brief_id)
      if (eerr) {
        lines.push(`${r.id}: its earlier records could not be read (${eerr.message}); left as it is`)
        continue
      }
      correctionsSoFar = ((earlier ?? []) as { check_reasons: string[] | null }[]).filter((e) => (e.check_reasons ?? []).some((c) => c.startsWith(CORRECTION_MARK))).length
    }
    const plan = correctionPlan({ pieceId: r.id, reasons: r.reasons, serverMade: record !== null && serverBrief(record.brief_id, weeks, days), correctionsSoFar })
    if (plan.action === 'wait') {
      waiting += 1
      lines.push(`${r.id}: ${plan.why}`)
      continue
    }
    lines.push(`${r.id}: ${plan.why}${input.apply ? '' : ' (dry)'}`)
    if (plan.action === 'expire') expired += 1
    else redrawn += 1
    if (!input.apply || input.by === null) continue
    try {
      const done = await input.reject(r.id, `${plan.action === 'expire' ? 'Expired' : 'Made again'} by the correction map: ${plan.why}`.slice(0, 900))
      if (done.state !== 'done') {
        lines.push(`${r.id}: its rejection was refused (${done.reason ?? 'no reason'}); left as it is`)
        continue
      }
      if (record) {
        const state = plan.action === 'expire' ? 'expired' : 'held'
        const reasons = [`${CORRECTION_MARK} ${plan.action} ${plan.codes.join(',')}`, ...r.reasons].map((x) => x.slice(0, 500)).slice(0, 20)
        const { error } = await db.from('creative_intake').update({ state, checked_at: input.now.toISOString(), check_reasons: reasons }).eq('id', record.id)
        if (error) lines.push(`${r.id}: its intake record could not be marked ${state} (${error.message})`)
      }
    } catch (fault) {
      lines.push(`${r.id}: the correction could not run (${fault instanceof Error ? fault.message : String(fault)})`)
    }
  }
  return { lines, expired, redrawn, waiting }
}
