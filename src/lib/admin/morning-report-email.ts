import type { MorningReport } from './morning-report'
import type { LearnedLines } from '@/lib/ops/learned-lines'

/**
 * THE 08:00 REPORT AS AN EMAIL, SENT BY VERCEL'S OWN DAILY CRON (the PM's 22:14 of 19 November 2026, item 4; the
 * mandate's section 14; law 25's names). Read on GitHub at 23:55 that night: the state report's 'the daily state' job,
 * which carried this report, ran on its 20:50 UTC schedule not once from 6 to 18 November ('the daily state=skipped' on
 * every evening run, each started by the hourly stall schedule), because GitHub's scheduler is best effort. Vercel's
 * cron /api/cron/health-heartbeat runs daily at 21:00 UTC, 08:00 in Melbourne, and already emails Lawal; this is the
 * report it sends beside the heartbeat, from the same production reads as /api/ops/state (./morning-report.ts).
 * Each of the seven areas, in law 25's order and names, says what happened yesterday and what stands today; an area
 * whose read failed says so and never prints a calm zero. Pure.
 */
export function morningReportEmail(
  report: MorningReport,
  when: {
    readonly dateWords: string
    readonly adminUrl: string
    readonly learned?: LearnedLines
    /** Mondays: how fast we answered last week, by class (src/lib/outreach/answer-report.ts; the PM's 15:10 item 5). */
    readonly answers?: string
    /** Every morning: messages per contact in the last seven days (src/lib/outreach/frequency-report.ts; the PM's 00:02 of 26 November 2026, item A). */
    readonly perContact?: string
    /** Every morning: yesterday's first letters against law 38's floor, and the cause when under it (src/lib/outreach/first-letter-floor.ts). */
    readonly floor?: string
    /** Every morning: every active record's next action, and those without one or past their time (src/lib/ops/next-actions.ts). */
    readonly nextActions?: string
    /** Every morning: yesterday's wins against their approved targets, and today's action on a miss (src/lib/ops/scoreboard.ts). */
    readonly scoreboard?: string
    /** Every morning: dead booking links healed, held, or not decided by the visitor sentinel (src/lib/health/dead-link-line.ts). */
    readonly deadLinks?: string
    /**
     * Every morning: every scheduled job's due runs against its recorded runs, classified (src/lib/ops/job-checklist.ts;
     * the founder directive of 5 December 2026, section 19). A read that failed arrives as its reason in `summary`.
     */
    readonly jobs?: { readonly summary: string; readonly attention: readonly string[]; readonly quiet: string }
    /**
     * Every morning: yesterday's 21:00 social verdict against its opportunities, led by its spec status (PASS, FAIL with
     * its cause, NO_ELIGIBLE_INPUT, or UNVERIFIED when none was recorded; src/lib/social/published-check.ts dayVerdict).
     */
    readonly social?: string
    /**
     * Every morning: the business mail waiting with a deadline, soonest first (master order section 9: 'The daily report
     * lists open deadline items'; src/lib/comms/business-inbox.ts). A read that failed arrives as its reason in `summary`.
     */
    readonly deadlines?: { readonly summary: string; readonly items: readonly string[] }
  },
): { subject: string; text: string; html: string } {
  const headline = report.allWell ? 'every area working, nothing waiting for you' : 'what needs your eye is first in each area below'
  // Each check's saved copy and Stop, on the admin's own origin (adminUrl is the report's own page, /admin/today).
  const checkUrl = (id: string) => `${new URL('/admin/page-checks', when.adminUrl).toString()}?view=${id}#copy`
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const text = [
    `Good morning Lawal,`,
    '',
    `EventLinqs, ${when.dateWords}: ${headline}.`,
    '',
    ...(when.deadlines ? [`Business mail with a deadline: ${when.deadlines.summary}`, ...when.deadlines.items.map((l) => `   ${l}`), ''] : []),
    ...report.rows.flatMap((r, i) => [`${i + 1}. ${r.area}`, `   Yesterday: ${r.yesterday}`, `   Today: ${r.today}`, '']),
    ...(report.unreadable.length > 0 ? [`Not read this morning: ${report.unreadable.join(', ')}.`, ''] : []),
    ...(report.engine ? [`The engine: ${report.engine}`, ''] : []),
    // LAW 43: every organiser page the engine checked, each with its saved copy and its Stop.
    ...((report.pageChecks ?? []).length > 0
      ? [
          `Pages the engine checked before a first letter (open one to see the saved copy, or stop it):`,
          ...(report.pageChecks ?? []).map((c) => `   ${c.organiser || 'An organiser'}: ${c.pageUrl}${c.stopped ? ' (stopped)' : ''} ${checkUrl(c.id)}`),
          '',
        ]
      : []),
    // What the engine learned, from production (Lawal's 06:07 of 20 November 2026): the timetable, yesterday's lessons, today's changes.
    ...(when.learned ? [`Today's timetable: ${when.learned.timetable}`, `Learned yesterday: ${when.learned.learned}`, `Changed today because of it: ${when.learned.changed}`, ''] : []),
    ...(when.answers ? [`How fast we answered last week: ${when.answers}`, ''] : []),
    ...(when.scoreboard ? [`Yesterday's wins: ${when.scoreboard}`, ''] : []),
    ...(when.deadLinks ? [`System, booking links: ${when.deadLinks}`, ''] : []),
    ...(when.jobs
      ? [`Every scheduled job: ${when.jobs.summary}`, ...when.jobs.attention.map((l) => `   ${l}`), ...(when.jobs.quiet ? [`   ${when.jobs.quiet}`] : []), '']
      : []),
    ...(when.social ? [`Social, yesterday at 21:00: ${when.social}`, ''] : []),
    ...(when.floor ? [`First letters: ${when.floor}`, ''] : []),
    ...(when.nextActions ? [`Next actions: ${when.nextActions}`, ''] : []),
    ...(when.perContact ? [`Messages per contact, last 7 days: ${when.perContact}`, ''] : []),
    `Everything above is read from production at the time of sending. The admin: ${when.adminUrl}`,
  ].join('\n')
  const rowsHtml = report.rows
    .map(
      (r, i) =>
        `<tr><td style="vertical-align:top;padding:8px 6px;font-weight:600">${i + 1}. ${escape(r.area)}</td>` +
        `<td style="vertical-align:top;padding:8px 6px"><strong>Yesterday:</strong> ${escape(r.yesterday)}<br/><strong>Today:</strong> ${escape(r.today)}</td></tr>`,
    )
    .join('')
  const html =
    `<div style="max-width:100%;overflow-wrap:break-word">` +
    `<p>Good morning Lawal,</p>` +
    `<p><strong>EventLinqs, ${escape(when.dateWords)}:</strong> ${escape(headline)}.</p>` +
    (when.deadlines
      ? `<p><strong>Business mail with a deadline:</strong> ${escape(when.deadlines.summary)}</p>` +
        (when.deadlines.items.length > 0 ? `<ul>${when.deadlines.items.map((l) => `<li>${escape(l)}</li>`).join('')}</ul>` : '')
      : '') +
    `<table cellpadding="0" style="width:100%;max-width:100%;table-layout:fixed;border-collapse:collapse">${rowsHtml}</table>` +
    (report.unreadable.length > 0 ? `<p>Not read this morning: ${escape(report.unreadable.join(', '))}.</p>` : '') +
    (report.engine ? `<p>The engine: ${escape(report.engine)}</p>` : '') +
    ((report.pageChecks ?? []).length > 0
      ? `<p><strong>Pages the engine checked before a first letter</strong> (open one to see the saved copy, or stop it):</p><ul>` +
        (report.pageChecks ?? [])
          .map((c) => `<li>${escape(c.organiser || 'An organiser')}: ${escape(c.pageUrl)}${c.stopped ? ' (stopped)' : ''} <a href="${checkUrl(c.id)}">Saved copy and Stop</a></li>`)
          .join('') +
        `</ul>`
      : '') +
    (when.learned
      ? `<p><strong>Today's timetable:</strong> ${escape(when.learned.timetable)}<br/><strong>Learned yesterday:</strong> ${escape(when.learned.learned)}<br/><strong>Changed today because of it:</strong> ${escape(when.learned.changed)}</p>`
      : '') +
    (when.answers ? `<p><strong>How fast we answered last week:</strong> ${escape(when.answers)}</p>` : '') +
    (when.scoreboard ? `<p><strong>Yesterday's wins:</strong> ${escape(when.scoreboard)}</p>` : '') +
    (when.deadLinks ? `<p><strong>System, booking links:</strong> ${escape(when.deadLinks)}</p>` : '') +
    (when.jobs
      ? `<p><strong>Every scheduled job:</strong> ${escape(when.jobs.summary)}</p>` +
        (when.jobs.attention.length > 0 ? `<ul>${when.jobs.attention.map((l) => `<li>${escape(l)}</li>`).join('')}</ul>` : '') +
        (when.jobs.quiet ? `<p style="color:#666">${escape(when.jobs.quiet)}</p>` : '')
      : '') +
    (when.social ? `<p><strong>Social, yesterday at 21:00:</strong> ${escape(when.social)}</p>` : '') +
    (when.floor ? `<p><strong>First letters:</strong> ${escape(when.floor)}</p>` : '') +
    (when.nextActions ? `<p><strong>Next actions:</strong> ${escape(when.nextActions)}</p>` : '') +
    (when.perContact ? `<p><strong>Messages per contact, last 7 days:</strong> ${escape(when.perContact)}</p>` : '') +
    `<p style="color:#666">Everything above is read from production at the time of sending. <a href="${when.adminUrl}">The admin</a></p>` +
    `</div>`
  return { subject: `EventLinqs 08:00 report, ${when.dateWords}: ${report.allWell ? 'all well' : 'needs your eye'}`, text, html }
}

/** The day in words in Melbourne, as Lawal reads it: 'Friday 20 November'. Pure. */
export function melbourneDateWords(now: Date): string {
  return new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'long', day: 'numeric', month: 'long' }).format(now).replace(',', '')
}
