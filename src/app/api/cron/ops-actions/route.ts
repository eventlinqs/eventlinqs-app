import { NextRequest, NextResponse } from 'next/server'
import { requireCronAuth } from '@/lib/cron/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { runOpsActionsTick } from '@/lib/ops/actions/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * THE ACTION LEDGER, A DIRECT MACHINE CALL (Lawal's directive of 30 November 2026, 11:52). The ledger's scheduled run
 * rides the existing every minute cron, /api/cron/platform-notify, so it has no cron of its own (the PM's 21:56 of
 * 30 November: no new cron, no new cost). This route runs the same one tick on a call carrying CRON_SECRET, for an
 * operator's run or a verification, and answers with the tick's report; ops_actions_paused stops it here too.
 */
export async function GET(request: NextRequest) {
  const denied = requireCronAuth(request)
  if (denied) return denied

  const tick = await runOpsActionsTick(createAdminClient())
  return NextResponse.json(tick, { status: tick.ok ? 200 : 500 })
}
