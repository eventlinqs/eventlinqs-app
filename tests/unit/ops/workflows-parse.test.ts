import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

/*
 * EVERY WORKFLOW FILE PARSES (EL COMPLETION, 5 December 2026, 12:08). Five planted defect runs on heavy/el-drill-1 to 5
 * failed at once on GitHub ("This run likely failed because of a workflow file issue") because heavy-run.yml carried
 * `if: ${{ !contains(github.event.head_commit.message, 'SUITE ONLY: yes') }}`: a colon and a space inside a plain YAML
 * scalar, which js-yaml refuses at 28:68 ("bad indentation of a mapping entry"). Nothing parsed a workflow before the
 * push. Every file in .github/workflows is parsed here, and each must name its jobs.
 */
const load = (createRequire(import.meta.url)('js-yaml') as { load: (s: string) => unknown }).load
const DIR = '.github/workflows'

describe('every workflow file parses before it is pushed', () => {
  const files = readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f))
  it('finds the workflows', () => {
    expect(files.length).toBeGreaterThan(10)
  })
  for (const f of files) {
    it(`${f} parses and names its jobs`, () => {
      const doc = load(readFileSync(`${DIR}/${f}`, 'utf8')) as { jobs?: Record<string, unknown> } | null
      expect(doc && typeof doc === 'object').toBe(true)
      expect(Object.keys(doc?.jobs ?? {}).length).toBeGreaterThan(0)
    })
  }
  it('the plain scalar that broke heavy-run.yml is refused by the parser this test uses', () => {
    expect(() => load("jobs:\n  a:\n    if: ${{ !contains(x, 'A: b') }}\n    runs-on: x\n")).toThrow(/bad indentation/)
  })
})
