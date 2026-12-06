import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// A namespace import, so on a tree without the check each case fails on its own expectation, never the file's load.
import * as gate from '../../../scripts/ops/pre-push-gate.mjs'
import * as jurisdiction from '../../../scripts/ops/lighthouse-jurisdiction.mjs'

/*
 * A PULL REQUEST BEFORE THE PUSH (law 14 (p); lessons register row 193, EL ADMIN's 19:02 of 6 December 2026: "A machine
 * check (the push gate refusing a release branch with no open pull request) is TO EL COMPLETION"). PR #383's head
 * 83f27ddde was pushed at 18:37, before its pull request was opened; Vercel's status for it reads 'Canceled by Ignored
 * Build Step' (18:38), and Lighthouse run 47623796286 failed at 'Resolve Vercel preview' ten minutes later. The gate
 * now refuses, before any step, a pushed branch Vercel builds that has no open pull request.
 */
type Fn = (...a: unknown[]) => unknown
const fn = (name: string): Fn => {
  const f = (gate as unknown as Record<string, unknown>)[name]
  return typeof f === 'function' ? (f as Fn) : () => `${name} is not in the gate`
}
const needing = fn('branchesNeedingAPullRequest')
const matches = fn('branchMatches')
const judge = fn('judgePullRequests')
const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const ZERO = '0'.repeat(40)
const push = (...lines: string[]) => lines.map((l) => `${l}\n`).join('')
const anyCode = () => true
const noRule = () => ({})
const mainRule = () => ({ 'ops/session-log': false, 'heavy/*': false })

describe('which pushed branches need an open pull request', () => {
  it('a branch Vercel builds needs one; main, a deletion and a tree without the application need none', () => {
    expect(needing(push(`refs/heads/el-admin/shell ${A} refs/heads/el-admin/shell ${B}`), anyCode, noRule)).toEqual(['el-admin/shell'])
    expect(needing(push(`refs/heads/main ${A} refs/heads/main ${B}`), anyCode, noRule)).toEqual([])
    expect(needing(push(`(delete) ${ZERO} refs/heads/old ${B}`), anyCode, noRule)).toEqual([])
    expect(needing(push(`refs/heads/ops/notes ${A} refs/heads/ops/notes ${B}`), () => false, noRule)).toEqual([])
    expect(needing(push(`refs/tags/v1 ${A} refs/tags/v1 ${ZERO}`), anyCode, noRule)).toEqual([])
    expect(needing(push(`refs/heads/x ${A} refs/heads/x ${B}`, `refs/heads/y ${A} refs/heads/x ${B}`), anyCode, noRule)).toEqual(['x'])
  })

  it("a branch the pushed commit's own vercel.json keeps from Vercel needs none, and only one set to false", () => {
    const seen: string[] = []
    const at = (sha: unknown) => {
      seen.push(String(sha))
      return sha === A ? mainRule() : {}
    }
    expect(needing(push(`refs/heads/heavy/el-train7-r1 ${A} refs/heads/heavy/el-train7-r1 ${ZERO}`), anyCode, at)).toEqual([])
    expect(needing(push(`refs/heads/ops/session-log ${A} refs/heads/ops/session-log ${B}`), anyCode, at)).toEqual([])
    // Read from the pushed commit, not the working tree: the same branch from a commit whose vercel.json does not keep it.
    expect(needing(push(`refs/heads/heavy/el-train7-r1 ${B} refs/heads/heavy/el-train7-r1 ${ZERO}`), anyCode, at)).toEqual(['heavy/el-train7-r1'])
    expect(seen).toEqual([A, A, B])
    expect(needing(push(`refs/heads/heavy/x ${A} refs/heads/heavy/x ${B}`), anyCode, () => ({ 'heavy/*': true }))).toEqual(['heavy/x'])
  })

  it("a pattern is matched as Vercel's: * inside one segment, ** across them, every other character as itself", () => {
    expect(matches('heavy/*', 'heavy/el-train7-r1')).toBe(true)
    expect(matches('heavy/*', 'heavy/a/b')).toBe(false)
    expect(matches('heavy/*', 'heavyx/a')).toBe(false)
    expect(matches('heavy/**', 'heavy/a/b')).toBe(true)
    expect(matches('ops/session-log', 'ops/session-log')).toBe(true)
    expect(matches('ops/session-log', 'ops/session-logs')).toBe(false)
    expect(matches('a.b', 'axb')).toBe(false)
  })
})

describe('the pull requests judged, fail closed', () => {
  it('one open pull request lets the branch go; none refuses it', () => {
    expect(judge(['a', 'b'], (b: unknown) => (b === 'a' ? 1 : 0))).toEqual([{ branch: 'b', why: 'no open pull request has this branch as its head' }])
    expect(judge(['a'], () => 2)).toEqual([])
  })

  it('a read that fails refuses the push and says why, never assumed open', () => {
    const r = judge(['el-admin/shell'], () => {
      throw new Error('gh: not logged in\nmore')
    }) as { branch: string; why: string }[]
    expect(r).toHaveLength(1)
    expect(r[0].branch).toBe('el-admin/shell')
    expect(r[0].why).toContain('could not be read (gh: not logged in)')
    expect(judge(['x'], () => Number.NaN)).toHaveLength(1)
  })
})

describe('the gate asks before any step', () => {
  const src = readFileSync('scripts/ops/pre-push-gate.mjs', 'utf8').replace(/\r\n/g, '\n')
  it('after the push is classified and before the tree or any step is measured, refusing with law 14 (p)', () => {
    const asks = src.indexOf('judgePullRequests(branchesNeedingAPullRequest(refsText, treeHasPackageJson, vercelDeploymentAt), openPullRequests)')
    expect(asks).toBeGreaterThan(src.indexOf('const push = classifyPush(refsText, treeHasPackageJson)'))
    expect(asks).toBeGreaterThan(src.indexOf("if (push.verdict === 'skip') {"))
    expect(asks).toBeLessThan(src.indexOf('const dirty = trackedChanges()'))
    const block = src.slice(asks, src.indexOf('const dirty = trackedChanges()'))
    expect(block).toContain('if (refusals.length > 0) {')
    expect(block).toContain("Law 14 (p): a car's draft pull request is opened before its push.")
    expect(block).toContain('return 1')
  })

  it("asks GitHub in a child process through the one door to the repository's name", () => {
    expect(typeof (jurisdiction as unknown as Record<string, unknown>).repository).toBe('function')
    const check = src.slice(src.indexOf('export function branchesNeedingAPullRequest('), src.indexOf('function readStdinRefs() {'))
    expect(check).toContain("execFileSync('gh', ['pr', 'list', '--repo', repo, '--head', branch, '--state', 'open', '--json', 'number', '--jq', 'length']")
    expect(check).toContain('const repo = repository()')
    expect(check).not.toMatch(/\bfetch\(/)
  })
})
