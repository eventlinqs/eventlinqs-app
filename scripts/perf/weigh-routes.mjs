/**
 * EVERY ROUTE'S FIRST-LOAD WEIGHT, AND THE BASELINE THE TOOL WOULD WRITE, FROM ONE BUILD.
 *
 * EL COMPLETION, master order item 13 (5 December 2026): "Page weight marks: retake them on the current Next version
 * only with before and after measurements recorded; never raise a mark to hide a regression." A harness file of the
 * heavy/weight-* verification commits only, never merged. It reads the build already in .next through the budget
 * tool's own exports (collect, baselineFrom, readBaseline), so the numbers are the tool's, and writes into --out:
 *   weights.json            every route: gzip, brotli, uncompressed, audience, the Scope 10.3 verdict, its chunks
 *   identity.json           the host's measuring identity (platform, arch, node, next), as the guard compares it
 *   perf-budget.before.json the tree's perf-budget.json as it stands
 *   perf-budget.written.json what `first-load-budget.mjs --write-baseline` would write here, built by the same function
 * perf-budget.json itself is never written. A person reads both files before any mark is committed.
 *
 * Usage: node scripts/perf/weigh-routes.mjs --out <dir>
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { collect, baselineFrom, readBaseline } from './first-load-budget.mjs'
import { measurementIdentity } from './lib/first-load.mjs'
import { declareWork } from '../lib/work-report.mjs'

const i = process.argv.indexOf('--out')
const out = i > 0 ? process.argv[i + 1] : null
if (!out) {
  console.error('[weigh-routes] give --out <dir>')
  process.exit(1)
}
mkdirSync(out, { recursive: true })

const root = process.cwd()
const result = collect(root)
const routes = result.routes.map(({ route, gzip, brotli, uncompressed, audience, indexing, overBudget, chunks }) => ({
  route, gzip, brotli, uncompressed, audience, indexing, overBudget, chunks,
}))
writeFileSync(join(out, 'weights.json'), `${JSON.stringify({ routes, coverage: result.coverage }, null, 2)}\n`)
const identity = measurementIdentity(root)
writeFileSync(join(out, 'identity.json'), `${JSON.stringify(identity, null, 2)}\n`)

const before = readBaseline(root)
if (before) writeFileSync(join(out, 'perf-budget.before.json'), `${JSON.stringify(before, null, 2)}\n`)
const written = baselineFrom(result, before)
writeFileSync(join(out, 'perf-budget.written.json'), `${JSON.stringify(written, null, 2)}\n`)

const marks = Object.keys(written.marks ?? {}).length
const overScope = routes.filter((r) => r.overBudget).length
console.log(`[weigh-routes] identity ${JSON.stringify(identity)}`)
declareWork('weigh-routes', {
  did: { 'route weighed': routes.length, 'mark written': marks },
  found: { 'route over the Scope 10.3 budget': overScope },
})
