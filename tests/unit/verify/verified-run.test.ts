/**
 * PLANTED FAILURES AGAINST THE ONE VERIFICATION RUNNER (Lawal's decisions of 5 December 2026, 10:57, section 5:
 * "Deliberately introduce controlled verification failures in isolated environments ... Prove that invalid evidence
 * cannot authorise a release"; lessons register rows 29, 30 and 40). Each plant is a command that fails one way
 * (tests/fixtures/verified-run/planted.mjs); scripts/verify/verified-run.mjs must answer FAIL, exit 1, and name the
 * reason, for every one, and PASS only the clean run. The memory plant proves the recovery (section 4): completed work is
 * kept, the rest reruns, and a file that never completes is never passed.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterAll, describe, expect, it } from 'vitest'
import { completedFiles, judgeEvidence, judgeRun, recoveryStep } from '../../../scripts/verify/verified-run.mjs'

const RUNNER = 'scripts/verify/verified-run.mjs'
const PLANT = 'tests/fixtures/verified-run/planted.mjs'
const A = 'tests/fixtures/verified-run/a.test.ts'
const B = 'tests/fixtures/verified-run/b.test.ts'
const evidence = mkdtempSync(join(tmpdir(), 'verified-run-'))
afterAll(() => rmSync(evidence, { recursive: true, force: true }))

function run(kind: string, extra: string[] = []) {
  const label = `plant-${kind}`
  const r = spawnSync(process.execPath, [RUNNER, '--label', label, '--evidence', evidence, '--mandatory', `${A},${B}`, '--min-free-mb', '0', ...extra, '--', process.execPath, PLANT, kind, '{json}', '{progress}'], { encoding: 'utf8', timeout: 120_000 })
  const name = readdirSync(evidence).filter((f) => f.startsWith(`${label}-`) && f.endsWith('.json')).sort().pop()
  const record = name ? JSON.parse(readFileSync(join(evidence, name), 'utf8')) : null
  return { status: r.status, out: `${r.stdout}${r.stderr}`, record, path: name ? join(evidence, name) : null }
}

describe('a clean run passes, and its record names the tree', () => {
  it('PASS, exit 0, every mandatory file passed, the commit and the tree recorded', { timeout: 120_000 }, () => {
    const r = run('pass')
    expect(r.out).toContain('[verified-run] PASS')
    expect(r.status).toBe(0)
    expect(r.record).toMatchObject({ verdict: 'PASS', executed: 4, failed: 0, reasons: [] })
    expect(r.record.commit).toMatch(/^[0-9a-f]{40}$/)
    expect(r.record.tree).toMatch(/^[0-9a-f]{40}$/)
    expect(Object.keys(r.record.files).sort()).toEqual([A, B])
    const check = spawnSync(process.execPath, [RUNNER, '--check-evidence', r.path!, '--mandatory', `${A},${B}`], { encoding: 'utf8', timeout: 60_000 })
    expect(check.status).toBe(0)
  })
})

describe('no planted failure can pass', () => {
  const cases: [string, string[], RegExp][] = [
    ['exit1', ['--no-recover'], /EXIT 1/],
    ['exit0-failures', ['--no-recover'], /FAILED: 1 test/],
    ['zero', ['--no-recover'], /ZERO TESTS EXECUTED/],
    ['skipped', ['--no-recover'], /SKIPPED: 1 mandatory test/],
    ['missing', ['--no-recover'], /NO RESULTS: the results file was not written/],
    ['partial', ['--no-recover'], /NO RESULTS: the results file is not readable JSON/],
    ['missing-file', ['--no-recover'], /MISSING: tests\/fixtures\/verified-run\/a\.test\.ts is not in the results/],
    ['terminate', ['--no-recover'], /TERMINATED|EXIT/],
    ['timeout', ['--no-recover', '--timeout', '2'], /TIMEOUT: stopped after 2 s/],
    ['oom-always', [], /OUT OF MEMORY/],
  ]
  for (const [kind, extra, reason] of cases) {
    it(`${kind}: FAIL, exit 1, the reason named`, { timeout: 120_000 }, () => {
      const r = run(kind, extra)
      expect(r.status).toBe(1)
      expect(r.record?.verdict).toBe('FAIL')
      expect(r.record.reasons.join(' ')).toMatch(reason)
      expect(r.out).toMatch(/\[verified-run\] FAIL/)
    })
  }
  it('a whole suite that fails: the record carries what ran, never "0 executed" (heavy/el-security, 5 December 2026)', { timeout: 120_000 }, () => {
    const r = run('exit1', ['--suite', '--no-recover'])
    expect(r.status).toBe(1)
    expect(r.record).toMatchObject({ verdict: 'FAIL', mode: 'suite' })
    expect(r.record.executed).toBe(r.record.attempts[r.record.attempts.length - 1].executed)
    expect(r.record.executed).toBeGreaterThan(0)
    expect(Object.keys(r.record.files).length).toBeGreaterThan(0)
    expect(r.out).toMatch(/\[verified-run\] FAIL on [0-9a-f]{9}\/[0-9a-f]{9}: [1-9]\d* executed/)
    expect(r.out).toMatch(/reasons? for failing the run/)
    expect(r.out).not.toMatch(/thes run|nots run/)
  })
  it('memory that never frees: rerun once whole, then halves, down to one file, and never passed', { timeout: 120_000 }, () => {
    const r = run('oom-always')
    expect(r.record.attempts.map((a: { files: string[] }) => a.files.length)).toEqual([2, 2, 1, 1])
    expect(r.record.reasons.join(' ')).toContain(`${A} cannot complete alone, so it is not qualified`)
  })
})

describe('recovery keeps completed work and reruns the rest (section 4)', () => {
  it('a run that ran out of memory after one file: that file is kept, the other reruns, and the whole passes', { timeout: 120_000 }, () => {
    const r = run('oom-once')
    expect(r.status).toBe(0)
    expect(r.record.attempts).toHaveLength(2)
    expect(r.record.attempts[0]).toMatchObject({ kind: 'memory', verdict: 'FAIL' })
    expect(r.record.attempts[1].files).toEqual([B])
    expect(r.record.files[A]).toMatchObject({ state: 'passed', from: 'progress', attempt: 1 })
    expect(r.record.files[B]).toMatchObject({ state: 'passed', from: 'results', attempt: 2 })
  })
  it('a failing test is a result, never rerun; memory and termination recover', () => {
    expect(recoveryStep({ kind: 'fail', remaining: [A], tried: 1 })).toMatchObject({ kind: 'stop' })
    expect(recoveryStep({ kind: 'timeout', remaining: [A], tried: 1 })).toMatchObject({ kind: 'stop' })
    expect(recoveryStep({ kind: 'memory', remaining: [A, B], tried: 1 })).toEqual({ kind: 'rerun', groups: [[A, B]] })
    expect(recoveryStep({ kind: 'terminated', remaining: [A, B], tried: 2 })).toEqual({ kind: 'split', groups: [[A], [B]] })
  })
  it('only a file that passed whole is kept from the progress lines', () => {
    const lines = [
      { file: A, state: 'passed', errors: 0, passed: 3, failed: 0, skipped: 0, pending: 0 },
      { file: B, state: 'passed', errors: 0, passed: 2, failed: 0, skipped: 1, pending: 0 },
    ]
    expect(Object.keys(completedFiles(lines.map((l) => JSON.stringify(l)).join('\n') + '\nnot json', [A, B]))).toEqual([A])
  })
})

describe('stale or changed evidence cannot authorise a release', () => {
  const now = { commit: 'c'.repeat(40), tree: 't'.repeat(40) }
  const good = { schema: 1, verdict: 'PASS', commit: now.commit, tree: now.tree, executed: 3, files: { [A]: { state: 'passed' } } }
  it('a record of another tree is STALE; a FAIL record, an empty one or one that does not cover a file never passes', () => {
    expect(judgeEvidence(good, now, [A]).verdict).toBe('PASS')
    expect(judgeEvidence({ ...good, tree: 'x'.repeat(40) }, now, [A]).reasons.join(' ')).toContain('STALE')
    expect(judgeEvidence({ ...good, verdict: 'FAIL' }, now, [A]).verdict).toBe('FAIL')
    expect(judgeEvidence({ ...good, executed: 0 }, now, [A]).verdict).toBe('FAIL')
    expect(judgeEvidence(good, now, [A, B]).reasons.join(' ')).toContain(`does not qualify ${B}`)
    expect(judgeEvidence({ verdict: 'PASS' }, now).verdict).toBe('FAIL')
  })
  it('the command refuses a stale record with exit 1', { timeout: 60_000 }, () => {
    const stale = join(evidence, 'stale.json')
    writeFileSync(stale, JSON.stringify({ ...good, tree: 'f'.repeat(40) }))
    const r = spawnSync(process.execPath, [RUNNER, '--check-evidence', stale], { encoding: 'utf8', timeout: 60_000 })
    expect(r.status).toBe(1)
    expect(`${r.stdout}${r.stderr}`).toContain('STALE')
  })
  it('a tree that changed during the run fails the run', () => {
    const report = { numTotalTests: 1, numPassedTests: 1, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0, success: true, testResults: [{ name: A, status: 'passed', assertionResults: [{ status: 'passed', title: 'a' }] }] }
    const j = judgeRun({ exit: 0, signal: null, timedOut: false, output: '', report, reportError: null, mandatory: [A], before: now, after: { ...now, tree: 'u'.repeat(40) } })
    expect(j.verdict).toBe('FAIL')
    expect(j.reasons.join(' ')).toContain('THE TREE CHANGED DURING THE RUN')
  })
})
