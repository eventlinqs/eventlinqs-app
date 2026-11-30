import type { SupabaseClient } from '@supabase/supabase-js'
import { graphConfigFromEnv } from '@/lib/outreach/graph'
import { runDueActions } from './core'
import type { RunReport } from './types'
import { graphEmailExecutor } from './graph-email'
import { UNWIRED_READERS, consoleAlerts, readersByChannel, supabaseActionStore, supabaseEligibility, unwiredProvider } from './store'

/**
 * ONE TICK OF THE ACTION LEDGER (Lawal's directive of 30 November 2026, 11:52: "EventLinqs must not depend on Claude
 * Desktop remaining open, a laptop staying awake, or a coding agent continuously running to perform scheduled business
 * operations").
 *
 * It rides the existing every minute Vercel cron, /api/cron/platform-notify, so the ledger adds no cron and no new cost
 * (the PM's 21:56 of 30 November). It has no route of its own: a cron route with no schedule never runs, and the gate's
 * cron-routes-scheduled guard refuses one (1 December 2026). The switch ops_actions_paused stops it. Email goes through the hello@ mailbox's Graph executor where production holds its
 * credentials; the social channels fail closed until their executor is wired, so nothing is posted from here yet.
 *
 * It never throws: a failed tick is reported in its answer and logged, so the run it rides is never stopped by it.
 */
export type OpsActionsTick =
  | { readonly ok: true; readonly paused: true }
  | ({ readonly ok: true; readonly paused: false } & RunReport)
  | { readonly ok: false; readonly error: string }

export async function runOpsActionsTick(db: SupabaseClient, now: () => Date = () => new Date()): Promise<OpsActionsTick> {
  try {
    const flag = await db.from('feature_flags').select('enabled').eq('flag', 'ops_actions_paused').maybeSingle()
    if (flag.error) throw new Error(`ops_actions_paused could not be read: ${flag.error.message}`)
    // A missing switch is read as paused: the ledger never runs where its own migration has not landed.
    if (!flag.data || flag.data.enabled) return { ok: true, paused: true }

    const sender = await db.from('outreach_sender').select('from_address').eq('id', true).single()
    if (sender.error) throw new Error(`the sender could not be read: ${sender.error.message}`)
    const graph = graphConfigFromEnv(sender.data.from_address as string)
    const email = graph ? graphEmailExecutor(graph) : null

    const report = await runDueActions({
      store: supabaseActionStore(db, readersByChannel({ email: email?.readers ?? UNWIRED_READERS, instagram: UNWIRED_READERS, facebook: UNWIRED_READERS })),
      providers: { email: email?.provider ?? unwiredProvider('email'), instagram: unwiredProvider('instagram'), facebook: unwiredProvider('facebook') },
      eligibility: supabaseEligibility(db),
      alerts: consoleAlerts(),
      now,
    })
    console.log(`[ops-actions] ${report.examined} examined: ${report.sent.length} sent, ${report.held.length} held, ${report.retried.length} retried, ${report.failed.length} failed, ${report.cancelled.length} cancelled, ${report.refused.length} refused`)
    return { ok: true, paused: false, ...report }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    console.error('[ops-actions] tick failed:', error)
    return { ok: false, error }
  }
}
