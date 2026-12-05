import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

/*
 * A DRAFT ROUND NEVER CANCELS A READY ONE (EL COMPLETION, 5 December 2026; lessons register row 80). The security
 * release PR #376 was pushed at 17:25:21 and marked ready at 17:25:23. GitHub created the ready round first (CI run
 * 47488845269, 06:25:23Z, its jobs started) and the push's round second (run 47488846848, 06:25:24Z), whose payload
 * still said draft: every job skipped, and as the newer run of `group: ci-${{ github.ref }}` with
 * `cancel-in-progress: true` it cancelled the ready round. Lighthouse lost run 47488845263 the same way. The release
 * showed every check as skipping, and nothing would ever have run.
 *
 * A workflow that both skips a draft and cancels in progress keys its group on the draft state, so a round that judges
 * nothing can never replace one that judges everything, while two ready rounds still replace each other.
 */
const load = (createRequire(import.meta.url)('js-yaml') as { load: (s: string) => unknown }).load
const DIR = '.github/workflows'

type Workflow = { on?: unknown; concurrency?: { group?: unknown; 'cancel-in-progress'?: unknown } | string }

function atRisk(text: string, doc: Workflow): boolean {
  const on = doc.on
  const onPullRequest =
    (typeof on === 'string' && on === 'pull_request') ||
    (Array.isArray(on) && on.includes('pull_request')) ||
    (!!on && typeof on === 'object' && !Array.isArray(on) && 'pull_request' in (on as Record<string, unknown>))
  const c = doc.concurrency
  const cancels = !!c && typeof c === 'object' && c['cancel-in-progress'] === true
  const skipsDrafts = /github\.event\.pull_request\.draft\s*==\s*false/.test(text)
  return onPullRequest && cancels && skipsDrafts
}

describe('a draft round can never cancel a ready round', () => {
  const files = readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f))
  const risky = files.filter((f) => {
    const text = readFileSync(`${DIR}/${f}`, 'utf8')
    return atRisk(text, load(text) as Workflow)
  })

  it('finds the workflows that skip a draft and cancel in progress (CI and Lighthouse on 5 December)', () => {
    expect(risky).toEqual(expect.arrayContaining(['ci.yml', 'lighthouse.yml']))
  })

  for (const f of risky) {
    it(`${f} keys its concurrency group on the draft state`, () => {
      const doc = load(readFileSync(`${DIR}/${f}`, 'utf8')) as Workflow
      const group = String((doc.concurrency as { group?: unknown }).group ?? '')
      expect(group, `${f}: a draft round in "${group}" can cancel the ready round`).toMatch(/github\.event\.pull_request\.draft/)
    })
  }

  it('the check reads a workflow with the 5 December shape as at risk, and the keyed one as not cancelling across states', () => {
    const before = "on:\n  pull_request:\nconcurrency:\n  group: ci-${{ github.ref }}\n  cancel-in-progress: true\njobs:\n  a:\n    if: ${{ github.event.pull_request.draft == false }}\n    runs-on: x\n"
    expect(atRisk(before, load(before) as Workflow)).toBe(true)
    const group = String(((load(before) as Workflow).concurrency as { group?: unknown }).group)
    expect(group).not.toMatch(/github\.event\.pull_request\.draft/)
  })
})
