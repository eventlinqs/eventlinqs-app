/**
 * Wraps every scheduled route's GET in withCronRun (src/lib/ops/cron-run.ts), once, so each run records itself in
 * cron_runs (founder directive of 5 December 2026, sections 10, 18, 19). The list is vercel.json's crons, never a typed
 * list. Refuses a file whose handler is not the one form it knows; idempotent (a wrapped file is left as it is).
 *
 *   node scripts/ops/wrap-cron-routes.mjs            dry run: what it would change
 *   node scripts/ops/wrap-cron-routes.mjs --write    change the files
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..')
const write = process.argv.includes('--write')
const crons = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')).crons
const HANDLER = /^export async function GET\((request|req): NextRequest\)/m
const IMPORT = "import { withCronRun } from '@/lib/ops/cron-run'"

let changed = 0
let already = 0
const refused = []
for (const { path: route } of crons) {
  const file = path.join(ROOT, 'src/app', route, 'route.ts')
  const job = route.split('/').filter(Boolean).pop()
  const src = readFileSync(file, 'utf8')
  const eol = src.includes('\r\n') ? '\r\n' : '\n'
  if (src.includes('withCronRun(')) { already++; continue }
  const matches = src.match(new RegExp(HANDLER.source, 'gm')) ?? []
  if (matches.length !== 1 || /\bhandleGET\b/.test(src)) { refused.push(`${route}: ${matches.length} handler(s) of the known form`); continue }
  let out = src.replace(HANDLER, (_m, arg) => `async function handleGET(${arg}: NextRequest)`)
  // The import goes after the last top-level import line.
  const lines = out.split(eol)
  let lastImport = -1
  lines.forEach((l, i) => { if (/^import .* from ['"][^'"]+['"]\s*$/.test(l)) lastImport = i })
  if (lastImport < 0) { refused.push(`${route}: no import line to follow`); continue }
  lines.splice(lastImport + 1, 0, IMPORT)
  out = lines.join(eol)
  out = out.replace(/\s*$/, () => `${eol}${eol}/** Every run records itself in cron_runs (src/lib/ops/cron-run.ts). */${eol}export const GET = withCronRun('${job}', handleGET)${eol}`)
  changed++
  console.log(`${write ? 'wrapped' : 'would wrap'} ${route} as '${job}'`)
  if (write) writeFileSync(file, out)
}
console.log(`${changed} ${write ? 'wrapped' : 'to wrap'}, ${already} already wrapped, ${refused.length} refused`)
for (const r of refused) console.log(`REFUSED ${r}`)
process.exit(refused.length ? 1 : 0)
