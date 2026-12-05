// PLANTED FAILURES for the verification runner (tests/unit/verify/verified-run.test.ts; Lawal's 10:57 section 5).
// Behaves like a test command that writes vitest's JSON results to argv[3] and progress lines to argv[4], failing in
// the way argv[2] names. Run only by the runner, from that test. Never a real test.
import { appendFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const [, , kind, json, progress] = process.argv
const attempt = Number(process.env.VERIFIED_RUN_ATTEMPT ?? '1')
const files = (process.env.VERIFIED_RUN_FILES ?? '').split(',').filter(Boolean)
const test = (status, title) => ({ status, title, fullName: title })
const fileResult = (file, tests) => ({ name: resolve(file), status: tests.some((t) => t.status === 'failed') ? 'failed' : 'passed', message: '', assertionResults: tests })
function report(results) {
  const all = results.flatMap((r) => r.assertionResults)
  const n = (s) => all.filter((t) => t.status === s).length
  return { numTotalTests: all.length, numPassedTests: n('passed'), numFailedTests: n('failed'), numPendingTests: n('skipped') + n('pending'), numTodoTests: n('todo'), success: n('failed') === 0 && results.length > 0, testResults: results }
}
const passing = (fs = files) => report(fs.map((f) => fileResult(f, [test('passed', `${f} one`), test('passed', `${f} two`)])))
const progressLine = (f) => appendFileSync(progress, `${JSON.stringify({ file: resolve(f), state: 'passed', errors: 0, passed: 2, failed: 0, skipped: 0, pending: 0 })}\n`)
const oom = () => {
  console.error('FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory')
  process.exit(134)
}

switch (kind) {
  case 'pass':
    writeFileSync(json, JSON.stringify(passing()))
    break
  case 'exit1':
    writeFileSync(json, JSON.stringify(passing()))
    process.exit(1)
    break
  case 'exit0-failures': // what a shell pipeline that hides an exit status reports
    writeFileSync(json, JSON.stringify(report([fileResult(files[0], [test('passed', 'a'), test('failed', 'b')])])))
    break
  case 'zero':
    writeFileSync(json, JSON.stringify({ numTotalTests: 0, numPassedTests: 0, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0, success: true, testResults: [] }))
    break
  case 'skipped':
    writeFileSync(json, JSON.stringify(report([fileResult(files[0], [test('passed', 'a'), test('skipped', 'b')])])))
    break
  case 'missing':
    break
  case 'partial':
    writeFileSync(json, JSON.stringify(passing()).slice(0, 40))
    break
  case 'missing-file':
    writeFileSync(json, JSON.stringify(passing(files.slice(1))))
    break
  case 'terminate':
    process.kill(process.pid, 'SIGKILL')
    break
  case 'timeout':
    setTimeout(() => writeFileSync(json, JSON.stringify(passing())), 30000)
    break
  case 'oom-once': // the first file completes, then the heap runs out; the next attempt has the memory
    if (attempt === 1) {
      progressLine(files[0])
      oom()
    }
    writeFileSync(json, JSON.stringify(passing()))
    break
  case 'oom-always':
    oom()
    break
  default:
    console.error(`unknown plant ${kind}`)
    process.exit(2)
}
