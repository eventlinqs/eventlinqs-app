import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { standingApprovals } from './self-queue'

type Admin = SupabaseClient<Database>

/**
 * THE STANDING ACQUISITION PLAY (lessons register row 87; Lawal's 19:35 of 5 December 2026, condition 1: "Correct the
 * underlying execution pathway so that future eligible opportunities progress automatically").
 *
 * THE CAUSE IT ANSWERS. The one drafter of an acquisition first letter reads only approved plays (./planner.ts planPlays),
 * and until now every play was a person's one off production write with a fixed cohort and lifetime. When Lawal closed the
 * previous campaign on 30 November 2026 at 21:49, every play ended, and a live sender with Lawal's standing approval of
 * acq_first and 19 cleared addresses had no way into its queue; the 08:00 report called the empty queue routine.
 *
 * THE PATHWAY NOW. Each outreach run makes sure the one standing play exists, under Lawal's recorded standing yes:
 * cohort general (./general-first-letter.ts: the four guide cities, organisers never written to, no night due its own
 * event letter), its first letter acq_first in the newest version his standing approval holds (./self-queue.ts), its
 * daily cap the A5 ramp (outreach_play_ramp, migration 20261205200001: 20 a business day, up 20 while hard bounces stay
 * under 2 percent and complaints under 0.1 percent). Every letter still takes the one path: the contact policy, one first
 * letter per organisation and domain, the page read again at send (./send-recheck.ts), LAW 55, the sender.
 *
 * A PERSON'S STOP STANDS. The play is named for its authority; a play of that name a person paused or ended is never
 * replaced or resumed by the engine: it is reported stopped, with its reason, every morning (src/lib/admin/morning-report.ts)
 * until a new standing yes is recorded here under a new name. Reversal condition: a letter drafted under this play to an
 * organiser outside its cohort, or a stopped play the engine replaced.
 */
export const STANDING_AUTHORITY = {
  words: 'Yes: organiser letters go out on their own under the one contact rule, starting Monday.',
  /** 19:35 in Melbourne (UTC+11 in December) on 5 December 2026. */
  at: '2026-12-05T08:35:00.000Z',
  record: 'START-16OCT/FOUNDER-ORGANISER-OUTREACH-APPROVAL-5DEC-1935.md',
} as const

export const STANDING_PLAY_NAME = "ACQ-FIRST: standing acquisition, on Lawal's yes of 5 December 2026 19:35 (the one contact rule)"

/** A5's ramp (the organiser acquisition order of 5 December 2026): start 20 a business day, up 20, to a ceiling of 200. */
export const STANDING_RAMP = { start: 20, step: 20, max: 200 } as const

export type StandingPlay =
  | { readonly state: 'running'; readonly playId: string }
  | { readonly state: 'made'; readonly playId: string }
  | { readonly state: 'stopped'; readonly playId: string; readonly how: 'paused' | 'ended'; readonly reason: string | null }
  | { readonly state: 'not made'; readonly why: string }

/** The newest acq_first version Lawal's standing approval holds on, or null. Pure over the approvals given. */
export function standingVersionOf(approvals: readonly { key: string; version: number; on: boolean }[]): number | null {
  const on = approvals.filter((a) => a.key === 'acq_first' && a.on).map((a) => a.version)
  return on.length === 0 ? null : Math.max(...on)
}

/**
 * THE RESPONSIBILITY OUTLIVES ANY ONE PLAY (Lawal, 5 December 2026, 22:36, through the PM's 22:44 (1): "the standing play
 * must never be the one thing that, if lost, stops acquisition"). Every play whose name begins with STANDING_PREFIX is a
 * standing play (the one index on such names, migration 20261205200002, holds one play per name). The CURRENT one is the
 * one on the highest acq_first version; when Lawal's standing approval holds a newer version on, the engine makes the
 * play for it (named with its version) and only then ends the older one, with ENGINE_REPLACED as its reason, so a refused
 * insert leaves the older play running and never nothing. A person's pause or end stands (revoked authority prevents
 * execution); a play the engine ended for its replacement is never read as a person's stop.
 */
export const STANDING_PREFIX = 'ACQ-FIRST: standing acquisition'
export const ENGINE_REPLACED = 'Replaced by the engine'

type StandingRow = { readonly id: string; readonly name: string; readonly state: string; readonly paused_reason: string | null; readonly version: number }

const personStopped = (p: StandingRow) => p.state === 'paused' || (p.state === 'ended' && !(p.paused_reason ?? '').startsWith(ENGINE_REPLACED))

/** Every standing play with its acq_first version, the current (highest version) first. */
async function readStandingPlays(db: Admin): Promise<StandingRow[]> {
  const found = await db.from('outreach_plays').select('id, name, state, paused_reason, step1_template_id').ilike('name', `${STANDING_PREFIX}%`).limit(50)
  if (found.error) throw new Error(`the standing play: ${found.error.message}`)
  const plays = (found.data ?? []) as { id: string; name: string; state: string; paused_reason: string | null; step1_template_id: string }[]
  if (plays.length === 0) return []
  const templates = await db.from('outreach_templates').select('id, version').in('id', [...new Set(plays.map((p) => p.step1_template_id))])
  if (templates.error) throw new Error(`the standing play's letter: ${templates.error.message}`)
  const versionOf = new Map(((templates.data ?? []) as { id: string; version: number }[]).map((t) => [t.id, t.version]))
  const rank = (p: StandingRow) => (p.state === 'approved' ? 2 : personStopped(p) ? 1 : 0)
  return plays
    .map((p) => ({ id: p.id, name: p.name, state: p.state, paused_reason: p.paused_reason, version: versionOf.get(p.step1_template_id) ?? 0 }))
    .sort((a, b) => b.version - a.version || rank(b) - rank(a))
}

function stateOf(p: StandingRow): StandingPlay {
  if (p.state === 'approved') return { state: 'running', playId: p.id }
  if (personStopped(p)) return { state: 'stopped', playId: p.id, how: p.state as 'paused' | 'ended', reason: p.paused_reason }
  return { state: 'not made', why: `the play on acq_first version ${p.version} stands in state ${p.state}` }
}

/** The standing play as it stands, read only (the 08:00 report reads this). Null when no standing play exists. */
export async function readStandingPlay(db: Admin): Promise<StandingPlay | null> {
  const current = (await readStandingPlays(db))[0]
  return current ? stateOf(current) : null
}

/** Ends every running standing play but the one kept, with the engine's own reason; returns the ids it ended. */
async function endTheOthers(db: Admin, plays: readonly StandingRow[], keep: { id: string; version: number }): Promise<string[]> {
  const ended: string[] = []
  for (const p of plays) {
    if (p.id === keep.id || p.state !== 'approved') continue
    const done = await db
      .from('outreach_plays')
      .update({ state: 'ended', paused_reason: `${ENGINE_REPLACED}: the standing play on acq_first version ${keep.version} took its place` })
      .eq('id', p.id)
      .eq('state', 'approved')
      .select('id')
    if (done.error) throw new Error(`the older standing play could not be ended: ${done.error.message}`)
    if ((done.data ?? []).length > 0) ended.push(p.id)
  }
  return ended
}

/**
 * Makes sure the standing play exists on the newest acq_first version Lawal's standing approval holds on (each outreach
 * run, before the plays are planned). Writes only when there is no standing play, or the current one is older than that
 * version: the newer play first, then the older ended by the engine. A person's stop stays stopped. Every refusal is a
 * reason the run and the 08:00 report carry, never a throw that would stop the run's other steps.
 */
export async function ensureStandingPlay(
  db: Admin,
  deps: { founderId: string | null; founderWhy?: string; approvals?: readonly { key: string; version: number; on: boolean }[] },
): Promise<StandingPlay> {
  const plays = await readStandingPlays(db)
  const current = plays[0]
  const version = standingVersionOf(deps.approvals ?? standingApprovals())
  if (current && personStopped(current)) return stateOf(current)
  if (current && current.state === 'approved' && (version === null || current.version >= version)) {
    await endTheOthers(db, plays, current)
    return { state: 'running', playId: current.id }
  }
  const older = current && current.state === 'approved' ? ` (the play on acq_first version ${current.version} keeps running)` : ''
  if (!deps.founderId) return { state: 'not made', why: `no founder account to carry Lawal's approval: ${deps.founderWhy ?? 'not read'}${older}` }
  if (version === null) return { state: 'not made', why: "Lawal's standing approval holds no version of acq_first on" }
  const template = await db.from('outreach_templates').select('id').eq('key', 'acq_first').eq('version', version).eq('purpose', 'cadence').eq('step', 1).eq('channel', 'email').limit(2)
  if (template.error) return { state: 'not made', why: `the acq_first template could not be read: ${template.error.message}${older}` }
  const rows = (template.data ?? []) as { id: string }[]
  if (rows.length !== 1) return { state: 'not made', why: `acq_first version ${version} is stored ${rows.length} times, not once${older}` }
  // The first standing play keeps the name it was made with on 5 December 2026; each replacement carries its version.
  const name = plays.length === 0 ? STANDING_PLAY_NAME : `${STANDING_PLAY_NAME}, acq_first v${version}`
  const made = await db
    .from('outreach_plays')
    .insert({
      name,
      cohort_rule: { general: true },
      step1_template_id: rows[0].id,
      cap_start: STANDING_RAMP.start,
      cap_step: STANDING_RAMP.step,
      cap_max: STANDING_RAMP.max,
      state: 'approved',
      approved_by: deps.founderId,
      approved_at: STANDING_AUTHORITY.at,
      created_by: deps.founderId,
    })
    .select('id')
    .single()
  if (made.error) {
    // Two runs at once: the one index on the name (migration 20261205200002) lets one in; the other reads it back. Any
    // other refusal is said as itself, with the older play's state, never read as the newer play running.
    const again = (await readStandingPlays(db))[0]
    if (again && again.version === version && again.state === 'approved') return { state: 'running', playId: again.id }
    return { state: 'not made', why: `the standing play on acq_first version ${version} could not be written: ${made.error.message}${older}` }
  }
  const playId = (made.data as { id: string }).id
  // Only now, with the newer play in place, the older one ends: a run that stops here leaves two running for a quarter
  // hour, and the next run ends the older (the one letter per organisation and domain still holds between them).
  await endTheOthers(db, plays, { id: playId, version })
  return { state: 'made', playId }
}
