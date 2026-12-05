/**
 * THE ENGINE'S THIRD CONDITION WITHOUT A CITY, PROVED ON TEST (20261206010001; row 90, Lawal's 23:55 of 5 December 2026).
 *
 * Sends the migration, its begin and commit taken out, then scripts/verify/engine-check-relevance-proof.sql, to the TEST
 * project as ONE simple query: PostgreSQL runs it as one transaction, and the proof's closing raise rolls all of it back,
 * so TEST keeps nothing. Then reads TEST again to show its constraint is the one it had before. TEST only, by name: any
 * other project is refused. The token comes from scripts/ops/with-supabase-token.ps1, never printed.
 *
 * Run: powershell -File scripts/ops/with-supabase-token.ps1 node scripts/verify/engine-check-relevance-proof.mjs [--red]
 * --red runs the proof against TEST as it is, without the migration: the red before the correction (V2 refused).
 * Exits 0 only when every check reads PASS and TEST keeps nothing.
 */
import { readFileSync } from 'node:fs'

const TEST = 'vkapkibzokmfaxqogypq'
const MIGRATION = 'supabase/migrations/20261206010001_engine_check_relevance_without_city.sql'
const PROOF = 'scripts/verify/engine-check-relevance-proof.sql'
const CHECKS = 12
const token = process.env.SUPABASE_ACCESS_TOKEN
if (!token) {
  console.error('REFUSED: no SUPABASE_ACCESS_TOKEN')
  process.exit(2)
}

async function query(sql) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${TEST}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  })
  return { status: r.status, text: await r.text() }
}

const red = process.argv.includes('--red')
const migration = readFileSync(MIGRATION, 'utf8')
const lines = migration.split(/\r?\n/)
const control = lines.filter((l) => /^\s*(begin|commit)\s*;\s*$/i.test(l))
if (control.length !== 2) throw new Error(`expected the migration's one begin and one commit, found ${control.length}`)
const body = red ? '' : lines.filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n')
const run = await query(`${body}\n${readFileSync(PROOF, 'utf8')}`)
const result = /PROOF RESULT \(rolled back\):(.*?)(?:\\n|"|$)/.exec(run.text)
if (!result) {
  console.error(`FAIL: no proof result (HTTP ${run.status}): ${run.text.slice(0, 600)}`)
  process.exit(1)
}
const checks = result[1].split(' | ').map((s) => s.trim()).filter(Boolean)
for (const c of checks) console.log(c)
const failed = checks.filter((c) => !c.startsWith('PASS'))

const after = await query(
  `select (pg_get_constraintdef(c.oid) like '%events_seen_on%')::text as widened from pg_constraint c where c.conrelid = 'public.organiser_page_checks'::regclass and c.conname = 'organiser_page_checks_verdict_check'`,
)
const widened = /"widened":"(true|false)"/.exec(after.text)
console.log(widened ? `TEST after the run: its constraint ${widened[1] === 'false' ? 'is the one it had (the proof rolled back)' : 'CARRIES the new form'}` : `TEST could not be read after the run (HTTP ${after.status})`)
console.log(`${checks.length - failed.length} of ${checks.length} PASS`)
process.exit(failed.length === 0 && checks.length === CHECKS && widened && widened[1] === 'false' ? 0 : 1)
