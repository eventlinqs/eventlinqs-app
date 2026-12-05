/**
 * The verification runner's progress reporter (scripts/verify/verified-run.mjs). Vitest calls onTestModuleEnd as each
 * test file finishes; one JSON line per file goes to VERIFIED_RUN_PROGRESS at once, so a run that runs out of memory or
 * is terminated still leaves a durable record of the files it completed, and the runner reruns only the rest.
 * Writes nothing when VERIFIED_RUN_PROGRESS is not set.
 */
import { appendFileSync } from 'node:fs'

export default class ProgressReporter {
  onTestModuleEnd(testModule) {
    const to = process.env.VERIFIED_RUN_PROGRESS
    if (!to) return
    const counts = { passed: 0, failed: 0, skipped: 0, pending: 0 }
    for (const t of testModule.children.allTests()) {
      const s = t.result().state
      counts[s] = (counts[s] ?? 0) + 1
    }
    appendFileSync(to, `${JSON.stringify({ file: testModule.moduleId, state: testModule.state(), errors: testModule.errors().length, ...counts })}\n`)
  }
}
