import { NextRequest, NextResponse } from 'next/server'
import { requireCronAuth } from '@/lib/cron/auth'
import { runAllChecks, overallStatus } from '@/lib/health/checks'
import { sendHeartbeat } from '@/lib/health/runner'
import { readMorningReport } from '@/lib/admin/morning-report'
import { readPilotLine } from '@/lib/outreach/pilot-board'
import { melbourneDateWords, morningReportEmail } from '@/lib/admin/morning-report-email'
import { sendEmail } from '@/lib/email/send'
import { founderDestination } from '@/lib/env/destinations'
import { CANONICAL_HOST, getSiteUrl } from '@/lib/site-url'
import { ensureResendWebhook } from '@/lib/email/resend-webhook-registration'
import { recordPhaseRun } from '@/lib/ops/phase-runs'
import { readTimetable } from '@/lib/ops/timetable-read'
import { readLessons, recordLesson } from '@/lib/ops/lessons'
import { learnedLines } from '@/lib/ops/learned-lines'
import { melbourneMinutes, type PhaseKey } from '@/lib/ops/timetable'
import { createAdminClient } from '@/lib/supabase/admin'
import { isReportWeekday, readAnswerTiming } from '@/lib/outreach/answer-report'
import { readMessagesPerContact } from '@/lib/outreach/frequency-report'
import { readFirstLetterFloor } from '@/lib/outreach/first-letter-floor'
import { nextActionsLine, readNextActions } from '@/lib/ops/next-actions'
import { readScoreboard } from '@/lib/ops/scoreboard'
import { readDeadLinkLine } from '@/lib/health/dead-link-line'
import { readJobChecklist } from '@/lib/ops/job-checklist-read'
import { withCronRun } from '@/lib/ops/cron-run'
import { readSocialDayLine } from '@/lib/social/published-check'

export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * DAILY HEARTBEAT (docs/ops/HEALTH-ALERTS.md).
 *
 * One short daily email confirming all systems green (or listing any warnings),
 * so silence is never ambiguous: a MISSING heartbeat itself signals the monitor
 * is down. Cron-authed. `?dry=1` runs the checks without sending the email.
 */
async function handleGET(request: NextRequest) {
  const denied = requireCronAuth(request)
  if (denied) return denied

  const dry = request.nextUrl.searchParams.get('dry') === '1'
  const results = await runAllChecks()
  const status = overallStatus(results)

  let sent = false
  if (!dry) {
    try {
      await sendHeartbeat(results)
      sent = true
    } catch (err) {
      console.error('[health-heartbeat] send failed:', err)
    }
  }

  // RESEND'S DELIVERY WEBHOOK, KEPT REGISTERED (WINDOW 5A, 30 November 2026; the readiness gate, area 15): production
  // registers its own webhook with the key it holds and stores the signing secret the route verifies with
  // (src/lib/email/resend-webhook-registration.ts). Once stored, this is one read a day. Named, never thrown.
  let deliveryWebhook = 'dry'
  if (!dry) {
    const apiKey = process.env.RESEND_API_KEY
    deliveryWebhook = apiKey
      ? await ensureResendWebhook({ db: createAdminClient(), apiKey, endpoint: `https://${CANONICAL_HOST}/api/webhooks/resend` })
          .then((r) => (r.state === 'refused' ? `refused: ${r.reason}` : `${r.state} ${r.webhookId}`))
          .catch((err: unknown) => `not registered: ${err instanceof Error ? err.message : String(err)}`)
      : 'not registered: RESEND_API_KEY is not set'
    console.log(`[health-heartbeat] delivery webhook: ${deliveryWebhook}`)
  }

  // THE 08:00 REPORT, SENT HERE (the PM's 22:14 of 19 November 2026, item 4; src/lib/admin/morning-report-email.ts):
  // this cron runs daily at 08:00 Melbourne on Vercel's own scheduler, where GitHub's never started the state report's
  // daily job from 6 to 18 November. A failed read or send is named in the answer and the log, never thrown.
  let report: 'sent' | 'dry' | string = 'dry'
  // The provider's own id for the sent report (T10, the PM's 08:08 of 20 November 2026, item 3): kept on the report's
  // phase row, so the morning's report is proved from production's own record, never only from an inbox.
  let reportId: string | null = null
  if (!dry) {
    const now = new Date()
    try {
      const read = await readMorningReport(now)
      // THE ENGINE LEARNS INSIDE ITSELF (Lawal's 06:07 of 20 November 2026, through the PM's 06:10): its own morning
      // check records each phase that was late, failed or silent yesterday as a lesson, once (keyed by day and phase),
      // dated to yesterday's end so it reads as yesterday's; then the report carries the timetable, yesterday's lessons
      // and today's changes, all read from production. A lesson that cannot be written is said and never stops the report.
      const db = createAdminClient()
      const timetable = await readTimetable(db, now).catch((err: unknown) => ({ unread: err instanceof Error ? err.message : String(err) }))
      const midnight = now.getTime() - melbourneMinutes(now) * 60_000
      const yesterdayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date(midnight - 12 * 60 * 60_000))
      if ('rows' in timetable) {
        for (const r of timetable.rows) {
          if (!r.dayBefore) continue
          const kept = await recordLesson(db, {
            learnedAt: new Date(midnight - 60_000),
            phase: r.phase.key as PhaseKey,
            wentWrong: r.dayBefore.wentWrong,
            cause: r.dayBefore.cause,
            nowDoes: r.dayBefore.nowDoes,
            heldBy: 'src/lib/ops/lessons.ts lessonFromYesterday, read on /admin/today and in this report',
            evidence: `ops_phase_runs, phase ${r.phase.key}, ${yesterdayKey}`,
            source: 'engine',
            sourceKey: `engine:${yesterdayKey}:${r.phase.key}`,
          })
          if (typeof kept === 'object') console.error(`[health-heartbeat] the lesson for ${r.phase.key} was not recorded: ${kept.failed}`)
        }
      }
      const learned = await readLessons(db, new Date(midnight - 24 * 60 * 60_000), new Date(midnight)).catch((err: unknown) => ({ unread: err instanceof Error ? err.message : String(err) }))
      // MONDAYS, HOW FAST WE ANSWERED LAST WEEK (the PM's 15:10 item 5): by class, median, slowest and on target, with
      // the reply and yes rates; a read that fails says so in the line.
      const answers = isReportWeekday(now) ? await readAnswerTiming(db, now).catch((err: unknown) => `not read: ${err instanceof Error ? err.message : String(err)}`) : undefined
      // EVERY MORNING, MESSAGES PER CONTACT IN THE LAST SEVEN DAYS (the PM's 00:02 of 26 November 2026, item A: "The
      // 08:00 report counts messages per contact per week"); a read that fails says so in the line.
      const perContact = await readMessagesPerContact(db, now).catch((err: unknown) => `not read: ${err instanceof Error ? err.message : String(err)}`)
      // EVERY MORNING, YESTERDAY'S FIRST LETTERS AGAINST THE FLOOR, WITH THE CAUSE WHEN UNDER IT (the PM's 00:17 of
      // 26 November 2026, item D); a read that fails says so in the line.
      const floor = await readFirstLetterFloor(db, now).catch((err: unknown) => `not read: ${err instanceof Error ? err.message : String(err)}`)
      // EVERY MORNING, EVERY ACTIVE RECORD'S NEXT ACTION, AND THOSE WITHOUT ONE OR PAST THEIR TIME (Lawal's directive of
      // 26 November 2026, items H and I); a read that fails says so in the line.
      const nextActions = await readNextActions(db, now).then(nextActionsLine).catch((err: unknown) => `not read: ${err instanceof Error ? err.message : String(err)}`)
      // EVERY MORNING, YESTERDAY'S WINS AGAINST THEIR APPROVED TARGETS AND TODAY'S ACTION ON A MISS (Lawal, 26 November
      // 2026, 00:04; the PM's 00:04 item 2); each win read alone, and a failed read is named in the line.
      // Then the social pilot's eight measures as its own block (the PM's car K lean, item K4), read alone.
      const scoreboard = await readScoreboard(db, now).catch((err: unknown) => `not read: ${err instanceof Error ? err.message : String(err)}`)
        .then(async (wins) => `${wins} ${await readPilotLine(db).catch((err: unknown) => `Social pilot: not read: ${err instanceof Error ? err.message : String(err)}.`)}`)
      // EVERY MORNING, THE DEAD BOOKING LINKS THE SENTINEL HEALED, HELD OR COULD NOT DECIDE, said to the PM here, never
      // alarmed to Lawal as CRITICAL (the PM's 11:53 of 26 November 2026, item 2); a failed read is named in the line.
      const deadLinks = await readDeadLinkLine(db).catch((err: unknown) => `not read: ${err instanceof Error ? err.message : String(err)}`)
      // EVERY MORNING, EVERY SCHEDULED JOB: due runs against recorded runs, classified (the founder directive of
      // 5 December 2026, section 19; src/lib/ops/job-checklist.ts); a failed read is named, never a calm zero.
      const jobs = await readJobChecklist(db, now).catch((err: unknown) => ({ summary: `not read: ${err instanceof Error ? err.message : String(err)}`, attention: [] as string[], quiet: '' }))
      // EVERY MORNING, YESTERDAY'S SOCIAL DAY AGAINST ITS OPPORTUNITIES, led by its spec status (master order items 6
      // and 7); a failed read is UNVERIFIED with its reason, never a calm line.
      const social = await readSocialDayLine(db, now).catch((err: unknown) => `UNVERIFIED: not read: ${err instanceof Error ? err.message : String(err)}`)
      const email = morningReportEmail(read, { dateWords: melbourneDateWords(now), adminUrl: `${getSiteUrl()}/admin/today`, learned: learnedLines(timetable, learned), answers, perContact, floor, nextActions, scoreboard, deadLinks, jobs, social })
      const sentReport = await sendEmail({ to: founderDestination(), ...email, messageType: 'platform_morning_report', recipientRole: 'platform_owner' })
      reportId = sentReport.id
      report = 'sent'
    } catch (err) {
      report = `not sent: ${err instanceof Error ? err.message : String(err)}`
      console.error('[health-heartbeat] the 08:00 report was not sent:', err)
    }
    // THE TIMETABLE'S REPORT PHASE, MEASURED (src/lib/ops/phase-runs.ts): seven areas, sent or why not.
    await recordPhaseRun(createAdminClient(), { phase: 'report', ride: 'heartbeat', startedAt: now, endedAt: new Date(), units: 7, result: `the morning report ${report}${reportId ? `, Resend id ${reportId}` : ''}`, failed: report !== 'sent' })
  }

  return NextResponse.json({ ok: status !== 'critical', status, sent, report, deliveryWebhook, dry, checkedAt: new Date().toISOString(), checks: results })
}

/** Every run records itself in cron_runs (src/lib/ops/cron-run.ts). */
export const GET = withCronRun('health-heartbeat', handleGET)
