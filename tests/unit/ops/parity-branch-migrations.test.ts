import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { ciParityWaitsForMigrate, judgePendingMigrations } from '../../../scripts/ops/production-parity.mjs'

/*
 * WHO JUDGES A PENDING MIGRATION (EL COMPLETION, 5 December 2026; lessons register row 42). The security release's
 * gated push stopped at 11:20 on production parity: "FAIL schema: production ... is BEHIND this tree by 1 migration(s)",
 * the one migration the car itself adds, which the pipeline applies only once the pull request is ready, and the step's
 * words put it on the founder's list ("Applying a migration to production is the founder's step"), against his ruling of
 * 19 November 2026. Red before the change (no judgePendingMigrations), green after.
 */
const m = (file: string) => ({ file, version: file.slice(0, 14) })
const OURS = m('20261205020001_close_public_reads.sql')
const MAINS = m('20261204100001_on_main_already.sql')
const ON_MAIN = new Set(['20261204100001_on_main_already.sql', '20261101000001_older.sql'])
const where = { inCi: false, onMain: ON_MAIN, ciJudgesAfterMigrate: true }

describe('judgePendingMigrations', () => {
  test('locally, a migration this branch adds over origin/main is not judged here; one main already carries still fails', () => {
    const j = judgePendingMigrations([MAINS, OURS], where)
    expect(j.notJudgedHere).toEqual([OURS])
    expect(j.failing).toEqual([MAINS])
    expect(j.why).toBe('origin/main already carries them, so main is ahead of production')
  })
  test('in CI every pending migration fails, whoever adds it', () => {
    const j = judgePendingMigrations([OURS], { ...where, inCi: true })
    expect(j.failing).toEqual([OURS])
    expect(j.notJudgedHere).toEqual([])
  })
  test("fails closed when origin/main's list cannot be read, or reads empty", () => {
    expect(judgePendingMigrations([OURS], { ...where, onMain: null }).failing).toEqual([OURS])
    expect(judgePendingMigrations([OURS], { ...where, onMain: new Set<string>() }).failing).toEqual([OURS])
  })
  test("fails closed when CI's parity no longer waits for the pipeline's migrations", () => {
    const j = judgePendingMigrations([OURS], { ...where, ciJudgesAfterMigrate: false })
    expect(j.failing).toEqual([OURS])
    expect(j.why).toContain('no longer waits')
  })
  test('nothing pending is nothing to judge', () => {
    expect(judgePendingMigrations([], where)).toMatchObject({ failing: [], notJudgedHere: [] })
  })
})

describe('ciParityWaitsForMigrate', () => {
  test("reads the real ci.yml: production parity waits for the pipeline's migrations", () => {
    expect(ciParityWaitsForMigrate(readFileSync('.github/workflows/ci.yml', 'utf8'))).toBe(true)
  })
  test('a job that no longer needs migrate, a list without it, or no job at all reads false; a list with it reads true', () => {
    const job = (needs: string) => `jobs:\n  migrate:\n    runs-on: x\n  production-parity:\n    name: production parity\n${needs}    runs-on: x\n  test:\n    needs: migrate\n`
    expect(ciParityWaitsForMigrate(job('    needs: migrate\n'))).toBe(true)
    expect(ciParityWaitsForMigrate(job('    needs: [verify, migrate]\n'))).toBe(true)
    expect(ciParityWaitsForMigrate(job(''))).toBe(false)
    expect(ciParityWaitsForMigrate(job('    needs: [verify]\n'))).toBe(false)
    expect(ciParityWaitsForMigrate('jobs:\n  test:\n    needs: migrate\n')).toBe(false)
  })
})

describe('the words', () => {
  const src = readFileSync('scripts/ops/production-parity.mjs', 'utf8')
  test("no migration is put on the founder's list", () => {
    expect(src).not.toContain("is the founder\\'s step")
    expect(src).not.toContain('npm run migrate:production -- --expect')
    expect(src).toContain("A migration is never put on Lawal's list")
  })
  test('what was not judged here is said, never passed silently', () => {
    expect(src).toContain('schema: NOT JUDGED HERE - ')
    expect(src).toContain('NOT JUDGED HERE: CI\'s production parity judges them after the pipeline applies them')
  })
})
