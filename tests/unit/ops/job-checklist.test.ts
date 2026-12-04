/**
 * The morning report's every-job checklist (founder directive of 5 December 2026, section 19): built from recorded runs
 * only, the jobs needing attention first, and carried in the email's text and HTML.
 */
import { describe, it, expect } from 'vitest'
import { buildJobChecklist } from '@/lib/ops/job-checklist'
import { morningReportEmail } from '@/lib/admin/morning-report-email'

const now = new Date('2026-12-05T21:00:00Z')
const crons = [
  { path: '/api/cron/health-sentinel', schedule: '0 * * * *' },
  { path: '/api/cron/weekly-digest', schedule: '0 20-23 * * 2,4' },
  { path: '/api/cron/big-event-hunt', schedule: '0 4,18 * * *' },
  { path: '/api/cron/slot-close', schedule: '20 * * * *' },
]
const hourly = (job: string, ok: (h: number) => boolean) =>
  Array.from({ length: 24 }, (_, i) => ({ job, started_at: new Date(now.getTime() - (24 - i) * 3600e3 + (job === 'slot-close' ? 20 * 60e3 : 0)).toISOString(), ok: ok(i) }))

describe('buildJobChecklist', () => {
  it('judges every scheduled job and puts the ones needing attention first', () => {
    const rows = [
      ...hourly('health-sentinel', () => true),
      ...hourly('slot-close', (i) => i !== 23), // the newest run failed
      { job: 'big-event-hunt', started_at: '2026-12-05T04:00:05Z', ok: true }, // 18:00 missed
    ]
    const c = buildJobChecklist({ crons, rows, ledgerSince: new Date('2026-12-01T00:00:00Z'), now })
    expect(c.counts).toMatchObject({ Passed: 1, Failed: 1, 'Partially completed': 1, 'Not yet due': 1 })
    expect(c.attention[0]).toMatch(/^slot-close: Failed; due 24, ran 24, failed 1/)
    expect(c.attention[1]).toMatch(/^big-event-hunt: Partially completed; due 2, ran 1, failed 0/)
    expect(c.quiet).toBe('Passed: health-sentinel. Not yet due: weekly-digest')
    expect(c.summary).toBe('4 scheduled jobs, last 24 hours: 1 Failed, 1 Partially completed, 1 Passed, 1 Not yet due')
  })

  it('before the ledger covered the window, a silent job is Unverified, never Failed or Passed', () => {
    const c = buildJobChecklist({ crons, rows: [], ledgerSince: null, now })
    expect(c.counts.Unverified).toBe(3)
    expect(c.counts.Passed).toBe(0)
    expect(c.counts.Failed).toBe(0)
  })
})

describe('the morning report carries it', () => {
  it('in the text and the HTML, a failed read by its reason', () => {
    const report = { allWell: false, rows: [], unreadable: [], engine: null, pageChecks: [] } as never
    const email = morningReportEmail(report, {
      dateWords: 'Saturday 5 December',
      adminUrl: 'https://www.eventlinqs.com/admin/today',
      jobs: { summary: '34 scheduled jobs, last 24 hours: 1 Failed, 33 Passed', attention: ['slot-close: Failed; due 24, ran 24, failed 1; last success 2026-12-05 19:20 UTC'], quiet: 'Passed: a, b' },
    })
    expect(email.text).toContain('Every scheduled job: 34 scheduled jobs, last 24 hours: 1 Failed, 33 Passed')
    expect(email.text).toContain('   slot-close: Failed; due 24, ran 24, failed 1')
    expect(email.html).toContain('<li>slot-close: Failed; due 24, ran 24, failed 1; last success 2026-12-05 19:20 UTC</li>')
    const unread = morningReportEmail(report, { dateWords: 'x', adminUrl: 'https://www.eventlinqs.com/admin/today', jobs: { summary: 'not read: cron_runs could not be read: boom', attention: [], quiet: '' } })
    expect(unread.text).toContain('Every scheduled job: not read: cron_runs could not be read: boom')
  })
})
