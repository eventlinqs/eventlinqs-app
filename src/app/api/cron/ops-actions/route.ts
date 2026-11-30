import { NextRequest, NextResponse } from 'next/server'
import { requireCronAuth } from '@/lib/cron/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { graphConfigFromEnv } from '@/lib/outreach/graph'
import { runDueActions } from '@/lib/ops/actions/core'
import { graphEmailExecutor } from '@/lib/ops/actions/graph-email'
import { UNWIRED_READERS, consoleAlerts, readersByChannel, supabaseActionStore, supabaseEligibility, unwiredProvider } from '@/lib/ops/actions/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * THE ACTION LEDGER'S RUN (Lawal's directive of 30 November 2026, 11:52: "EventLinqs must not depend on Claude Desktop
 * remaining open, a laptop staying awake, or a coding agent continuously running to perform scheduled business
 * operations"). Vercel calls it every 5 minutes (vercel.json), whether or not any laptop is on. It executes approved
 * actions at their time through src/lib/ops/actions/core.ts runDueActions; the switch ops_actions_paused stops it.
 * Email goes through the hello@ mailbox's Graph executor where production holds its credentials; the social channels
 * fail closed until their executor is wired, so nothing is posted from this route yet.
 */
export async function GET(request: NextRequest) {
  const denied = requireCronAuth(request)
  if (denied) return denied

  const db = createAdminClient()
  try {
    const flag = await db.from('feature_flags').select('enabled').eq('flag', 'ops_actions_paused').maybeSingle()
    if (flag.error) throw new Error(`ops_actions_paused could not be read: ${flag.error.message}`)
    if (flag.data?.enabled) return NextResponse.json({ ok: true, paused: true })

    const sender = await db.from('outreach_sender').select('from_address').eq('id', true).single()
    if (sender.error) throw new Error(`the sender could not be read: ${sender.error.message}`)
    const graph = graphConfigFromEnv(sender.data.from_address as string)
    const email = graph ? graphEmailExecutor(graph) : null

    const report = await runDueActions({
      store: supabaseActionStore(db, readersByChannel({ email: email?.readers ?? UNWIRED_READERS, instagram: UNWIRED_READERS, facebook: UNWIRED_READERS })),
      providers: { email: email?.provider ?? unwiredProvider('email'), instagram: unwiredProvider('instagram'), facebook: unwiredProvider('facebook') },
      eligibility: supabaseEligibility(db),
      alerts: consoleAlerts(),
      now: () => new Date(),
    })
    console.log(`[cron/ops-actions] ${report.examined} examined: ${report.sent.length} sent, ${report.held.length} held, ${report.retried.length} retried, ${report.failed.length} failed, ${report.cancelled.length} cancelled, ${report.refused.length} refused`)
    return NextResponse.json({ ok: true, ...report })
  } catch (err) {
    console.error('[cron/ops-actions] failed:', err)
    return NextResponse.json({ ok: false, error: 'ops actions run failed' }, { status: 500 })
  }
}
