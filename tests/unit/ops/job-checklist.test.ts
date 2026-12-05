/**
 * The morning report's every-job checklist (founder directive of 5 December 2026, section 19): built from recorded runs
 * only, the jobs needing attention first, and carried in the email's text and HTML.
 */
import { describe, it, expect } from 'vitest'
import { buildJobChecklist } from '@/lib/ops/job-checklist'
import { combineDeclared, declaredOutcome } from '@/lib/ops/declared-outcome'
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
    expect(c.counts).toMatchObject({ PASS: 1, FAIL: 1, PARTIAL: 1, NOT_DUE: 1 })
    expect(c.attention[0]).toMatch(/^slot-close: FAIL; due 24, ran 24, failed 1/)
    expect(c.attention[1]).toMatch(/^big-event-hunt: PARTIAL; due 2, ran 1, failed 0/)
    expect(c.quiet).toBe('PASS: health-sentinel. NOT_DUE: weekly-digest')
    expect(c.summary).toBe('4 scheduled jobs, last 24 hours: 1 FAIL, 1 PARTIAL, 1 PASS, 1 NOT_DUE')
  })

  it('before the ledger covered the window, a silent job is UNVERIFIED, never FAIL or PASS', () => {
    const c = buildJobChecklist({ crons, rows: [], ledgerSince: null, now })
    expect(c.counts.UNVERIFIED).toBe(3)
    expect(c.counts.PASS).toBe(0)
    expect(c.counts.FAIL).toBe(0)
  })

  /*
   * The spec's statuses (automation architecture, section 30; master order item 7). Red on c7841aa6b, where a job
   * switched off by its flag, or with nothing to send, read Passed beside one that did its work.
   */
  it('a job whose every run declared a block or no input says so; a run that did work keeps PASS', () => {
    const wed = new Date('2026-12-01T23:30:00Z')
    const digest = [{ path: '/api/cron/weekly-digest', schedule: '0 20-23 * * 2,4' }]
    const runs = (summaries: string[]) => summaries.map((summary, i) => ({ job: 'weekly-digest', started_at: `2026-12-01T2${i}:00:04Z`, ok: true, summary }))
    const off = '{"outcome":"BLOCKED_AUTHORITY","ok":true,"skipped":"flag_off"}'
    const none = '{"outcome":"NO_ELIGIBLE_INPUT","ok":true,"period":"2026-12-02","sentTotal":0,"cities":[]}'
    const early = '{"outcome":"NOT_DUE","ok":true,"skipped":"not_the_hour"}'
    const sent = '{"ok":true,"period":"2026-12-02","sentTotal":2,"cities":[]}'
    const judge = (summaries: string[]) => buildJobChecklist({ crons: digest, rows: runs(summaries), ledgerSince: new Date('2026-11-01T00:00:00Z'), now: wed })
    expect(judge([off, off, off, off]).counts.BLOCKED_AUTHORITY).toBe(1)
    expect(judge([off, off, off, off]).attention[0]).toMatch(/^weekly-digest: BLOCKED_AUTHORITY; due 4, ran 4, failed 0/)
    expect(judge([early, none, none, none]).quiet).toBe('NO_ELIGIBLE_INPUT: weekly-digest')
    expect(judge([early, sent, none, none]).quiet).toBe('PASS: weekly-digest')
    expect(judge([early, early, early, early]).quiet).toBe('NOT_DUE: weekly-digest')
  })

  it('a declaration never hides a failed or missing run', () => {
    const wed = new Date('2026-12-01T23:30:00Z')
    const digest = [{ path: '/api/cron/weekly-digest', schedule: '0 20-23 * * 2,4' }]
    const rows = [0, 1, 2].map((i) => ({ job: 'weekly-digest', started_at: `2026-12-01T2${i}:00:04Z`, ok: true, summary: '{"outcome":"NO_ELIGIBLE_INPUT"}' }))
    const c = buildJobChecklist({ crons: digest, rows, ledgerSince: new Date('2026-11-01T00:00:00Z'), now: wed })
    expect(c.attention[0]).toMatch(/^weekly-digest: PARTIAL; due 4, ran 3, failed 0/)
  })
})

describe('the morning report carries it', () => {
  it('in the text and the HTML, a failed read by its reason', () => {
    const report = { allWell: false, rows: [], unreadable: [], engine: null, pageChecks: [] } as never
    const email = morningReportEmail(report, {
      dateWords: 'Saturday 5 December',
      adminUrl: 'https://www.eventlinqs.com/admin/today',
      jobs: { summary: '34 scheduled jobs, last 24 hours: 1 FAIL, 33 PASS', attention: ['slot-close: FAIL; due 24, ran 24, failed 1; last success 2026-12-05 19:20 UTC'], quiet: 'PASS: a, b' },
      social: "NO_ELIGIBLE_INPUT: nothing was scheduled to now and nothing was eligible; 0 of 3 drafted piece(s) eligible; refused by code: ASSET_UNREAD 3; 66 night(s) ahead in the guide's cities",
    })
    expect(email.text).toContain('Every scheduled job: 34 scheduled jobs, last 24 hours: 1 FAIL, 33 PASS')
    expect(email.text).toContain('   slot-close: FAIL; due 24, ran 24, failed 1')
    expect(email.html).toContain('<li>slot-close: FAIL; due 24, ran 24, failed 1; last success 2026-12-05 19:20 UTC</li>')
    expect(email.text).toContain('Social, yesterday at 21:00: NO_ELIGIBLE_INPUT: nothing was scheduled to now and nothing was eligible; 0 of 3 drafted')
    expect(email.html).toContain('<strong>Social, yesterday at 21:00:</strong> NO_ELIGIBLE_INPUT: nothing was scheduled')
    const unread = morningReportEmail(report, { dateWords: 'x', adminUrl: 'https://www.eventlinqs.com/admin/today', jobs: { summary: 'not read: cron_runs could not be read: boom', attention: [], quiet: '' } })
    expect(unread.text).toContain('Every scheduled job: not read: cron_runs could not be read: boom')
  })
})

describe('what a run declared', () => {
  it('only the answer\'s own first key counts, and only a status the spec names', () => {
    expect(declaredOutcome('{"outcome":"NO_ELIGIBLE_INPUT","ok":true}')).toBe('NO_ELIGIBLE_INPUT')
    expect(declaredOutcome('{"outcome":"BLOCKED_AUTHORITY","ok":true,"skipped":"flag_off"}')).toBe('BLOCKED_AUTHORITY')
    expect(declaredOutcome('{"ok":true,"note":{"outcome":"NOT_DUE"}}')).toBeNull()
    expect(declaredOutcome('{"outcome":"PASS"}')).toBeNull()
    expect(declaredOutcome('{"outcome":"FAIL"}')).toBeNull()
    expect(declaredOutcome('HTTP 200')).toBeNull()
    expect(declaredOutcome(null)).toBeNull()
  })
  it('combines a window: PARTIAL wins, a run that did work keeps PASS, else the weightiest declaration', () => {
    expect(combineDeclared([])).toBeNull()
    expect(combineDeclared([null, 'PARTIAL'])).toBe('PARTIAL')
    expect(combineDeclared([null, 'NO_ELIGIBLE_INPUT'])).toBeNull()
    expect(combineDeclared(['NOT_DUE', 'NO_ELIGIBLE_INPUT'])).toBe('NO_ELIGIBLE_INPUT')
    expect(combineDeclared(['NO_ELIGIBLE_INPUT', 'BLOCKED_AUTHORITY'])).toBe('BLOCKED_AUTHORITY')
    expect(combineDeclared(['BLOCKED_EXTERNAL', 'BLOCKED_AUTHORITY'])).toBe('BLOCKED_AUTHORITY')
  })
})
