/**
 * LAW 57, ENFORCED BY MACHINE (the founder, 5 December 2026, 08:47, rule 3 of the lessons register): the guard set and
 * the release fail if a row of docs/engineering/ENGINEERING-LESSONS-REGISTER.md that applies to EventLinqs, at
 * QUALIFIED or later, names a regression test or a guard that does not exist, names none, or says VERIFIED IN
 * PRODUCTION or RESOLVED without its production evidence line; and if any row has no classification or status of the
 * five. The register is the one register (no competing copy is judged); the reading rules are in
 * ./lib/lessons-register.mjs.
 *
 * A path the Vercel upload strips (tests/ and most of docs/) is NOT JUDGED there, by the shared determination in
 * ./lib/stripped-or-deleted.mjs; anywhere else a missing path is deleted and fails. The register file itself is
 * re-included in .vercelignore, so it is judged on every host.
 *
 * A SPARSE CHECKOUT IS NOT A DELETION. Every EventLinqs window worktree runs sparse and leaves docs/ out but for the
 * paths its own list names (scripts/sparse-checkout-docs.mjs), so docs/engineering/ is absent from their disks and held
 * by git. Where git marks a missing path skip-worktree (scripts/lib/sparse-checkout.mjs), the register is read from
 * git's index, which is what this checkout would commit and push, and a row's path counts as present. Only a path git
 * does not hold either fails. Where git cannot be read (the build host), nothing is taken as sparse.
 *
 * Drilled red and green in tests/unit/guards/lessons-register.test.ts.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { judgeRows, parseRows, sparseAware } from './lib/lessons-register.mjs'
import { stateOf } from './lib/stripped-or-deleted.mjs'
import { gitAvailability, noGitLine } from './lib/git-availability.mjs'
import { leftOutOfThisCheckout, sparseAbsentPaths } from '../lib/sparse-checkout.mjs'
import { gitEnv } from '../lib/git-env.mjs'

const ROOT = process.cwd()
const TAG = '[lessons-register]'
const REGISTER = 'docs/engineering/ENGINEERING-LESSONS-REGISTER.md'

/** The paths this checkout leaves out on purpose, asked of git once and only when a path is missing. */
let sparse = null
function leftOut(path) {
  if (sparse === null) {
    sparse = new Set()
    if (gitAvailability(ROOT).usable) {
      try {
        sparse = sparseAbsentPaths(ROOT)
      } catch (err) {
        console.log(`${TAG} git could not list the paths this checkout leaves out (${err instanceof Error ? err.message : err}); none is taken as sparse`)
      }
    } else {
      console.log(noGitLine(TAG, 'the paths a sparse checkout leaves out'))
    }
  }
  return leftOutOfThisCheckout(sparse, path)
}

let text
if (existsSync(join(ROOT, REGISTER))) {
  text = readFileSync(join(ROOT, REGISTER), 'utf8')
} else {
  const s = stateOf(REGISTER, { root: ROOT })
  if (s.state === 'stripped') {
    console.log(`${TAG} NOT JUDGED [stripped] ${REGISTER}: ${s.why}`)
    process.exit(0)
  }
  if (!leftOut(REGISTER)) {
    console.error(`${TAG} FAIL: ${REGISTER} is missing (${s.why}); LAW 57 keeps the register in the repository.`)
    process.exit(1)
  }
  text = execFileSync('git', ['show', `:${REGISTER}`], { cwd: ROOT, encoding: 'utf8', env: gitEnv(), maxBuffer: 16 * 1024 * 1024 })
  console.log(`${TAG} read ${REGISTER} from git's index: this checkout leaves it out on purpose (sparse checkout, skip-worktree)`)
}

const rows = parseRows(text)
const { faults, notJudged, judged } = judgeRows(rows, sparseAware((p) => stateOf(p, { root: ROOT }).state, leftOut))
if (rows.length === 0) faults.push(`${REGISTER} holds no rows under its '## Rows' heading`)
console.log(`${TAG} did ${rows.length} rows read, ${judged} at QUALIFIED or later applying to EventLinqs judged`)
for (const n of notJudged) console.log(`${TAG} NOT JUDGED ${n}`)
console.log(`${TAG} found ${faults.length} faults`)
if (faults.length > 0) {
  for (const f of faults) console.error(`${TAG} FAIL: ${f}`)
  process.exitCode = 1
} else {
  console.log(`${TAG} PASS - every row has its classification and status, and every EventLinqs row at QUALIFIED or later names a test and a guard that exist, with production evidence where its status claims it.`)
}
