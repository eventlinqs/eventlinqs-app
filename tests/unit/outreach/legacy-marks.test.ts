import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * THE LEGACY PROSPECT MARKS STAY IN FORCE (Lawal, 30 November 2026, 21:49: "The previous acquisition campaign is
 * closed." ... "Suppress historical prospects from new marketing campaigns unless they independently opt into the new
 * campaign or there is another valid, documented basis for contacting them." ... "Do not delete historical data
 * indiscriminately.").
 *
 * What runs is proved on TEST by scripts/verify/legacy-marks-proof.sql. This test holds the rule in the source so a
 * later in place change of the contact policy cannot drop it silently: whichever migration defines
 * outreach_contact_refusal_for last must still refuse the cadence purpose while a mark stands, and the marks are never
 * deleted by any migration.
 */
const DIR = join(process.cwd(), 'supabase', 'migrations')
const files = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort()
const text = (f: string) => readFileSync(join(DIR, f), 'utf8').replace(/\r\n/g, '\n')
const MARKS = files.find((f) => /create table if not exists public\.outreach_legacy_marks/.test(text(f)))

describe('the legacy prospect marks', () => {
  it('are created by one migration, granted to service_role only (never delete or truncate), and guarded against delete and change', () => {
    expect(MARKS, 'the migration creating public.outreach_legacy_marks').toBeTruthy()
    const sql = text(MARKS as string)
    expect(sql).toMatch(/revoke all on public\.outreach_legacy_marks from public, anon, authenticated, service_role;/)
    expect(sql).toMatch(/grant select, insert, update on public\.outreach_legacy_marks to service_role;/)
    expect(sql).not.toMatch(/grant[^;]*\b(delete|truncate)\b[^;]*outreach_legacy_marks/i)
    expect(sql).toMatch(/before update or delete on public\.outreach_legacy_marks/)
    expect(sql).toMatch(/a legacy mark is the record and is never deleted/)
  })

  it('mark every organiser that existed when the campaign closed (21:49 Melbourne, 10:49 UTC), and no later one', () => {
    const sql = text(MARKS as string)
    expect(sql).toMatch(/insert into public\.outreach_legacy_marks \(organiser_id, reason\)/)
    expect(sql).toMatch(/where o\.created_at < timestamptz '2026-11-30 10:49:00\+00'/)
  })

  it('are read by the latest definition of the contact policy, for the cadence purpose only', () => {
    const defining = files.filter((f) => /create or replace function public\.outreach_contact_refusal_for\(/.test(text(f)))
    expect(defining.length).toBeGreaterThan(0)
    const latest = text(defining[defining.length - 1])
    const body = latest.slice(latest.indexOf('create or replace function public.outreach_contact_refusal_for('))
    const cadence = body.slice(body.indexOf("if p_purpose = 'cadence' then"), body.indexOf("elsif p_purpose = 'relationship' then"))
    expect(cadence).toMatch(/from public\.outreach_legacy_marks m\s+where m\.organiser_id = c\.organiser_id and m\.lifted_at is null/)
    const others = body.slice(body.indexOf("elsif p_purpose = 'relationship' then"))
    expect(others).not.toMatch(/outreach_legacy_marks/)
  })

  it('are never deleted or truncated by any migration', () => {
    for (const f of files) {
      expect(text(f), f).not.toMatch(/delete\s+from\s+public\.outreach_legacy_marks|truncate\s+(table\s+)?public\.outreach_legacy_marks/i)
    }
  })
})
