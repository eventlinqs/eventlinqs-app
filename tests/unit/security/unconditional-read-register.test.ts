/**
 * The guard for the unconditional read class (production finding of 3 December
 * 2026, EVIDENCE/SECURITY-3DEC/prod-roles-read.md; probed again 5 December
 * 2026 with the public anon key, EVIDENCE/EL-5DEC/security/prod-before-*.txt).
 *
 * A permissive SELECT policy written USING (true) that reaches anon publishes
 * every row of the table to anyone holding the anon key, which every page's
 * source carries. On 3 December fifteen tables had one. Most are reference data
 * a public page renders (genres, city geography, seat maps); three were not:
 * tax_rules (no public page reads it), dynamic_pricing_rules (read only by the
 * organiser's own pricing screen) and ticket_price_history (every event's price
 * moves, drafts and hidden tiers included). feature_flags also published who
 * last changed each flag and its internal description.
 *
 * The rule: every table an untrusted role can read without a condition is
 * named in PUBLIC_REFERENCE with the reason it is public. A new one fails here
 * until someone writes that reason down, which is a security decision made in
 * review, never by default.
 */
import { describe, it, expect, afterAll } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync, readdirSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  scanMigrations,
  DEFAULT_MIGRATIONS_DIR,
  PUBLIC_REFERENCE,
} from '../../../scripts/security/rls-exposure-scan.mjs'

const scratch: string[] = []
function realMigrationsPlus(extraFilename: string, extraSql: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'rls-uncond-'))
  scratch.push(dir)
  for (const f of readdirSync(DEFAULT_MIGRATIONS_DIR)) {
    if (f.endsWith('.sql')) copyFileSync(path.join(DEFAULT_MIGRATIONS_DIR, f), path.join(dir, f))
  }
  writeFileSync(path.join(dir, extraFilename), extraSql)
  return dir
}
afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true })
})

describe('unconditional reads by an untrusted role', () => {
  const result = scanMigrations()

  it('every table readable without a condition is in the reviewed register', () => {
    expect(result.unregisteredUnconditional).toEqual([])
  })

  it('the register holds no table that is no longer unconditional', () => {
    expect(result.staleReference).toEqual([])
  })

  it('tax_rules, dynamic_pricing_rules and ticket_price_history are not readable by anyone without a condition', () => {
    const open = new Set(result.unconditional.map((u: { table: string }) => u.table))
    expect(open.has('tax_rules')).toBe(false)
    expect(open.has('dynamic_pricing_rules')).toBe(false)
    expect(open.has('ticket_price_history')).toBe(false)
  })

  it('an anonymous visitor sees a flag and whether it is on, never its description or who changed it', () => {
    expect([...result.visibleColumns('feature_flags', 'anon')].sort()).toEqual(['enabled', 'flag'])
    expect([...result.visibleColumns('feature_flags', 'authenticated')].sort()).toEqual(['enabled', 'flag'])
  })

  it('tax_rules is not readable by anon or authenticated at all', () => {
    expect(result.visibleColumns('tax_rules', 'anon')).toEqual([])
    expect(result.visibleColumns('tax_rules', 'authenticated')).toEqual([])
  })

  it('no policy lets a visitor write email_subscribers straight through the Data API', () => {
    const writes = [...result.policies.values()].filter(
      (p: { table: string; cmd: string }) => p.table === 'email_subscribers' && p.cmd !== 'SELECT',
    )
    expect(writes).toEqual([])
  })

  it('every register entry carries a reason', () => {
    for (const [table, why] of Object.entries(PUBLIC_REFERENCE)) {
      expect(typeof why, table).toBe('string')
      expect((why as string).length, table).toBeGreaterThan(20)
    }
  })

  it('fires on a new USING (true) table (drill)', () => {
    const dir = realMigrationsPlus(
      '29991231000001_drill.sql',
      'CREATE TABLE public.drill_secrets (id uuid primary key, note text);\n' +
        'ALTER TABLE public.drill_secrets ENABLE ROW LEVEL SECURITY;\n' +
        'CREATE POLICY "drill read" ON public.drill_secrets FOR SELECT USING (true);\n',
    )
    const drilled = scanMigrations(dir)
    expect(drilled.unregisteredUnconditional.map((u: { table: string }) => u.table)).toContain('drill_secrets')
  })

  it('does not fire when the table is closed to the untrusted roles by privilege (drill)', () => {
    const dir = realMigrationsPlus(
      '29991231000001_drill.sql',
      'CREATE TABLE public.drill_secrets (id uuid primary key, note text);\n' +
        'ALTER TABLE public.drill_secrets ENABLE ROW LEVEL SECURITY;\n' +
        'CREATE POLICY "drill read" ON public.drill_secrets FOR SELECT USING (true);\n' +
        'REVOKE ALL ON public.drill_secrets FROM anon, authenticated;\n',
    )
    const drilled = scanMigrations(dir)
    expect(drilled.unregisteredUnconditional.map((u: { table: string }) => u.table)).not.toContain('drill_secrets')
  })
})
