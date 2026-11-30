import { NextRequest, NextResponse } from 'next/server'
import { requireCronAuth } from '@/lib/cron/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { runDueActions } from '@/lib/ops/actions/core'
import { UNWIRED_READERS, consoleAlerts, supabaseActionStore, supabaseEligibility, unwiredProvider } from '@/lib/ops/actions/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * THE ACTION LEDGER'S RUN (Lawal's directive of 30 November 2026, 11:52: "EventLinqs must not depend on Claude Desktop
 * remaining open, a laptop staying awake, or a coding agent continuously running to perform scheduled business
 * operations"). Vercel calls it every 5 minutes (vercel.json), whether or not any laptop is on. It executes approved
 * actions at their time through src/lib/ops/actions/core.ts runDueActions; the switch ops_actions_paused stops it.
 * Phase 2 fails closed: no channel's executor is wired until Phase 3, so nothing is sent from this route yet.
 */
export async function GET(request: NextRequest) {
  const denied = requireCronAuth(request)
  if (denied) return denied

  const db = createAdminClient()
  try {
    const flag = await db.from('feature_flags').select('enabled').eq('flag', 'ops_actions_paused').maybeSingle()
    if (flag.error) throw new Error(`ops_actions_paused could not be read: ${flag.error.message}`)
    if (flag.data?.enabled) return NextResponse.json({ ok: true, paused: true })

    const report = await runDueActions({
      store: supabaseActionStore(db, UNWIRED_READERS),
      providers: { email: unwiredProvider('email'), instagram: unwiredProvider('instagram'), facebook: unwiredProvider('facebook') },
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
