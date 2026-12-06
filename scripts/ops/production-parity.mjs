/**
 * PRODUCTION PARITY (close-out C16.2, 7 September 2026).
 *
 * THE FAILURE THIS EXISTS TO END. On 6 September 2026 two merges to main passed
 * every pull-request check and then failed to deploy: the production build was
 * blocked by the guards that probe the DATABASE THE BUILD WILL RUN AGAINST
 * (schema-ahead-of-code, event-lifecycle-installed), because production did not
 * carry the two C13 migrations, and CI on main then went red through the
 * preview-state guard, which saw main's newest deployment in ERROR. The pull
 * request passed because a preview build points at TEST, where the migrations
 * are applied, and nothing on a pull request asked the one question that
 * decides a production build: DOES PRODUCTION CARRY WHAT THIS TREE NEEDS?
 *
 * This script asks it, before a push and before a merge, against production:
 *
 *   1. SCHEMA PARITY. Every migration in supabase/migrations must be applied on
 *      the production project. A migration the tree carries and production has
 *      not applied is a production build that will be refused, so it is a FAIL
 *      here, naming the files; before the push, a migration this branch adds over
 *      origin/main is NOT JUDGED HERE, since CI's parity judges it after the
 *      pipeline applies it (judgePendingMigrations). The applied list comes
 *      from the Supabase Management API with SUPABASE_ACCESS_TOKEN (the same
 *      call scripts/ci/types-drift-guard.mjs makes; locally the pre-push gate
 *      hands the CLI's stored token to this process, never printing it).
 *
 *   2. ENVIRONMENT PARITY. The production scope of the Vercel store must satisfy
 *      src/lib/env/manifest.mjs for the production scope: required variables
 *      present, forbidden variables absent, readable values well shaped. Read
 *      through GET /v10/projects/{idOrName}/env with decrypt=true
 *      (https://vercel.com/docs/rest-api/projects/retrieve-the-environment-variables-of-a-project-by-id-or-name,
 *      last updated 2026-09-06, fetched 2026-09-07): each record carries key,
 *      value, type (encrypted, plain, secret, sensitive, system), target and
 *      gitBranch. A record held as sensitive is not decrypted, so for those the
 *      store LISTING proves presence and the production build itself judges the
 *      shape (LOCK 2, scripts/check-public-env.mjs); that is stated in the
 *      output rather than passed silently. VERCEL_TOKEN is required in CI; on a
 *      developer machine without one the environment half SKIPS LOUDLY and the
 *      required CI job carries it, which is recorded, not hidden.
 *
 *   3. GRANTS PARITY (25 October 2026, window 4, ruled by the project manager at
 *      05:30). On 25 October production was found holding table level select on
 *      organisations, venues, seats and event_artists, and EXECUTE on definer
 *      functions meant for the service role, AFTER migrations recorded as applied
 *      had taken them away: something outside the migrations had granted them
 *      back, and nothing could see it. Every SECURITY migration
 *      (supabase/migrations/*_security_*.sql) ends with a block that checks its own
 *      grants (do $<name>_check$ ... $<name>_check$;). For each one production has
 *      applied, that block, and only that block, is run again against production
 *      with read_only true (it reads privileges and raises; it writes nothing). A
 *      grant that has come back raises its post-condition, and parity FAILS naming
 *      the file and what drifted.
 *
 * NEVER PRINTS A VALUE. A name, a state, a length and an 8-character fingerprint
 * at most, the same discipline as every other env lock in this repository.
 *
 * Exit 0 when production carries every migration and the environment half found
 * nothing (or was skipped on a machine with no token); exit 1 otherwise.
 *
 * Runs as the `production-parity` step of scripts/ops/pre-push-gate.mjs and as
 * the `production parity` job in .github/workflows/ci.yml, which branch
 * protection on main requires (scripts/guards/branch-protection-required.mjs
 * holds that).
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENV_MANIFEST, policyFor, shapeFor } from '../../src/lib/env/manifest.mjs'
import { checkShape, fingerprint } from '../../src/lib/env/manifest-checks.mjs'
import { gitEnv } from '../lib/git-env.mjs'
import { resolveVercelToken } from '../lib/vercel-login.mjs'
import { declareWork } from '../lib/work-report.mjs'

export { judgeStoredLogin, resolveVercelToken, vercelCliAuthCandidates } from '../lib/vercel-login.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const ROOT = join(HERE, '..', '..')
const TAG = '[production-parity]'

/** What this run did and found, for the claim contract (scripts/lib/work-report.mjs). */
const tally = { migrations: 0, pending: 0, notJudgedHere: 0, records: 0, faults: 0, envSkipped: null, grantChecks: 0, grantFaults: 0 }
/** What production has applied, read once by the schema half and reused by the grants half. */
let appliedOnProduction = null

export const PRODUCTION_PROJECT_REF = 'gndnldyfudbytbboxesk'
export const MIGRATIONS_DIR = join(ROOT, 'supabase', 'migrations')

/** The migrations the repository carries that the target has not applied. */
export function computePendingMigrations(repoFiles, appliedVersions) {
  return repoFiles
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((file) => ({ file, version: (file.match(/^(\d+)/) || [])[1] || null }))
    .filter((m) => m.version && !appliedVersions.has(m.version))
}

/**
 * WHO JUDGES A PENDING MIGRATION (EL COMPLETION, 5 December 2026; lessons register row 42). Since the founder's ruling of
 * 19 November 2026 the pipeline applies every migration: CI's `migrate production` job runs when a pull request is
 * ready, TEST first, and the `production parity` job waits for it (needs: migrate). So before the push a migration this
 * branch adds over origin/main is, rightly, not yet on production, and the local gate refused every car that carried
 * one (the security release of 5 December, 11:20). It is NOT JUDGED HERE: CI judges it after the pipeline has run, and
 * main requires that check. Everything else stays a FAIL: every pending migration in CI, a pending migration origin/main
 * already carries (main is ahead of production), and every pending migration when origin/main's list or CI's order
 * cannot be read (fail closed). Pure.
 *
 * @param {{ file: string, version: string }[]} pending  computePendingMigrations' result
 * @param {{ inCi: boolean, onMain: Set<string> | null, ciJudgesAfterMigrate: boolean }} where
 *   onMain: the migration file names origin/main carries, null when they could not be read
 */
export function judgePendingMigrations(pending, where) {
  if (where.inCi) return { failing: [...pending], notJudgedHere: [], why: 'in CI, after the pipeline\'s migrate production job' }
  if (!where.ciJudgesAfterMigrate) {
    return { failing: [...pending], notJudgedHere: [], why: "CI's production parity no longer waits for the pipeline's migrations (ci.yml), so this step judges every one" }
  }
  if (where.onMain === null || where.onMain.size === 0) {
    return { failing: [...pending], notJudgedHere: [], why: "origin/main's migrations could not be read, so none is taken as this branch's own" }
  }
  const onMain = where.onMain
  return {
    failing: pending.filter((p) => onMain.has(p.file)),
    notJudgedHere: pending.filter((p) => !onMain.has(p.file)),
    why: 'origin/main already carries them, so main is ahead of production',
  }
}

/** Whether ci.yml's production parity job still waits for the pipeline's migrations. Read on every run. Pure. */
export function ciParityWaitsForMigrate(ciYaml) {
  const at = ciYaml.search(/^ {2}production-parity:\s*$/m)
  if (at < 0) return false
  const block = ciYaml.slice(at).split(/\n(?= {2}[a-z][\w-]*:\s*$)/m)[0]
  return /^ {4}needs:\s*(migrate|\[[^\]]*\bmigrate\b[^\]]*\])\s*$/m.test(block)
}

/** The migration file names origin/main carries, and its short SHA; null names when git cannot read them. */
function migrationsOnMain() {
  const ls = spawnSync('git', ['ls-tree', '--name-only', 'origin/main', '--', 'supabase/migrations/'], { cwd: ROOT, encoding: 'utf8', env: gitEnv() })
  const head = spawnSync('git', ['rev-parse', '--short', 'origin/main'], { cwd: ROOT, encoding: 'utf8', env: gitEnv() })
  if (ls.error || ls.status !== 0 || head.status !== 0) return { names: null, sha: null }
  return { names: new Set(ls.stdout.split(/\r?\n/).filter(Boolean).map((p) => p.split('/').pop())), sha: head.stdout.trim() }
}

/**
 * The grant checks to run against a database: from every SECURITY migration
 * (`*_security_*.sql`) the database has applied, each block named `*_check`, and
 * no other block, because the others write. Pure: the caller reads the files.
 *
 * @param {string[]} files       the migration file names
 * @param {(file: string) => string} read  the text of one file
 * @param {Set<string>} applied  the versions the database has applied
 */
export function securityPostConditions(files, read, applied) {
  const out = []
  for (const file of [...files].sort()) {
    const version = (file.match(/^(\d+)_/) || [])[1]
    if (!version || !/_security_/.test(file) || !file.endsWith('.sql') || !applied.has(version)) continue
    for (const m of read(file).matchAll(/do\s+\$(\w+_check)\$[\s\S]*?\$\1\$\s*;/gi)) {
      out.push({ file, version, name: m[1], sql: m[0] })
    }
  }
  return out
}

/**
 * The production scope of a Vercel env listing, one record per variable name.
 * `readable` is true only when the API returned a decrypted value; a record the
 * store holds as sensitive is present but unreadable, and is judged for
 * presence only.
 */
export function productionEnvFromListing(envs) {
  const byName = new Map()
  for (const e of envs ?? []) {
    const targets = Array.isArray(e.target) ? e.target : e.target ? [e.target] : []
    if (!targets.includes('production')) continue
    if (e.gitBranch) continue
    const readable = e.type !== 'sensitive' && typeof e.value === 'string' && (e.decrypted === undefined || e.decrypted === true || e.decrypted === 'true')
    byName.set(e.key, { readable, value: readable ? e.value : null, type: e.type })
  }
  return byName
}

/**
 * Judge the production scope against the manifest. Returns findings; each is
 * {name, state, reason, length, fp} and never a value.
 */
export function judgeEnvParity(listing, manifest = ENV_MANIFEST) {
  const findings = []
  const notes = []
  for (const entry of manifest) {
    const policy = policyFor(entry, 'production')
    const rec = listing.get(entry.name)
    const present = Boolean(rec)
    if (policy === 'forbidden') {
      if (present) findings.push({ name: entry.name, state: 'forbidden-present', reason: `is FORBIDDEN on production but the store holds it. ${entry.describe}.`, length: rec.value ? rec.value.length : null, fp: rec.value ? fingerprint(rec.value) : null })
      continue
    }
    if (policy === 'required' && !present) {
      findings.push({ name: entry.name, state: 'missing', reason: `is REQUIRED on production and the store does not hold it. ${entry.describe}.`, length: 0, fp: null })
      continue
    }
    if (!present) continue
    if (!rec.readable) {
      notes.push({ name: entry.name, state: 'present-unreadable', reason: `present as ${rec.type}, not decrypted for this token; its shape is judged by the production build (LOCK 2)` })
      continue
    }
    const value = rec.value.trim()
    if (value.length === 0) {
      findings.push({ name: entry.name, state: 'empty', reason: `is present on production but EMPTY (the silent-failure class). ${entry.describe}.`, length: 0, fp: null })
      continue
    }
    const problem = checkShape(value, shapeFor(entry, 'production'))
    if (problem) findings.push({ name: entry.name, state: 'malformed', reason: `fails its declared shape on production: ${problem}`, length: value.length, fp: fingerprint(value) })
  }
  return { findings, notes }
}

function say(line) {
  console.log(`${TAG} ${line}`)
}
function fail(line) {
  console.error(`${TAG} ${line}`)
}

/**
 * The migrations a project has applied, listed through the Supabase Management
 * API (the same call scripts/ci/types-drift-guard.mjs makes). Read only. Shared
 * with scripts/ops/apply-production-migrations.mjs so the founder's step and
 * the gate agree on what "pending" means. Never throws: a rejected token and an
 * unreachable API come back as `{ ok: false, reason }` so the caller can say
 * which, and neither is ever mistaken for "nothing pending".
 */
export async function fetchAppliedMigrations(token, project) {
  try {
    const res = await fetch(`https://api.supabase.com/v1/projects/${project}/database/migrations`, { headers: { Authorization: `Bearer ${token}` } })
    if (!res.ok) {
      const rejected = res.status === 401 || res.status === 403
      return {
        ok: false,
        status: res.status,
        reason: `HTTP ${res.status}${rejected ? ': the token is PRESENT but REJECTED, expired, revoked, or without access to this project' : ''}`,
      }
    }
    const body = await res.json()
    return { ok: true, status: res.status, applied: new Set((Array.isArray(body) ? body : []).map((m) => String(m.version))) }
  } catch (err) {
    return { ok: false, status: 0, reason: `could not reach the Supabase Management API: ${err.message}` }
  }
}

async function schemaParity() {
  const token = process.env.SUPABASE_ACCESS_TOKEN
  const project = process.env.SUPABASE_PROJECT_ID || PRODUCTION_PROJECT_REF
  if (!token) {
    fail('FAIL schema: SUPABASE_ACCESS_TOKEN is not set, so what production has applied cannot be listed.')
    fail('  Locally the pre-push gate hands the Supabase CLI token to this step (scripts/ops/with-supabase-token.ps1);')
    fail('  in CI the repository secret SUPABASE_ACCESS_TOKEN must be set. This step does not guess.')
    return false
  }
  const listed = await fetchAppliedMigrations(token, project)
  if (!listed.ok) {
    fail(`FAIL schema: could not list applied migrations on ${project} (${listed.reason}).`)
    return false
  }
  const { applied } = listed
  appliedOnProduction = applied
  const files = existsSync(MIGRATIONS_DIR) ? readdirSync(MIGRATIONS_DIR) : []
  const pending = computePendingMigrations(files, applied)
  tally.migrations = files.filter((f) => f.endsWith('.sql')).length
  tally.pending = pending.length
  say(`schema: ${tally.migrations} migration(s) in the tree, ${applied.size} applied on ${project}, ${pending.length} pending`)
  if (pending.length === 0) {
    say('schema: PASS - production carries every migration this tree needs')
    return true
  }
  const inCi = process.env.GITHUB_ACTIONS === 'true'
  const main = inCi ? { names: null, sha: null } : migrationsOnMain()
  const ciYml = join(ROOT, '.github', 'workflows', 'ci.yml')
  const ciJudgesAfterMigrate = existsSync(ciYml) && ciParityWaitsForMigrate(readFileSync(ciYml, 'utf8'))
  const { failing, notJudgedHere, why } = judgePendingMigrations(pending, { inCi, onMain: main.names, ciJudgesAfterMigrate })
  tally.notJudgedHere = notJudgedHere.length
  if (notJudgedHere.length > 0) {
    say(`schema: NOT JUDGED HERE - ${notJudgedHere.length} migration(s) this branch adds over origin/main (${main.sha}), not yet on production, as expected before the pull request is ready:`)
    for (const p of notJudgedHere) say(`    ${p.file}`)
    say("  The pipeline's migrate production job applies them when the pull request is ready (TEST first, then production), and CI's")
    say("  production parity, which waits for it and which main requires, judges them before any merge (.github/workflows/ci.yml).")
  }
  if (failing.length === 0) return true
  fail(`FAIL schema: production ${project} is BEHIND this tree by ${failing.length} migration(s) (${why}). A production build of this tree would be refused by the schema guards, exactly as main was on 6 September 2026:`)
  for (const p of failing) fail(`    ${p.file}`)
  fail(inCi ? "  The pipeline's migrate production job ran before this step and did not leave them applied: its log in this run says why." : "  The pipeline applies a migration (CI's migrate production job; CLAUDE.md, Verification and gates, Migrations); read its last run.")
  fail("  A migration is never put on Lawal's list (scripts/guards/lib/founder-steps.mjs, rule 6). Until production carries them this tree does not reach main.")
  return false
}

async function grantsParity() {
  const token = process.env.SUPABASE_ACCESS_TOKEN
  const project = process.env.SUPABASE_PROJECT_ID || PRODUCTION_PROJECT_REF
  if (!token || !appliedOnProduction) {
    fail('FAIL grants: what production has applied could not be listed (see the schema half), so its grants cannot be checked.')
    return false
  }
  const files = existsSync(MIGRATIONS_DIR) ? readdirSync(MIGRATIONS_DIR) : []
  const checks = securityPostConditions(files, (f) => readFileSync(join(MIGRATIONS_DIR, f), 'utf8'), appliedOnProduction)
  tally.grantChecks = checks.length
  let ok = true
  for (const c of checks) {
    let res
    let text
    try {
      res = await fetch(`https://api.supabase.com/v1/projects/${project}/database/query`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: c.sql, read_only: true }),
      })
      text = await res.text()
    } catch (err) {
      fail(`FAIL grants: could not reach the Supabase Management API for ${c.file} (${err.message}).`)
      ok = false
      continue
    }
    if (res.ok) continue
    ok = false
    tally.grantFaults += 1
    let message = text
    try {
      message = JSON.parse(text).message ?? text
    } catch {
      // not JSON: shown as it came
    }
    const drifted = /post-condition failed/i.test(message)
    fail(`FAIL grants: ${c.file} (${c.name}) ${drifted ? 'no longer holds on production' : `could not be checked (HTTP ${res.status})`}:`)
    fail(`    ${message.split('\n')[0].slice(0, 600)}`)
  }
  say(`grants: ${checks.length} SECURITY post-condition(s) re-run against ${project}, read only, ${tally.grantFaults} drifted`)
  if (ok) say('grants: PASS - every SECURITY migration production has applied still holds there')
  else fail('  A grant production should not hold has come back, or could not be read. Restore it with the migration that set it, never by editing that file.')
  return ok
}

function vercelIds() {
  let projectId = process.env.VERCEL_PROJECT_ID
  let teamId = process.env.VERCEL_ORG_ID
  const file = join(ROOT, '.vercel', 'project.json')
  if ((!projectId || !teamId) && existsSync(file)) {
    try {
      const cfg = JSON.parse(readFileSync(file, 'utf8'))
      projectId = projectId || cfg.projectId
      teamId = teamId || cfg.orgId
    } catch (error) {
      console.warn(`${TAG} .vercel/project.json could not be read (${error.message}); falling back to VERCEL_PROJECT_ID and VERCEL_ORG_ID`)
    }
  }
  return { projectId, teamId }
}

/*
 * The Vercel token, in this order and never printed: VERCEL_TOKEN from the
 * environment, otherwise the login the Vercel CLI keeps on this machine,
 * refreshed through the CLI when it has expired. Lives in
 * scripts/lib/vercel-login.mjs since 7 September 2026 so the deployment-state
 * guard reads the same login; re-exported here so nothing that imported it
 * from this file moves.
 */

async function envParity() {
  const inCi = process.env.GITHUB_ACTIONS === 'true'
  const resolved = resolveVercelToken()
  const token = resolved.token
  if (!token) {
    if (inCi) {
      fail('FAIL environment: VERCEL_TOKEN is not set in CI, so the production store cannot be read. Add the repository secret.')
      return false
    }
    tally.envSkipped = `${resolved.reason}; the required CI job judges the store with the repository secret`
    console.warn(`${TAG} SKIP environment: ${resolved.reason}, so the production store was NOT judged here.`)
    console.warn(`${TAG}   The required CI job "production parity" judges it with the repository secret before any merge.`)
    console.warn(`${TAG}   To make the local half real: \`vercel login\` once on this machine (the login is read, never printed),`)
    console.warn(`${TAG}   or put a token with read access to the project in .env.local as VERCEL_TOKEN.`)
    return true
  }
  say(`environment: reading the production store with ${resolved.source}`)
  const { projectId, teamId } = vercelIds()
  if (!projectId || !teamId) {
    fail('FAIL environment: VERCEL_PROJECT_ID and VERCEL_ORG_ID are not available (env or .vercel/project.json).')
    return false
  }
  let body
  try {
    const res = await fetch(`https://api.vercel.com/v10/projects/${projectId}/env?teamId=${teamId}&decrypt=true`, { headers: { Authorization: `Bearer ${token}` } })
    if (!res.ok) {
      fail(`FAIL environment: GET /v10/projects/{id}/env answered HTTP ${res.status}.`)
      if (res.status === 401 || res.status === 403) fail('  The token is PRESENT but REJECTED, or lacks access to the project.')
      return false
    }
    body = await res.json()
  } catch (err) {
    fail(`FAIL environment: could not reach the Vercel API: ${err.message}`)
    return false
  }
  const envs = Array.isArray(body) ? body : body.envs ?? []
  const listing = productionEnvFromListing(envs)
  const { findings, notes } = judgeEnvParity(listing)
  tally.records = listing.size
  tally.faults = findings.length
  say(`environment: ${listing.size} production record(s) listed, ${ENV_MANIFEST.length} manifest entries judged, ${notes.length} present as sensitive (shape judged by the production build)`)
  if (typeof body.hiddenProductionEnvCount === 'number' && body.hiddenProductionEnvCount > 0) {
    say(`environment: note - the API reports ${body.hiddenProductionEnvCount} hidden production record(s) this token cannot list`)
  }
  for (const n of notes) say(`  present   ${n.name}: ${n.reason}`)
  if (findings.length === 0) {
    say('environment: PASS - the production store satisfies the manifest for every readable record')
    return true
  }
  fail(`FAIL environment: ${findings.length} production record(s) would refuse a production build:`)
  for (const f of findings) fail(`    ${f.name} [${f.state}] ${f.reason}${f.length !== null ? ` (length ${f.length}${f.fp ? `, fp ${f.fp}` : ''})` : ''}`)
  return false
}

const invokedDirectly = process.argv[1] && /production-parity\.mjs$/.test(process.argv[1].replace(/\\/g, '/'))
if (invokedDirectly) {
  const schemaOk = await schemaParity()
  const grantsOk = await grantsParity()
  const envOk = await envParity()
  declareWork('production-parity', {
    did: {
      'migration compared against production': tally.migrations,
      'production store record judged': tally.records,
      'SECURITY post-condition re-run on production': tally.grantChecks,
    },
    found: { 'migration pending on production': tally.pending, 'production store fault': tally.faults, 'SECURITY grant drifted': tally.grantFaults },
    zeroIsFine: {
      ...(tally.envSkipped ? { 'production store record judged': tally.envSkipped } : {}),
      'SECURITY post-condition re-run on production': 'a tree that carries no SECURITY migration production has applied has none to re-run',
    },
    exitOnZero: false,
  })
  // exitCode rather than process.exit: on Windows, exiting while a fetch
  // socket is still closing trips a libuv assertion and the code reads 127.
  if (schemaOk && grantsOk && envOk) {
    say('PASS - a production build of this tree would not be refused for a migration or an environment record, and production holds every SECURITY grant this tree set')
    if (tally.notJudgedHere > 0) say(`  except the ${tally.notJudgedHere} migration(s) this branch adds, NOT JUDGED HERE: CI's production parity judges them after the pipeline applies them`)
    process.exitCode = 0
  } else {
    fail('FAIL - this tree is not at parity with production; a merge would go red on main and fail to deploy')
    process.exitCode = 1
  }
}
