/**
 * UX3.4 DRIVEN PROOF: the admin Notifications screen shows the same events as a
 * readable feed, so the owner can see what happened while away without searching
 * an inbox.
 *
 * The admin signs in through the REAL /admin/login flow. The fixture admin is
 * created without a TOTP secret, which is the product's own documented
 * first-login bootstrap (src/app/admin/actions.ts: an un-enrolled admin is
 * signed in and sent to enrolment, and issueTwoFactorProof still runs), and
 * since AUTH-03 that admin reaches only /admin/enrol-2fa, so
 * scripts/verify/lib/enrolled-admin.mjs completes enrolment through the real
 * form before the feed is read: one admin per width, because an enrolled admin's
 * next sign-in asks for a code. No gate is bypassed and no code is modified.
 * Each account is deleted afterwards.
 *
 * The rows it reads are the ones the earlier drive produced by signing up,
 * creating an organisation and publishing an event through the real forms. This
 * script creates no notification of its own.
 *
 * Usage (the shell must not carry the production Supabase URL):
 *   BASE=http://localhost:3311 node --env-file=.env.local \
 *     scripts/verify/ux3-admin-feed-proof.mjs --out C:/dev/EVIDENCE/UX3
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'
import { signInEnrolledAdmin } from './lib/enrolled-admin.mjs'

const args = process.argv.slice(2)
let out = 'C:/dev/EVIDENCE/UX3'
for (let i = 0; i < args.length; i += 1) if (args[i] === '--out') out = args[++i]
out = join(out, 'admin-feed')
mkdirSync(out, { recursive: true })

const BASE = process.env.BASE ?? 'http://localhost:3311'
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
if (/gndnldyfudbytbboxesk/.test(SUPABASE_URL)) {
  console.error('refusing to run against production')
  process.exit(1)
}
if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('FAIL: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required')
  process.exit(1)
}
const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })

const VIEWPORTS = [
  { label: '390', width: 390, height: 844 },
  { label: '768', width: 768, height: 1024 },
  { label: '1440', width: 1440, height: 1000 },
]

const checks = []
const failures = []
function check(id, ok, detail) {
  checks.push({ id, ok, detail })
  if (!ok) failures.push(`${id}: ${detail}`)
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${id}  ${detail}`)
}

// The rows the feed must show, read from the database rather than assumed.
const { data: rows, error } = await db
  .from('platform_notifications')
  .select('id, kind, summary, admin_path, delivery_state, occurred_at')
  .order('occurred_at', { ascending: false })
  .limit(10)
if (error) {
  console.error(`FAIL: could not read platform_notifications: ${error.message}`)
  process.exit(1)
}
check('ux3.4.rows.exist', (rows ?? []).length > 0, `${(rows ?? []).length} notification(s) on TEST to render`)

// GENERATED PER RUN, never a literal. A fixture password written into a file is
// still a password written into a file.
// One admin per width, recorded for the finally before anything else can fail. Since AUTH-03 a fresh admin's sign-in
// opens only /admin/enrol-2fa and /admin/notifications sends it back there; lib/enrolled-admin.mjs enrols it through
// the real form, and an enrolled admin's next sign-in asks for a code, so each context signs in an admin of its own.
const adminUserIds = []
let browser = null

async function makeAdmin(label) {
  const email = `ux3-admin-${Date.now().toString(36)}-${label}@eventlinqs.test`
  const password = `${randomUUID()}Aa1`
  const created = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (created.error) throw new Error(`create admin auth user: ${created.error.message}`)
  const id = created.data.user.id
  adminUserIds.push(id)
  await db.from('profiles').upsert({ id, email, full_name: 'UX3 Feed Proof', display_name: 'UX3 Feed Proof', is_verified: true })
  const { error: auErr } = await db.from('admin_users').insert({ id, role: 'super_admin', display_name: 'UX3 Feed Proof' })
  if (auErr) throw new Error(`admin_users insert: ${auErr.message}`)
  return { email, password }
}

try {
  browser = await chromium.launch()
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      locale: 'en-AU',
      isMobile: vp.width < 768,
      hasTouch: vp.width < 1024,
    })
    const page = await ctx.newPage()
    // A refusal must be reported as what the network actually did, never as a
    // bare timeout: the first version of this script called a 200 that landed on
    // the enrolment screen a "refusal" and sent a session chasing the product.
    page.on('response', (r) => {
      if (r.request().method() === 'POST') {
        console.log(`    POST ${r.status()} ${r.url().replace(BASE, '')}`)
      }
    })
    page.on('pageerror', (e) => console.log(`    pageerror ${String(e).slice(0, 160)}`))

    // The helper waits for the submit to hydrate (no native GET may carry the password) and for the form's own
    // client side move to finish, then completes enrolment; a refusal comes back as what the page said.
    const signedIn = await signInEnrolledAdmin(page, BASE, await makeAdmin(vp.label))
    if (!signedIn.ok) {
      const shown = await page
        .locator('[role=alert]')
        .allInnerTexts()
        .catch(() => [])
      await page.screenshot({ path: join(out, `admin-login-refused-${vp.label}.png`), fullPage: true })
      check(`ux3.4.${vp.label}.login`, false, `${signedIn.detail} at ${signedIn.landed}: ${shown.join(' // ') || 'NOTHING SHOWN'}`)
      await ctx.close()
      continue
    }

    await page.goto(`${BASE}/admin/notifications`, { waitUntil: 'domcontentloaded', timeout: 120000 })
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {})
    await page.screenshot({ path: join(out, `admin-notifications-${vp.label}.png`), fullPage: true })

    const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ')
    check(
      `ux3.4.${vp.label}.heading`,
      /What happened on the platform/i.test(text),
      'the feed section is on the screen',
    )
    for (const row of (rows ?? []).slice(0, 3)) {
      check(
        `ux3.4.${vp.label}.row`,
        text.includes(row.summary),
        `"${row.summary.slice(0, 60)}" is readable on the screen`,
      )
    }
    // Every row is a link into the admin console for that exact record.
    const hrefs = await page.evaluate(() =>
      [...document.querySelectorAll('a')].map((a) => a.getAttribute('href')),
    )
    for (const row of (rows ?? []).slice(0, 3)) {
      check(
        `ux3.4.${vp.label}.link`,
        hrefs.includes(row.admin_path),
        `links straight to ${row.admin_path}`,
      )
    }
    // The backup channel control, and its honest state.
    check(
      `ux3.4.${vp.label}.backup`,
      /Backup channel/i.test(text),
      'the second-channel control is on the same screen as the notifications it backs up',
    )

    // axe at EVERY impact level, which is the completion brief's bar rather
    // than the serious/critical floor the older scans used.
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    writeFileSync(
      join(out, `axe-admin-notifications-${vp.label}.json`),
      JSON.stringify({ url: page.url(), violations: axe.violations }, null, 2),
    )
    check(
      `ux3.4.${vp.label}.axe`,
      axe.violations.length === 0,
      axe.violations.length === 0
        ? 'axe: 0 violations at every impact level'
        : `axe: ${axe.violations.map((v) => `${v.id} (${v.impact}, ${v.nodes.length})`).join(', ')}`,
    )
    await ctx.close()
  }
} finally {
  if (browser) await browser.close()
  for (const id of adminUserIds) {
    await db.from('admin_users').delete().eq('id', id)
    await db.auth.admin.deleteUser(id).catch(() => {})
  }
  writeFileSync(join(out, 'ux3-admin-feed-report.json'), JSON.stringify({ base: BASE, checks, failures }, null, 2))
}

console.log(`\n  ${checks.filter((c) => c.ok).length} of ${checks.length} checks pass`)
if (failures.length > 0) {
  console.log('\n  FAILURES')
  for (const f of failures) console.log(`    ${f}`)
}
process.exit(failures.length === 0 ? 0 : 1)
