/**
 * EVERY ADMIN PRESS SHOWS IT WAS PRESSED (Lawal, 15 November 2026, 20:52: "I should click a button and obviously know
 * what's happened"; his command of 5 December 2026, 10:14, section 27: "Display meaningful success, failure and progress
 * feedback. Prevent accidental duplicate submissions. Do not leave the founder wondering whether a button worked").
 * On 5 December his Check and approve on /admin/social seemed to do nothing: its fifteen buttons were bare submits with
 * no pending state, and 31 more such presses stood in 18 other admin files (lessons register row 36), though the shared
 * PendingButton had been built for the 15 November ruling.
 *
 * The clauses, read from the source (comments out), over src/app/admin and src/components/admin:
 *   1. A raw <button type="submit"> inside a <form action={...}> (a form that runs an action, server or client) carries
 *      a disabled= attribute, so it is the shared PendingButton or manages its own pending state; a form with a URL
 *      action or none (a search or filter that navigates) is not judged.
 *   2. The shared presses keep their pending state: src/components/admin/ui/pending-button.tsx and
 *      src/components/admin/confirm-submit-button.tsx each call useFormStatus() and set disabled={busy}.
 *
 * A root may be passed as the first argument, so the drill can run it against a mutated tree.
 * Exits 1 naming each failure.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { endOfOpenTag } from './lib/jsx-buttons.mjs'
import { declareWork } from '../lib/work-report.mjs'

const TAG = '[admin-presses-show-pending]'
const ROOT = process.argv[2] ?? process.cwd()
const FAILURES = []
const fail = (clause, message) => FAILURES.push(`${clause}: ${message}`)
const code = (src) => src.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')

function files(path) {
  if (!existsSync(path)) return []
  if (statSync(path).isFile()) return [path]
  return readdirSync(path).flatMap((e) => files(join(path, e)))
}
const rel = (f) => relative(ROOT, f).split(sep).join('/')
const sources = ['src/app/admin', 'src/components/admin'].flatMap((d) => files(join(ROOT, d))).filter((f) => f.endsWith('.tsx'))

/** The open tag of the form a position sits in, or null when it sits in none. */
function enclosingForm(src, at) {
  let i = src.lastIndexOf('<form', at)
  while (i >= 0) {
    if (/^<form[\s>]/.test(src.slice(i, i + 6))) {
      const close = src.indexOf('</form>', i)
      if (close === -1 || close > at) {
        const end = endOfOpenTag(src, i + '<form'.length)
        return end === -1 ? null : src.slice(i, end + 1)
      }
      return null
    }
    i = src.lastIndexOf('<form', i - 1)
  }
  return null
}

let judged = 0
let presses = 0
for (const file of sources) {
  const path = rel(file)
  const src = code(readFileSync(file, 'utf8'))
  presses += (src.match(/<PendingButton\b|<ConfirmSubmitButton\b/g) ?? []).length
  const OPEN = /<button\b/g
  let m
  while ((m = OPEN.exec(src))) {
    const end = endOfOpenTag(src, m.index + '<button'.length)
    if (end === -1) continue
    const tag = src.slice(m.index, end + 1)
    if (!/\btype="submit"/.test(tag)) continue
    const form = enclosingForm(src, m.index)
    if (!form || !/\baction=\{/.test(form)) continue
    judged += 1
    if (!/\bdisabled=/.test(tag)) {
      const line = src.slice(0, m.index).split('\n').length
      fail('1', `${path}:${line} is a press with no pending state, a bare submit in a form that runs ${/action=\{([^}]*)\}/.exec(form)?.[1] ?? 'an action'}; use PendingButton from @/components/admin/ui/pending-button`)
    }
  }
}
for (const shared of ['src/components/admin/ui/pending-button.tsx', 'src/components/admin/confirm-submit-button.tsx']) {
  const p = join(ROOT, shared)
  if (!existsSync(p)) {
    fail('2', `${shared} is missing`)
    continue
  }
  const src = code(readFileSync(p, 'utf8'))
  if (!/useFormStatus\(\)/.test(src) || !/disabled=\{busy\}/.test(src)) fail('2', `${shared} no longer shows its pending state (useFormStatus() and disabled={busy})`)
}

console.log(`${TAG} did ${sources.length} admin file(s) read, ${judged} raw press(es) in an action form judged, ${presses} shared press(es) counted`)
declareWork('admin-presses-show-pending', {
  did: { 'admin file read': sources.length, 'raw press judged': judged, 'shared press counted': presses },
  found: { 'clause failed': FAILURES.length },
  zeroIsFine: { 'raw press judged': 'every admin press may be the shared PendingButton or ConfirmSubmitButton, which clause 2 judges' },
})
if (FAILURES.length) {
  console.error(`${TAG} FAILED`)
  for (const f of FAILURES) console.error(`  clause ${f}`)
  process.exit(1)
}
console.log(`${TAG} PASS - every admin press in an action form shows its pending state and refuses a second press`)
