// EL COMPLETION, the inbox car's bundle mark (verification commit only, never committed to a branch): after the build,
// print /admin/accounts' first-load chunk set and every route that loads exactly the same set, with that route's mark
// from perf-budget.json, so the new route can take a twin's measured mark (the method of c7841aa6b).
// Run from the repository root after `npm run build`: node scripts/verify/route-twins.mjs /admin/accounts
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
// The step declares its work (scripts/guards/steps-declare-work.mjs blocked run 47474637010 without it).
import { declareWork } from '../lib/work-report.mjs'

const route = process.argv[2] ?? '/admin/accounts'
const out = execFileSync(process.execPath, ['scripts/perf/first-load-budget.mjs', '--json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const result = JSON.parse(out.slice(out.indexOf('{')))
const key = (r) => (r.chunks ?? []).map((c) => (typeof c === 'string' ? c : c.name ?? c.file ?? JSON.stringify(c))).sort().join('|')
const me = result.routes.find((r) => r.route === route)
if (!me) {
  console.log(`[route-twins] ${route} is not in this build`)
  process.exit(1)
}
const marks = JSON.parse(readFileSync('perf-budget.json', 'utf8')).marks
console.log(`[route-twins] ${route}: gzip ${me.gzip} on this build, ${(me.chunks ?? []).length} chunks`)
console.log(`[route-twins] chunks: ${key(me).split('|').join(', ')}`)
const twins = result.routes.filter((r) => r.route !== route && key(r) === key(me))
for (const t of twins) console.log(`[route-twins] TWIN ${t.route}: gzip ${t.gzip} on this build, mark ${marks[t.route] ?? 'none'}`)
if (twins.length === 0) {
  // No exact twin: the nearest routes by chunk overlap, so a reader sees what differs.
  const mine = new Set(key(me).split('|'))
  const near = result.routes
    .filter((r) => r.route !== route && r.route.startsWith('/admin'))
    .map((r) => {
      const theirs = key(r).split('|')
      const extra = theirs.filter((c) => !mine.has(c))
      const missing = [...mine].filter((c) => !theirs.includes(c))
      return { r, extra, missing, d: extra.length + missing.length }
    })
    .sort((a, b) => a.d - b.d)
    .slice(0, 5)
  for (const n of near) console.log(`[route-twins] NEAR ${n.r.route} (mark ${marks[n.r.route] ?? 'none'}, gzip here ${n.r.gzip}): theirs only ${n.extra.join(', ') || 'none'}; ours only ${n.missing.join(', ') || 'none'}`)
  console.log('[route-twins] NO TWIN: the mark must be measured on the marks\' own toolchain')
}
declareWork('route-twins', {
  did: { 'route compared': result.routes.length - 1 },
  found: { twin: twins.length },
})
