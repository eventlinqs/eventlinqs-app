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

/** The standing play as it stands, read only (the 08:00 report reads this). Null when no play of its name exists. */
export async function readStandingPlay(db: Admin): Promise<StandingPlay | null> {
  const found = await db.from('outreach_plays').select('id, state, paused_reason').eq('name', STANDING_PLAY_NAME).order('created_at', { ascending: false }).limit(1)
  if (found.error) throw new Error(`the standing play: ${found.error.message}`)
  const p = ((found.data ?? []) as { id: string; state: string; paused_reason: string | null }[])[0]
  if (!p) return null
  if (p.state === 'approved') return { state: 'running', playId: p.id }
  if (p.state === 'paused' || p.state === 'ended') return { state: 'stopped', playId: p.id, how: p.state, reason: p.paused_reason }
  return { state: 'not made', why: `a play of its name stands in state ${p.state}` }
}

/**
 * Makes sure the standing play exists (each outreach run, before the plays are planned). Writes only when no play of its
 * name exists; a stopped one stays stopped. Every refusal is a reason the run and the 08:00 report carry, never a throw
 * that would stop the run's other steps.
 */
export async function ensureStandingPlay(db: Admin, deps: { founderId: string | null; founderWhy?: string }): Promise<StandingPlay> {
  const now = await readStandingPlay(db)
  if (now) return now
  if (!deps.founderId) return { state: 'not made', why: `no founder account to carry Lawal's approval: ${deps.founderWhy ?? 'not read'}` }
  const version = standingVersionOf(standingApprovals())
  if (version === null) return { state: 'not made', why: "Lawal's standing approval holds no version of acq_first on" }
  const template = await db.from('outreach_templates').select('id').eq('key', 'acq_first').eq('version', version).eq('purpose', 'cadence').eq('step', 1).eq('channel', 'email').limit(2)
  if (template.error) return { state: 'not made', why: `the acq_first template could not be read: ${template.error.message}` }
  const rows = (template.data ?? []) as { id: string }[]
  if (rows.length !== 1) return { state: 'not made', why: `acq_first version ${version} is stored ${rows.length} times, not once` }
  const made = await db
    .from('outreach_plays')
    .insert({
      name: STANDING_PLAY_NAME,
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
    // Two runs at once: the one index on the name (migration 20261205200002) lets one in; the other reads it back.
    const again = await readStandingPlay(db)
    return again ?? { state: 'not made', why: `the standing play could not be written: ${made.error.message}` }
  }
  return { state: 'made', playId: (made.data as { id: string }).id }
}
