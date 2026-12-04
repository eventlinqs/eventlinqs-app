import { NextRequest, NextResponse } from 'next/server'
import { requireCronAuth } from '@/lib/cron/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { getStripeClient } from '@/lib/payments/payout'
import { getDefaultTransferGateway } from '@/lib/payments/gateway-factory'
import { runEventDisbursements } from '@/lib/payments/event-transfer'
import { withCronRun } from '@/lib/ops/cron-run'

export const dynamic = 'force-dynamic'

/**
 * Cron route: post-event organiser disbursement (funds-holding model).
 *
 * For every event that ended at least the buffer ago on a payout-active org,
 * disburses the event's held funds (event-scoped available ledger balance, net
 * of fee, net of still-held reserve and any open chargeback hold) with a
 * platform->connected Transfer. Idempotent and concurrency-safe: disburse_transfer
 * claims atomically under a row lock and returns nothing_to_disburse once an
 * event is paid; matured reserves are picked up on a later run after
 * /api/cron/payout-holds-release releases them.
 *
 * Reserves and disbursement mature on a day-scale schedule, so an hourly cadence
 * is ample. Protected by CRON_SECRET (Vercel Cron sends it as
 * `Authorization: Bearer <CRON_SECRET>`), mirroring /api/cron/payout-holds-release.
 */
async function handleGET(request: NextRequest) {
  const denied = requireCronAuth(request)
  if (denied) return denied

  // One organisation only, on request (the same shape as /api/cron/connect-reconcile): the scheduled run passes none.
  const only = request.nextUrl.searchParams.get('org')
  if (only && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(only)) {
    return NextResponse.json({ ok: false, error: 'bad_org' }, { status: 400 })
  }

  const adminClient = createAdminClient()
  const stripe = getStripeClient()
  const transferGateway = getDefaultTransferGateway()

  try {
    const summary = await runEventDisbursements(adminClient, transferGateway, stripe, only ? { organisationId: only } : undefined)
    console.log(
      `[cron/event-disbursement] considered=${summary.considered} transferred=${summary.transferred} skipped=${summary.skipped} failed=${summary.failed}`
    )

    // Venue Revenue Sharing Program REMOVED (founder decision 2026-07-05):
    // the organiser disbursement above is the only post-event payout.

    return NextResponse.json({ ok: true, ...summary, timestamp: new Date().toISOString() })
  } catch (err) {
    console.error('[cron/event-disbursement] unexpected error:', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}

/** Every run records itself in cron_runs (src/lib/ops/cron-run.ts). */
export const GET = withCronRun('event-disbursement', handleGET)
