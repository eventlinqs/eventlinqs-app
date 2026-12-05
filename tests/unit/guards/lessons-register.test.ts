/**
 * LAW 57's guard, drilled red and green (the founder's refinement of 5 December 2026, 08:47, rule 3; the PM's 08:48:
 * "with its own red and green proof"). The guard fails when a row applying to EventLinqs at QUALIFIED or later names a
 * test or guard that does not exist, or names none, or claims production without its evidence; it passes the register
 * as committed, and it never judges a path the upload stripped as deleted.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { appliesTo, judgeRows, parseRows, sparseAware } from '../../../scripts/guards/lib/lessons-register.mjs'

type State = 'present' | 'stripped' | 'deleted'
const sheet = (rows: string[]) => ['# Engineering lessons register', '', '## Rules', '1. rules', '', '## Rows (seeded)', '', ...rows].join('\n')
const disk = (present: string[], stripped: string[] = []) => (p: string): State => (present.includes(p) ? 'present' : stripped.includes(p) ? 'stripped' : 'deleted')

describe('the register read by machine', () => {
  it('reads each row: classification, status, who it applies to, its tests, guards and production evidence', () => {
    const [r] = parseRows(sheet(['17. CONFIRMED INCIDENT. The newsletter of 4 Dec did not go. Regression test: tests/unit/newsletter/weekly-digest-editions.test.ts; Guard: scripts/guards/consent-dates-are-zoned.mjs; Applies: all. Status: QUALIFIED.']))
    expect(r).toMatchObject({ number: 17, classification: 'CONFIRMED INCIDENT', status: 'QUALIFIED', applies: 'all' })
    expect(r.tests).toEqual(['tests/unit/newsletter/weekly-digest-editions.test.ts'])
    expect(r.guards).toEqual(['scripts/guards/consent-dates-are-zoned.mjs'])
  })
  it("a row scoped to this repository uses its own fields; a BookedProof row is not this repository's", () => {
    const [both, bp] = parseRows(sheet([
      '1. ARCHITECTURAL WEAKNESS. X. Regression test (BookedProof): tests/bp.test.ts; Regression test (EventLinqs): tests/el.test.ts; Guard (EventLinqs): scripts/guards/el.mjs; Applies: all. Status: QUALIFIED.',
      '2. CONFIRMED DEFECT (BookedProof). A pay link paid twice. Status: QUALIFIED.',
    ]))
    expect(both.tests).toEqual(['tests/el.test.ts'])
    expect(appliesTo(bp)).toBe(false)
    expect(appliesTo(bp, 'BookedProof')).toBe(true)
  })
  it('reads a path whole when its extension starts with a shorter one: .tsx is not .ts, .json is not .js (row 81)', () => {
    // EL COMPLETION, 5 December 2026: row 74 named tests/component/claim-link-on-listing.test.tsx and the reader took
    // tests/component/claim-link-on-listing.test.ts, a file that does not exist, so a true row would fail the guard.
    const [r] = parseRows(sheet(['18. CONFIRMED DEFECT. X. Regression test: tests/component/claim-link-on-listing.test.tsx, tests/unit/a.test.ts; Guard: scripts/guards/lib/plan.json; Production evidence: read; Applies: all. Status: VERIFIED IN PRODUCTION.']))
    expect(r.tests).toEqual(['tests/component/claim-link-on-listing.test.tsx', 'tests/unit/a.test.ts'])
    expect(r.guards).toEqual(['scripts/guards/lib/plan.json'])
    const exact = disk(['tests/component/claim-link-on-listing.test.tsx', 'tests/unit/a.test.ts', 'scripts/guards/lib/plan.json'])
    expect(judgeRows([r], exact).faults).toEqual([])
  })
})

describe('red: the guard fails', () => {
  it('a QUALIFIED row naming a test that does not exist', () => {
    const rows = parseRows(sheet(['3. CONFIRMED DEFECT. Y. Regression test: tests/unit/gone.test.ts; Guard: scripts/guards/here.mjs; Applies: EventLinqs. Status: QUALIFIED.']))
    expect(judgeRows(rows, disk(['scripts/guards/here.mjs'])).faults).toEqual(['row 3 (QUALIFIED): tests/unit/gone.test.ts does not exist'])
  })
  it('a QUALIFIED row naming no guard', () => {
    const rows = parseRows(sheet(['4. CONFIRMED DEFECT. Y. Regression test: tests/unit/here.test.ts; Applies: all. Status: QUALIFIED.']))
    expect(judgeRows(rows, disk(['tests/unit/here.test.ts'])).faults).toEqual(['row 4 (QUALIFIED): names no guard or release check by path'])
  })
  it('a RESOLVED row with no production evidence line', () => {
    const rows = parseRows(sheet(['5. CONFIRMED INCIDENT. Z. Regression test: tests/unit/here.test.ts; Guard: scripts/guards/here.mjs; Applies: all. Status: RESOLVED.']))
    expect(judgeRows(rows, disk(['tests/unit/here.test.ts', 'scripts/guards/here.mjs'])).faults).toEqual(["row 5 (RESOLVED): no 'Production evidence:' line"])
  })
  it('a row with no status, or no classification', () => {
    const rows = parseRows(sheet(['6. CONFIRMED DEFECT. No status here.', '7. A NOTE. Status: OPEN.']))
    expect(judgeRows(rows, disk([])).faults).toEqual(['row 6: no status of the five (OPEN, CORRECTION COMMITTED, QUALIFIED, VERIFIED IN PRODUCTION, RESOLVED)', 'row 7: no classification of the five (CONFIRMED INCIDENT, CONFIRMED DEFECT, ARCHITECTURAL WEAKNESS, PREVENTIVE LESSON, SUSPECTED RISK)'])
  })
})

describe('a sparse checkout is not a deletion', () => {
  const rows = parseRows(sheet(['11. CONFIRMED DEFECT. Y. Regression test: tests/unit/here.test.ts; Guard: docs/engineering/check.md; Applies: all. Status: QUALIFIED.']))
  it('green: a path git holds and this checkout leaves out counts as present', () => {
    const state = sparseAware(disk(['tests/unit/here.test.ts']), (p) => p === 'docs/engineering/check.md')
    expect(judgeRows(rows, state)).toEqual({ faults: [], notJudged: [], judged: 1 })
  })
  it('red: a missing path git does not mark sparse still fails, and a stripped one stays not judged', () => {
    expect(judgeRows(rows, sparseAware(disk(['tests/unit/here.test.ts']), () => false)).faults).toEqual(['row 11 (QUALIFIED): docs/engineering/check.md does not exist'])
    const stripped = sparseAware(disk([], ['tests/unit/here.test.ts']), () => true)
    expect(stripped('tests/unit/here.test.ts')).toBe('stripped')
  })
})

describe('green: the guard passes', () => {
  it('a RESOLVED row with its test, guard and production evidence; OPEN rows are not judged for paths', () => {
    const rows = parseRows(sheet([
      '8. CONFIRMED INCIDENT. Z. Regression test: tests/unit/here.test.ts; Guard: scripts/guards/here.mjs; Production evidence: the 9 Dec edition sent, digest_sends read back; Applies: all. Status: RESOLVED.',
      '9. PREVENTIVE LESSON. Build production and validation together. Applies: all. Status: OPEN.',
    ]))
    expect(judgeRows(rows, disk(['tests/unit/here.test.ts', 'scripts/guards/here.mjs']))).toEqual({ faults: [], notJudged: [], judged: 1 })
  })
  it('a path the upload stripped is not judged, never failed', () => {
    const rows = parseRows(sheet(['10. CONFIRMED DEFECT. Y. Regression test: tests/unit/here.test.ts; Guard: scripts/guards/here.mjs; Applies: all. Status: QUALIFIED.']))
    expect(judgeRows(rows, disk(['scripts/guards/here.mjs'], ['tests/unit/here.test.ts']))).toEqual({ faults: [], notJudged: ['row 10: tests/unit/here.test.ts (stripped by the upload)'], judged: 1 })
  })
  it('the register as committed passes, run as the guard set runs it (from git where a sparse checkout leaves it out)', () => {
    const out = execFileSync(process.execPath, ['scripts/guards/lessons-register.mjs'], { encoding: 'utf8' })
    expect(out).toMatch(/\[lessons-register\] did [1-9]\d* rows read/)
    expect(out).toContain('[lessons-register] PASS')
  })
  it('is in the guard set, so the release runs it', () => {
    expect(readFileSync('scripts/guards/run-guards.mjs', 'utf8')).toContain("'scripts/guards/lessons-register.mjs'")
  })
})
