import type { HealthResult } from '@/lib/health/result'
import type { createAdminClient } from '@/lib/supabase/admin'
import { melbourneMinutes } from '@/lib/ops/timetable'
import { melbourneMidnight } from '@/lib/ops/missed-runs'

/**
 * THE 08:00 REPORT WATCHES ITSELF FROM OUTSIDE (automation architecture of 5 December 2026, section 30: "Monitor report
 * generation itself. Where report delivery fails, retain the report and invoke appropriate retry or exception
 * handling"; master order item 7).
 *
 * The report records its own run (ops_phase_runs, phase report, ride heartbeat: sent with its Resend id, or not sent and
 * why). A report that failed, or never ran, could only have been said in the next morning's report, a day late and by
 * the thing that failed. This check runs in the five minute sentinel (its own cron, src/app/api/cron/health-sentinel), so
 * from 08:30 Melbourne a report not recorded as sent today reaches the existing alert path within minutes.
 */
export const REPORT_DUE_MINUTES = 8 * 60 + 30

export type ReportRunRow = { readonly result: string; readonly failed: boolean; readonly started_at: string }

const BASE = { id: 'morning_report', label: 'The 08:00 report', severity: 'warning' as const }

/** The verdict from today's report runs (Melbourne day), newest first. Pure. */
export function morningReportVerdict(rows: readonly ReportRunRow[] | null, now: Date, readError?: string): HealthResult {
  if (readError !== undefined || rows === null) {
    return { ...BASE, ok: false, detail: `Today's report runs could not be read: ${readError ?? 'no rows returned'}.`, probableCause: 'The ops_phase_runs read failed.', action: 'Read ops_phase_runs on production for phase report; until it reads, the report is unverified.' }
  }
  if (melbourneMinutes(now) < REPORT_DUE_MINUTES) return { ...BASE, ok: true, detail: 'Not due yet today: the report is judged from 08:30 Melbourne.' }
  const sent = rows.find((r) => !r.failed)
  if (sent) return { ...BASE, ok: true, detail: `Sent today: ${sent.result.slice(0, 200)}` }
  const last = rows[0]
  return {
    ...BASE,
    ok: false,
    detail: last ? `Today's report was not sent: ${last.result.slice(0, 300)}` : 'No run of the report was recorded today.',
    probableCause: last ? 'The report ran and its send failed (its own words are above).' : 'The health-heartbeat job did not run at 21:00 UTC, or did not reach the report.',
    action: 'Read cron_runs for health-heartbeat and the report row in ops_phase_runs; then call /api/cron/health-heartbeat with the cron secret once to send it.',
  }
}

type Admin = ReturnType<typeof createAdminClient>

/** Today's report runs (Melbourne day) from production, judged. A read that fails is a failed check, never a pass. */
export async function checkMorningReport(admin: Admin, now: Date = new Date()): Promise<HealthResult> {
  try {
    const since = new Date(melbourneMidnight(now)).toISOString()
    const { data, error } = await admin.from('ops_phase_runs').select('result, failed, started_at').eq('phase', 'report').gte('started_at', since).order('started_at', { ascending: false }).limit(20)
    if (error) return morningReportVerdict(null, now, error.message)
    return morningReportVerdict((data ?? []) as ReportRunRow[], now)
  } catch (fault) {
    return morningReportVerdict(null, now, fault instanceof Error ? fault.message : String(fault))
  }
}
