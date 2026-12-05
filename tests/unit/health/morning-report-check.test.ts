/**
 * The 08:00 report watched from outside itself (automation architecture of 5 December 2026, section 30: "Monitor report
 * generation itself"; master order item 7). Red on c7841aa6b, where a report that failed or never ran was said only by
 * the next morning's report: the five minute sentinel's battery had no check of it.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { morningReportVerdict } from '@/lib/health/report-check'

// 5 December 2026: 21:00 UTC on the 4th is 08:00 Melbourne (AEDT, UTC+11).
const at = (melbourne: string) => new Date(`2026-12-05T${melbourne}:00+11:00`)

describe('morningReportVerdict', () => {
  it('before 08:30 it is not due, whatever was recorded', () => {
    expect(morningReportVerdict([], at('08:10'))).toMatchObject({ id: 'morning_report', ok: true })
  })
  it('a report recorded as sent today passes, quoting its own row', () => {
    const v = morningReportVerdict([{ result: 'the morning report sent, Resend id re_1', failed: false, started_at: '2026-12-04T21:00:03Z' }], at('08:35'))
    expect(v.ok).toBe(true)
    expect(v.detail).toContain('Resend id re_1')
  })
  it('none recorded by 08:30 is a warning with the job to read', () => {
    const v = morningReportVerdict([], at('08:31'))
    expect(v).toMatchObject({ ok: false, severity: 'warning' })
    expect(v.detail).toBe('No run of the report was recorded today.')
  })
  it('a send that failed is a warning in its own words', () => {
    const v = morningReportVerdict([{ result: 'the morning report not sent: Resend 429', failed: true, started_at: '2026-12-04T21:00:03Z' }], at('09:00'))
    expect(v.ok).toBe(false)
    expect(v.detail).toContain('Resend 429')
  })
  it('a read that fails is never a pass', () => {
    expect(morningReportVerdict(null, at('09:00'), 'timeout')).toMatchObject({ ok: false })
    expect(morningReportVerdict(null, at('08:00'), 'timeout')).toMatchObject({ ok: false })
  })
  it('the five minute sentinel runs it: it is in the battery', () => {
    const src = readFileSync('src/lib/health/checks.ts', 'utf8')
    const body = src.slice(src.indexOf('export async function runAllChecks('))
    expect(body).toContain("timed('morning_report', () => checkMorningReport(createAdminClient()))")
  })
})
