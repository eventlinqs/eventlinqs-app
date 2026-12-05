/**
 * ONE VERIFICATION RUNNER (Lawal's decisions of 5 December 2026, 10:57, sections 3 to 5; the PM's 10:58; lessons register
 * rows 29, 30 and 40). A requirement is PASSED only when the required tests actually ran, completed, produced valid
 * results, and those results name the exact commit and working tree being qualified. An exit status alone never passes:
 * on 5 December a terminated type check was read as success, and a shell pipeline can turn any failure into exit 0.
 *
 * WHAT IT JUDGES (judgeRun, pure). PASS needs all of: exit 0 and no signal; not stopped by the timeout; the results file
 * present and readable; more than zero tests executed; no failed test; no skipped, pending or todo test (every test in a
 * mandatory file is mandatory); every mandatory file in the results, passed, with at least one passed test; the reporter's
 * own success flag; and the commit and the working tree the same at the end as at the start. Anything else is FAIL, with
 * every reason named. Memory exhaustion and termination are told apart from a failing test, because only they recover.
 *
 * HOW IT RECOVERS (recoveryStep, pure; the PM's 10:58 item 3). A failing test is a result and is never rerun. A run that
 * ran out of memory or was terminated keeps every file the progress reporter recorded as completed and passed, waits
 * until free memory reaches the floor, reruns the rest once at the same heap, then splits what is left in halves, each
 * run alone, down to one file. A file that still cannot complete alone is FAIL: the standard is never lowered.
 *
 * WHAT IT WRITES. One evidence record (JSON) per run in --evidence: schema, label, commit, tree (the working tree's own
 * git tree id, untracked files included), command, every attempt with its exit, signal, timeout, counts and reasons,
 * each mandatory file's result and where it came from, the totals, the verdict and its reasons. --check-evidence judges
 * a record against the tree as it is now (judgeEvidence). The configuration qualified is the TREE: git's content hash of
 * every file, so a record from another tree is STALE and never passes; the commit is recorded beside it, and a record
 * made on a verification commit of the same tree (Lawal's 11:53: heavy runs on GitHub) qualifies the car that commits
 * that same tree.
 *
 * SUITE MODE (--suite): the whole suite runs; every failure anywhere fails; the named files are mandatory, so a test
 * not run in them fails; a test not run elsewhere (a check that needs a database this host lacks) is listed by name as
 * NOT RUN, never counted as passed. A suite that runs out of memory reruns whole once, then stops.
 *
 * Usage, from the repository root:
 *   node scripts/verify/verified-run.mjs --label <name> --evidence <dir> --mandatory <file>[,<file>...]
 *        [--suite] [--timeout <seconds>] [--heap <MB>] [--min-free-mb <MB>] [--no-recover] [-- <command with {json} and {progress}>]
 *   node scripts/verify/verified-run.mjs --check-evidence <record.json> [--mandatory <file>[,<file>...]]
 * Without a command it runs vitest (on the mandatory files, or the whole suite) with the default, JSON and progress
 * reporters. Exit 0 only on PASS.
 */
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { freemem, tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { declareWork } from '../lib/work-report.mjs'

export const SCHEMA = 1
const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const OOM = /JavaScript heap out of memory|Reached heap limit|ERR_WORKER_OUT_OF_MEMORY|reaching memory limit|Allocation failed/i
/** Exit codes of a process ended from outside or by an abort, on Linux and Windows (STATUS_STACK_BUFFER_OVERRUN, access violation). */
const ABNORMAL_EXIT = new Set([134, 137, 139, 143, 3, 3221225477, 3221226505, -1073741819, -1073740791])

const posix = (p) => p.replace(/\\/g, '/')
/** A results file name, as the reporter writes it (absolute), against the repository root. */
export const repoPath = (p, root = ROOT) => posix(relative(root, resolve(root, p)))

/**
 * Judges one attempt. Pure.
 * @param {{ exit: number|null, signal: string|null, timedOut: boolean, timeoutS?: number, output: string,
 *   report: any, reportError: string|null, mandatory: string[], before: {commit:string,tree:string}|null,
 *   after: {commit:string,tree:string}|null, root?: string }} r
 */
export function judgeRun(r) {
  const reasons = []
  const root = r.root ?? ROOT
  const oom = OOM.test(r.output ?? '')
  const terminated = r.signal !== null || (r.exit !== null && ABNORMAL_EXIT.has(r.exit))
  if (r.timedOut) reasons.push(`TIMEOUT: stopped after ${r.timeoutS ?? '?'} s, with its whole process tree`)
  if (oom) reasons.push('OUT OF MEMORY: the output reports the heap exhausted')
  if (r.signal !== null) reasons.push(`TERMINATED by ${r.signal}`)
  else if (r.exit === null) reasons.push('TERMINATED: no exit status')
  else if (r.exit !== 0) reasons.push(`EXIT ${r.exit}${terminated ? ' (an abnormal end)' : ''}`)
  const files = {}
  const notRun = []
  let executed = 0
  let skipped = 0
  let failed = 0
  if (!r.report) reasons.push(`NO RESULTS: ${r.reportError ?? 'the results file was not written'}`)
  else {
    const rep = r.report
    const n = (k) => (Number.isInteger(rep[k]) ? rep[k] : NaN)
    if (!Array.isArray(rep.testResults) || [n('numTotalTests'), n('numPassedTests'), n('numFailedTests')].some(Number.isNaN)) {
      reasons.push('INCOMPLETE RESULTS: the results file lacks its counts or its file list')
    } else {
      failed = n('numFailedTests')
      executed = n('numPassedTests') + failed
      skipped = (n('numPendingTests') || 0) + (n('numTodoTests') || 0)
      if (n('numTotalTests') === 0 || executed === 0) reasons.push('ZERO TESTS EXECUTED')
      if (failed > 0) reasons.push(`FAILED: ${failed} test(s)`)
      if (skipped > 0 && !r.suite) reasons.push(`SKIPPED: ${skipped} mandatory test(s) did not run (skipped, pending or todo)`)
      if (rep.success !== true) reasons.push('the reporter did not record success')
      for (const t of rep.testResults) {
        const a = Array.isArray(t.assertionResults) ? t.assertionResults : []
        const count = (s) => a.filter((x) => x.status === s).length
        const file = repoPath(t.name, root)
        files[file] = {
          state: t.status,
          passed: count('passed'),
          failed: count('failed'),
          skipped: a.length - count('passed') - count('failed'),
          from: 'results',
        }
        if (t.status !== 'passed' && count('failed') === 0) reasons.push(`FAILED FILE: ${file} did not load or run (${String(t.message ?? '').slice(0, 160)})`)
        for (const x of a) if (x.status !== 'passed' && x.status !== 'failed') notRun.push(`${file} > ${x.fullName ?? x.title}`)
      }
    }
  }
  for (const m of r.mandatory) {
    const f = files[repoPath(m, root)]
    if (!r.report) continue
    if (!f) reasons.push(`MISSING: ${repoPath(m, root)} is not in the results`)
    else if (f.state !== 'passed' || f.passed === 0 || f.failed > 0 || f.skipped > 0) {
      reasons.push(`INCOMPLETE: ${repoPath(m, root)} is ${f.state} with ${f.passed} passed, ${f.failed} failed, ${f.skipped} not run`)
    }
  }
  if (!r.before || !r.after) reasons.push('THE TREE COULD NOT BE READ, so the evidence cannot name what it qualifies')
  else if (r.before.commit !== r.after.commit || r.before.tree !== r.after.tree) {
    reasons.push(`THE TREE CHANGED DURING THE RUN: ${r.before.commit.slice(0, 9)}/${r.before.tree.slice(0, 9)} became ${r.after.commit.slice(0, 9)}/${r.after.tree.slice(0, 9)}`)
  }
  const kind = reasons.length === 0 ? 'pass' : oom ? 'memory' : r.timedOut ? 'timeout' : terminated && !r.report ? 'terminated' : 'fail'
  return { verdict: reasons.length === 0 ? 'PASS' : 'FAIL', kind, reasons, executed, skipped, failed, files, notRun }
}

/**
 * The files a stopped attempt completed, from the progress reporter's lines (one JSON object per finished file). Only a
 * file that passed whole is kept; anything else runs again. Pure.
 */
export function completedFiles(progressText, mandatory, root = ROOT) {
  const want = new Set(mandatory.map((m) => repoPath(m, root)))
  const kept = {}
  for (const line of (progressText ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue
    let p
    try {
      p = JSON.parse(line)
    } catch {
      continue
    }
    const file = repoPath(String(p.file ?? ''), root)
    if (!want.has(file)) continue
    if (p.state === 'passed' && p.errors === 0 && p.passed > 0 && !p.failed && !p.skipped && !p.pending) {
      kept[file] = { state: 'passed', passed: p.passed, failed: 0, skipped: 0, from: 'progress' }
    }
  }
  return kept
}

/**
 * The next step after an attempt. Pure. A pass or a failing test is final; memory exhaustion and termination recover:
 * the rest once more whole, then halves, down to one file.
 * @param {{ kind: string, remaining: string[], tried: number }} s  tried: attempts already made of exactly these files
 */
export function recoveryStep(s) {
  if (s.kind === 'pass' || s.remaining.length === 0) return { kind: 'done' }
  if (s.kind !== 'memory' && s.kind !== 'terminated') return { kind: 'stop', why: 'a failing result is a result; it is never rerun' }
  if (s.tried < 2) return { kind: 'rerun', groups: [s.remaining] }
  if (s.remaining.length === 1) return { kind: 'stop', why: `${s.remaining[0]} cannot complete alone, so it is not qualified` }
  const half = Math.ceil(s.remaining.length / 2)
  return { kind: 'split', groups: [s.remaining.slice(0, half), s.remaining.slice(half)] }
}

/** Judges a saved record against the tree as it is now. Pure. */
export function judgeEvidence(record, now, mandatory = []) {
  const reasons = []
  if (!record || record.schema !== SCHEMA) reasons.push('NOT AN EVIDENCE RECORD of this runner')
  else {
    if (record.verdict !== 'PASS') reasons.push(`the record's verdict is ${record.verdict}`)
    if (!now) reasons.push('the tree as it is now could not be read')
    else if (!record.tree || record.tree !== now.tree) {
      reasons.push(`STALE: the record qualifies the tree ${String(record.tree).slice(0, 9)} (commit ${String(record.commit).slice(0, 9)}), the tree now is ${now.tree.slice(0, 9)} (commit ${now.commit.slice(0, 9)})`)
    }
    if (!(record.executed > 0)) reasons.push('the record executed no test')
    const files = record.files ?? {}
    for (const m of mandatory) if (files[repoPath(m)]?.state !== 'passed') reasons.push(`the record does not qualify ${repoPath(m)}`)
  }
  return { verdict: reasons.length === 0 ? 'PASS' : 'FAIL', reasons }
}

/** The commit and the working tree's own tree id (tracked changes and untracked files, .gitignore respected). */
export function treeState(root = ROOT) {
  const git = (args, env = {}) => spawnSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...env } })
  const commit = git(['rev-parse', 'HEAD'])
  const indexPath = git(['rev-parse', '--git-path', 'index'])
  if (commit.status !== 0 || indexPath.status !== 0) return null
  const tmp = join(tmpdir(), `verified-run-index-${process.pid}-${Date.now()}`)
  try {
    const real = resolve(root, indexPath.stdout.trim())
    if (existsSync(real)) copyFileSync(real, tmp)
    const add = git(['add', '-A', '--', '.'], { GIT_INDEX_FILE: tmp })
    const tree = add.status === 0 ? git(['write-tree'], { GIT_INDEX_FILE: tmp }) : add
    if (tree.status !== 0) return null
    return { commit: commit.stdout.trim(), tree: tree.stdout.trim() }
  } finally {
    rmSync(tmp, { force: true })
  }
}

function parseArgs(argv) {
  const at = argv.indexOf('--')
  const own = at < 0 ? argv : argv.slice(0, at)
  const FLAGS = ['--no-recover', '--suite']
  const o = { command: at < 0 ? null : argv.slice(at + 1), recover: !own.includes('--no-recover'), suite: own.includes('--suite') }
  for (let i = 0; i < own.length; i++) {
    const k = own[i]
    if (!k.startsWith('--') || FLAGS.includes(k)) continue
    o[k.slice(2)] = own[i + 1]
    i++
  }
  return o
}

function killTree(pid) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
  else {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      /* already gone */
    }
  }
}

/** One attempt: runs the command on these files, keeps the output tail, reads the results. */
function attempt({ files, suite, command, heap, timeoutS, work, n }) {
  const json = join(work, `results-${n}.json`)
  const progress = join(work, `progress-${n}.jsonl`)
  const vitest = join(ROOT, 'node_modules', 'vitest', 'vitest.mjs')
  const argv = command
    ? command.map((a) => a.replace('{json}', json).replace('{progress}', progress).replace('{files}', files.join(',')))
    : [process.execPath, vitest, 'run', ...(suite ? [] : files), '--reporter=default', '--reporter=json', `--outputFile.json=${json}`, '--reporter=./scripts/verify/lib/progress-reporter.mjs']
  const env = { ...process.env, NODE_OPTIONS: `--max-old-space-size=${heap}`, VERIFIED_RUN_PROGRESS: progress, VERIFIED_RUN_ATTEMPT: String(n), VERIFIED_RUN_FILES: files.join(',') }
  return new Promise((done) => {
    const started = Date.now()
    let output = ''
    let timedOut = false
    const child = spawn(argv[0], argv.slice(1), { cwd: ROOT, env, detached: process.platform !== 'win32', windowsHide: true })
    const keep = (b) => {
      process.stdout.write(b)
      output = (output + b.toString()).slice(-65536)
    }
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    const timer = setTimeout(() => {
      timedOut = true
      killTree(child.pid)
    }, timeoutS * 1000)
    child.on('error', (e) => {
      output += `\n[verified-run] the command could not start: ${e.message}`
    })
    child.on('close', (exit, signal) => {
      clearTimeout(timer)
      let report = null
      let reportError = null
      if (!existsSync(json)) reportError = 'the results file was not written'
      else {
        try {
          report = JSON.parse(readFileSync(json, 'utf8'))
        } catch (e) {
          reportError = `the results file is not readable JSON (${e.message})`
        }
      }
      done({ files, heap, exit, signal, timedOut, output, report, reportError, progress: existsSync(progress) ? readFileSync(progress, 'utf8') : '', ms: Date.now() - started, argv })
    })
  })
}

async function waitForMemory(minMB, maxWaitS) {
  const until = Date.now() + maxWaitS * 1000
  while (freemem() / 1048576 < minMB) {
    if (Date.now() > until) return false
    console.log(`[verified-run] waiting for ${minMB} MB free memory (${Math.round(freemem() / 1048576)} MB now)`)
    await new Promise((r) => setTimeout(r, 15000))
  }
  return true
}

async function main() {
  const o = parseArgs(process.argv.slice(2))
  const mandatory = (o.mandatory ?? '').split(',').map((s) => s.trim()).filter(Boolean).map((m) => repoPath(m))
  if (o['check-evidence']) {
    let record = null
    try {
      record = JSON.parse(readFileSync(o['check-evidence'], 'utf8'))
    } catch (e) {
      console.error(`[verified-run] FAIL: the record cannot be read (${e.message})`)
      return 1
    }
    const j = judgeEvidence(record, treeState(), mandatory)
    for (const r of j.reasons) console.error(`[verified-run]   ${r}`)
    console.log(`[verified-run] ${j.verdict}: ${o['check-evidence']}`)
    return j.verdict === 'PASS' ? 0 : 1
  }
  if (!o.label || !o.evidence || (mandatory.length === 0 && !o.suite)) {
    console.error('[verified-run] usage: --label <name> --evidence <dir> --mandatory <file,...> [--suite] [--timeout s] [--heap MB] [--min-free-mb MB] [--no-recover] [-- command]')
    return 2
  }
  const missing = o.command ? [] : mandatory.filter((m) => !existsSync(join(ROOT, m)))
  if (missing.length > 0) {
    console.error(`[verified-run] FAIL: mandatory file(s) not on disk: ${missing.join(', ')}`)
    return 1
  }
  const timeoutS = Number(o.timeout ?? 1800)
  const heap = Number(o.heap ?? 2048)
  const minFree = Number(o['min-free-mb'] ?? 1500)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  mkdirSync(o.evidence, { recursive: true })
  const work = join(o.evidence, `${o.label}-${stamp}`)
  mkdirSync(work, { recursive: true })
  const before = treeState()
  const startedAt = new Date().toISOString()
  const attempts = []
  const files = {}
  let notRun = []
  let suiteExecuted = 0
  let queue = [{ group: mandatory, tried: 0 }]
  let final = null
  while (queue.length > 0) {
    const { group, tried } = queue.shift()
    if (attempts.length > 0 && !(await waitForMemory(minFree, 1200))) {
      final = { verdict: 'FAIL', reasons: [`free memory never reached ${minFree} MB in 20 minutes; ${o.suite ? 'the suite' : group.join(', ')} not qualified`] }
      break
    }
    const a = await attempt({ files: group, suite: o.suite, command: o.command, heap, timeoutS, work, n: attempts.length + 1 })
    const j = judgeRun({ ...a, timeoutS, mandatory: group, suite: o.suite, before, after: treeState() })
    attempts.push({ files: o.suite ? 'the whole suite' : group, heap, exit: a.exit, signal: a.signal, timedOut: a.timedOut, ms: a.ms, command: a.argv.join(' '), verdict: j.verdict, kind: j.kind, reasons: j.reasons, executed: j.executed, skipped: j.skipped, failed: j.failed })
    console.log(`[verified-run] attempt ${attempts.length}: ${j.verdict} (${j.kind}) on ${o.suite ? 'the whole suite' : `${group.length} file(s)`}; executed ${j.executed}, skipped ${j.skipped}, failed ${j.failed}`)
    for (const r of j.reasons) console.log(`[verified-run]   ${r}`)
    // A whole suite's record carries what its last attempt ran, passed or failed: heavy/el-security's first record said
    // "0 executed" after an attempt that executed 13,823 and failed one, because only a pass was copied in.
    if (o.suite) {
      for (const k of Object.keys(files)) delete files[k]
      Object.assign(files, j.files)
      notRun = j.notRun
      suiteExecuted = j.executed
    }
    if (j.verdict === 'PASS') {
      if (!o.suite) for (const m of group) files[m] = { ...j.files[m], attempt: attempts.length }
      continue
    }
    const kept = !o.suite && (j.kind === 'memory' || j.kind === 'terminated') ? completedFiles(a.progress, group) : {}
    for (const [f, v] of Object.entries(kept)) files[f] = { ...v, attempt: attempts.length }
    const remaining = group.filter((m) => !kept[m])
    const recoverable = o.suite ? (tried === 0 ? recoveryStep({ kind: j.kind, remaining: ['the whole suite'], tried: 1 }) : { kind: 'stop', why: 'the whole suite failed twice from memory or termination' }) : null
    const step = !o.recover
      ? { kind: 'stop', why: 'recovery is off for this run' }
      : o.suite
        ? recoverable.kind === 'rerun'
          ? { kind: 'rerun', groups: [group] }
          : recoverable
        : recoveryStep({ kind: j.kind, remaining, tried: tried + 1 })
    if (step.kind === 'rerun' || step.kind === 'split') {
      console.log(`[verified-run] recovering: kept ${Object.keys(kept).length} completed file(s); ${step.kind} of ${remaining.length}`)
      queue = [...step.groups.map((g) => ({ group: g, tried: step.kind === 'rerun' ? tried + 1 : 0 })), ...queue]
      continue
    }
    final = { verdict: 'FAIL', reasons: [...j.reasons, ...(step.why ? [step.why] : [])] }
    break
  }
  const after = treeState()
  const reasons = final ? [...final.reasons] : []
  for (const m of mandatory) if (files[m]?.state !== 'passed' && !final) reasons.push(`MISSING: ${m} has no passing result`)
  if (!before || !after || before.commit !== after.commit || before.tree !== after.tree) reasons.push('THE TREE CHANGED OR COULD NOT BE READ between the first attempt and the last')
  const executed = o.suite ? suiteExecuted : Object.values(files).reduce((s, f) => s + (f.passed ?? 0), 0)
  if (executed === 0 && reasons.length === 0) reasons.push('ZERO TESTS EXECUTED')
  const record = {
    schema: SCHEMA,
    label: o.label,
    commit: before?.commit ?? null,
    tree: before?.tree ?? null,
    node: process.version,
    heap,
    command: o.command ? o.command.join(' ') : 'vitest run <mandatory> (default, json and progress reporters)',
    mode: o.suite ? 'suite' : 'files',
    mandatory,
    attempts,
    files,
    notRun,
    executed,
    skipped: attempts.reduce((s, a) => s + a.skipped, 0),
    failed: attempts.reduce((s, a) => s + a.failed, 0),
    verdict: reasons.length === 0 ? 'PASS' : 'FAIL',
    reasons,
    startedAt,
    endedAt: new Date().toISOString(),
  }
  const out = join(o.evidence, `${o.label}-${stamp}.json`)
  writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`)
  console.log(`[verified-run] ${record.verdict} on ${record.commit?.slice(0, 9)}/${record.tree?.slice(0, 9)}: ${executed} executed in ${Object.keys(files).length} file(s), ${mandatory.length} named mandatory; evidence ${out}`)
  for (const r of reasons) console.log(`[verified-run]   ${r}`)
  if (notRun.length > 0) console.log(`[verified-run] NOT RUN, outside the mandatory files, never counted as passed (${notRun.length}):\n${notRun.map((t) => `    ${t}`).join('\n')}`)
  declareWork('verified-run', {
    did: { 'test executed': executed, 'mandatory file judged': mandatory.length },
    found: { 'reason for failing the run': reasons.length, 'test left out of the run': notRun.length },
    zeroIsFine: o.suite && mandatory.length === 0 ? { 'mandatory file judged': 'a whole suite run with no file named mandatory judges every file by its failures' } : {},
    exitOnZero: false,
  })
  return record.verdict === 'PASS' ? 0 : 1
}

const invokedDirectly = process.argv[1] && /verified-run\.mjs$/.test(posix(process.argv[1]))
if (invokedDirectly) process.exitCode = await main()
