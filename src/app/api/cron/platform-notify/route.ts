import { NextRequest, NextResponse } from 'next/server'
import { requireCronAuth } from '@/lib/cron/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { withCronRun } from '@/lib/ops/cron-run'
import {
  dispatchPendingPlatformNotifications,
  sendHeldDigest,
} from '@/lib/notifications/platform-send'
import { runOpsActionsTick } from '@/lib/ops/actions/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * THE OWNER'S NOTIFICATION WORKER. Close-out UX3.
 *
 * The five state changes write their record inside their own transaction (a
 * database trigger, so no writer can forget). This route is the only thing that
 * turns those records into something that arrives: it sends, retries, escalates
 * to the second channel, and rolls the overflow into a digest.
 *
 * Every minute, because "a real organiser published a paid event and the owner
 * found out the next day by opening the website" is the defect being fixed and a
 * fifteen-minute schedule would still be an hour late by the time a retry ran.
 *
 * The digest runs AFTER the dispatcher in the same tick, so a run that pushes
 * orders past the daily ceiling also clears the overflow it just created.
 *
 * THE ACTION LEDGER RIDES THIS RUN (WINDOW 5A, 30 November 2026; the PM's
 * 21:56: no new cron, no new cost). After the owner's notifications, one tick
 * of src/lib/ops/actions/run.ts executes approved actions that are due. The
 * tick never throws and runs whether the notifications passed or failed, so
 * neither job can stop the other; its own answer rides in this response.
 */
async function handleGET(request: NextRequest) {
  const denied = requireCronAuth(request)
  if (denied) return denied

  const admin = createAdminClient()
  let body: Record<string, unknown>
  let status = 200
  try {
    const dispatched = await dispatchPendingPlatformNotifications({ admin })
    const digest = await sendHeldDigest({ admin })
    console.log(
      `[cron/platform-notify] considered ${dispatched.considered}, sent ${dispatched.sent}, ` +
        `held ${dispatched.held}, retried ${dispatched.retried}, escalated ${dispatched.escalated}, ` +
        `failed ${dispatched.failed}; digest held ${digest.held}, sent ${digest.sent}, ` +
        `retried ${digest.retried}, escalated ${digest.escalated}, failed ${digest.failed}`,
    )
    body = { ok: true, dispatched, digest }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[cron/platform-notify] run failed:', message)
    body = { ok: false, error: message }
    status = 500
  }
  const actions = await runOpsActionsTick(admin)
  return NextResponse.json({ ...body, actions }, { status })
}

/** Every run records itself in cron_runs (src/lib/ops/cron-run.ts). */
export const GET = withCronRun('platform-notify', handleGET)
