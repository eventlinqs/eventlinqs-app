/**
 * THE GATE'S SERVED-BUILD DRIVES, ON GITHUB (Lawal's order of 5 December 2026, 11:53: heavy jobs run on GitHub; the
 * laptop cannot build the tree at the master order's 2048 MB heap). Runs, in order, the pre-push gate's own steps
 * build, indexing, route-sweep and checkout-viewport (scripts/ops/pre-push-gate.mjs --only <step>), stopping at the
 * first that fails, with the TEST project's service key in the children's environment only.
 *
 * It refuses unless the build's Supabase URL is the TEST project (vkapkibzokmfaxqogypq) and the key the Management API
 * returns (GET /v1/projects/{ref}/api-keys?reveal=true, https://supabase.com/docs/reference/api/v1-get-project-api-keys,
 * as scripts/ops/list-walk-in-draft.mjs reads it) is a whole service_role key whose own payload names that project.
 * Every value it brings in is masked before anything prints ("::add-mask::{value}": "Make sure you register the secret
 * with 'add-mask' before outputting it in the build logs",
 * https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands, read 5 December 2026). The
 * management token is taken out of the children's environment, as on the laptop, where no step holds it.
 *
 * ORDER_ACCESS_SECRET signs a guest's order link and fails closed when absent (src/lib/env/manifest.mjs); this run's
 * own server is given a fresh random one, so it copies no real secret; HEALTH_CHECK_TOKEN likewise. STRIPE_SECRET_KEY is not held here, so the
 * checkout drive's payment step is recorded NOT EXERCISED by the drive itself (scripts/verify/ux6-checkout-viewport-proof.mjs).
 *
 * Usage, in .github/workflows/heavy-drives.yml: node scripts/verify/ci-drives.mjs
 */
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { envFor } from '../ops/pre-push-gate.mjs'
import { declareWork } from '../lib/work-report.mjs'

const TAG = '[ci-drives]'
const TEST_REF = 'vkapkibzokmfaxqogypq'
/**
 * The gate's build step runs npm from beside the node binary (pre-push-gate.mjs line 108, NPM_CLI), which is where the
 * Windows installer puts it and not where a Linux runner does: run 47466526575 stopped with "Error: Cannot find module
 * '/opt/hostedtoolcache/node/24.22.3/x64/bin/node_modules/npm/bin/npm-cli.js'". So this runner runs that step's own
 * command, npm run build, and the three drives through the gate itself. The build takes CI's environment (envFor('ci'),
 * as .github/workflows/ci.yml builds), not the laptop's: envFor('local') adds the gate's parity Sentry DSN, an http URL a
 * runner's prebuild refuses (run 47468094158: "NEXT_PUBLIC_SENTRY_DSN [local]: fails its declared shape on the local
 * scope: does not match an https URL"); on the laptop that check only warns. The drives still take their own.
 */
const STEPS = [
  { id: 'build', command: 'npm', args: ['run', 'build'] },
  { id: 'indexing', command: process.execPath, args: ['scripts/ops/pre-push-gate.mjs', '--only', 'indexing'] },
  { id: 'route-sweep', command: process.execPath, args: ['scripts/ops/pre-push-gate.mjs', '--only', 'route-sweep'] },
  { id: 'checkout-viewport', command: process.execPath, args: ['scripts/ops/pre-push-gate.mjs', '--only', 'checkout-viewport'] },
]

function refuse(why) {
  console.error(`${TAG} REFUSED: ${why}`)
  process.exit(3)
}

let host = ''
try {
  host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').hostname
} catch {
  refuse('NEXT_PUBLIC_SUPABASE_URL is not a URL')
}
if (host !== `${TEST_REF}.supabase.co`) refuse('NEXT_PUBLIC_SUPABASE_URL is not the TEST project')
const token = process.env.SUPABASE_ACCESS_TOKEN ?? ''
if (!token) refuse('SUPABASE_ACCESS_TOKEN is not set')

const res = await fetch(`https://api.supabase.com/v1/projects/${TEST_REF}/api-keys?reveal=true`, { headers: { Authorization: `Bearer ${token}` } })
if (!res.ok) refuse(`the Management API answered ${res.status} for the TEST project's keys`)
const keys = await res.json()
const key = Array.isArray(keys) ? keys.find((k) => k?.name === 'service_role' && k?.type === 'legacy')?.api_key : null
if (typeof key !== 'string' || key.split('.').length !== 3) refuse("no whole service_role key came back for the TEST project")
console.log(`::add-mask::${key}`)
let claims = {}
try {
  claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'))
} catch {
  refuse('the service_role key does not carry a readable payload')
}
if (claims.ref !== TEST_REF || claims.role !== 'service_role') refuse('the key returned is not the TEST project service_role key')
const orderSecret = randomBytes(32).toString('hex')
console.log(`::add-mask::${orderSecret}`)
// HEALTH_CHECK_TOKEN gates /api/health/sentry-error: production holds one (it answers 401 without it, read 5 December
// 2026) and so does the laptop's .env.local, but this runner had none, so the route answered its own 503 "not
// configured on server" and route-sweep counted it a server error (drives run 47477125576). A fresh random one, as for
// ORDER_ACCESS_SECRET: the server under test is configured as production is, and no real token is copied.
const healthToken = randomBytes(32).toString('hex')
console.log(`::add-mask::${healthToken}`)

process.env.SUPABASE_SERVICE_ROLE_KEY = key
process.env.ORDER_ACCESS_SECRET = orderSecret
process.env.HEALTH_CHECK_TOKEN = healthToken
delete process.env.SUPABASE_ACCESS_TOKEN
const env = envFor('ci')
if (env.SUPABASE_ACCESS_TOKEN !== undefined) refuse('the management token reached the steps environment')
if (env.NEXT_PUBLIC_SENTRY_DSN !== undefined && !/^https:\/\//.test(env.NEXT_PUBLIC_SENTRY_DSN)) refuse('the build would carry a Sentry DSN a runner refuses')
console.log(`${TAG} the TEST project's service key read and masked; the steps: ${STEPS.map((s) => s.id).join(', ')}`)

const results = []
for (const step of STEPS) {
  console.log(`::group::gate step ${step.id}`)
  const t0 = Date.now()
  const r = spawnSync(step.command, step.args, { stdio: 'inherit', env })
  console.log('::endgroup::')
  const code = r.error ? `could not start (${r.error.message})` : r.signal ? `signal ${r.signal}` : `exit ${r.status}`
  const line = `${TAG} STEP ${step.id} ${code} in ${Math.round((Date.now() - t0) / 1000)}s`
  console.log(line)
  results.push(line)
  if (r.error || r.status !== 0) {
    process.exitCode = 1
    break
  }
}
console.log(`${TAG} ${process.exitCode === 1 ? 'STOPPED' : 'DRIVES GREEN'} on ${process.env.GITHUB_SHA ?? 'this tree'}: ${results.length} of ${STEPS.length} step(s) run`)
for (const l of results) console.log(l)
// The steps-declare-work guard's rule: what ran is counted, and a run that ran no step is not a pass.
const passed = results.filter((l) => / exit 0 in /.test(l)).length
declareWork('ci-drives', { did: { 'gate step run': results.length }, found: { 'step failed': results.length - passed } })
