/**
 * THE OPERATIONS ADMIN ON A PHONE, A TABLET AND A DESK: 390, 768 AND 1440 (founder directive of 5 December 2026, sections
 * 5 to 9, 21 and 24). TEST ONLY.
 *
 *   node --env-file=.env.local scripts/verify/admin-operations-drive.mjs http://localhost:3344
 *
 * Signs in, at each width, as a fresh throwaway TEST admin enrolled through the real two-factor form
 * (lib/enrolled-admin.mjs; every one removed in the finally), and opens: the operations calendar's day overview, each of its tabs, the week and the month; the scheduled
 * jobs and one job's page; one social post's page; and reads the navigation's groups. It judges what a person meets:
 * each page answers 200 with its heading; nothing is wider than the screen; the day's tabs mark the one open; a source
 * list never draws more rows than a page; and every link the pages draw answers 200 or a redirect. A full page
 * screenshot of each page and width lands in the evidence folder. It reads TEST's own rows and plants none.
 */
import { chromium } from 'playwright'
import { createClient } from '@supabase/supabase-js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { assertNotProduction } from '../lib/production-write-preflight.mjs'
import { tearDownAccountOrFailTheRun } from './lib/teardown-account.mjs'
import { signInEnrolledAdmin } from './lib/enrolled-admin.mjs'

assertNotProduction()

const TAG = '[admin-operations]'
const BASE = process.argv.slice(2).find((a) => a.startsWith('http')) ?? 'http://localhost:3344'
const OUT = process.env.DRIVE_OUT ?? join('C:', 'dev', 'EVIDENCE', 'EL-5DEC', 'admin')
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!URL_ || !SERVICE) throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required')
if (!/vkapkibzokmfaxqogypq/.test(URL_)) throw new Error(`refusing to write to ${URL_}: this drive runs against TEST only`)

const VIEWPORTS = [
  { label: '390', width: 390, height: 844 },
  { label: '768', width: 768, height: 1024 },
  { label: '1440', width: 1440, height: 900 },
]
const TABS = ['social', 'email', 'outreach', 'events', 'campaigns', 'automation', 'approvals', 'exceptions']
// The calendar's heading is the day in words ('Saturday 5 December 2026'), the week's Monday, or the month.
const DAY_WORDS = /^[A-Z][a-z]+day \d{1,2} [A-Z][a-z]+ \d{4}$/
const NAV_GROUPS = ['overview', 'marketing', 'outreach', 'events', 'organisers', 'money', 'audience', 'automation', 'analytics', 'settings']

const db = createClient(URL_, SERVICE, { auth: { persistSession: false } })
const results = []
let failures = 0
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  if (!ok) failures += 1
  console.log(`${TAG} ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ': ' + detail : ''}`)
}

/** What a person meets on the page now: its heading, the open tab, rows drawn, overflow, links. Runs in the page. */
function readPage() {
  const wide = [...document.querySelectorAll('body *')]
    .filter((el) => {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.right <= document.documentElement.clientWidth + 1) return false
      for (let p = el.parentElement; p; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX
        if (o === 'auto' || o === 'scroll' || o === 'hidden') return false
      }
      return true
    })
    .slice(0, 5)
    .map((el) => `${el.tagName.toLowerCase()}${el.className ? '.' + String(el.className).split(' ')[0] : ''}`)
  return {
    h1: document.querySelector('h1')?.textContent?.trim() ?? '',
    current: [...document.querySelectorAll('[aria-current="page"]')].map((a) => a.textContent?.trim() ?? ''),
    rows: document.querySelectorAll('li[data-row]').length,
    groups: [...document.querySelectorAll('[data-nav-group]')].map((g) => g.getAttribute('data-nav-group')),
    pageWider: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    wide,
    links: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')),
    // The desktop sidebar (hidden below lg): held to the screen with its own scroll, or null where it is not drawn.
    nav: (() => {
      const aside = document.querySelector('aside')
      if (!aside || aside.getBoundingClientRect().width === 0) return null
      const cs = getComputedStyle(aside)
      return { height: Math.round(aside.getBoundingClientRect().height), screen: window.innerHeight, position: cs.position, overflowY: cs.overflowY, scrolls: aside.scrollHeight > aside.clientHeight }
    })(),
  }
}

/**
 * readPage once the page has stopped moving: the network quiet, then read; a read the page's own navigation cut short
 * is taken again, at most three times, and a fourth cut fails the run loudly rather than judging a half-landed page.
 */
async function settledRead(page) {
  for (let attempt = 1; ; attempt += 1) {
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {})
    try {
      return await page.evaluate(readPage)
    } catch (error) {
      if (attempt >= 3 || !/Execution context was destroyed|navigation/i.test(String(error?.message))) throw error
    }
  }
}

/**
 * The site's analytics question, answered once per browser as a person answers it, with the least data: 'No thanks'.
 * Left open, the fixed banner covered the middle of every screenshot and the page reserved its height at the
 * bottom (5 December 2026, the 05:42 run). Returns whether it was open.
 */
async function answerConsent(page) {
  const decline = page.getByRole('button', { name: 'No thanks' })
  if (!(await decline.isVisible().catch(() => false))) return false
  await decline.click()
  await decline.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {})
  return true
}

mkdirSync(OUT, { recursive: true })
const created = { userIds: [] }

/** One throwaway TEST admin, un-enrolled, recorded for the finally before anything else can fail. */
async function makeAdmin(label) {
  const email = `el-operations-drive-${label}-${Date.now()}@eventlinqs.test`
  const password = `${randomUUID()}Aa1`
  const made = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (made.error) throw new Error(`create the admin auth user: ${made.error.message}`)
  const id = made.data.user.id
  created.userIds.push(id)
  const profile = await db.from('profiles').upsert({ id, email, full_name: 'EL operations drive', display_name: 'EL operations drive', is_verified: true })
  if (profile.error) throw new Error(`write the admin profile: ${profile.error.message}`)
  const granted = await db.from('admin_users').insert({ id, role: 'super_admin', display_name: 'EL operations drive' })
  if (granted.error) throw new Error(`grant the admin role: ${granted.error.message}`)
  return { email, password }
}

try {
  // One real post of TEST's to open, read before the pages.
  const piece = await db.from('social_pieces').select('id').order('planned_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle()
  if (piece.error) throw new Error(`read a TEST social post: ${piece.error.message}`)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date())
  const pages = [
    { name: 'calendar-day', path: `/admin/calendar?date=${today}`, h1: DAY_WORDS },
    ...TABS.map((t) => ({ name: `calendar-${t}`, path: `/admin/calendar?date=${today}&tab=${t}`, h1: DAY_WORDS, tab: t })),
    { name: 'calendar-week', path: `/admin/calendar?date=${today}&view=week`, h1: /^Week of [A-Z][a-z]+day \d{1,2} [A-Z][a-z]+ \d{4}$/ },
    { name: 'calendar-month', path: `/admin/calendar?date=${today}&view=month`, h1: /^[A-Z][a-z]+ \d{4}$/ },
    { name: 'jobs', path: '/admin/automation/jobs', h1: /^Every scheduled job/ },
    { name: 'job-health-heartbeat', path: '/admin/automation/jobs/health-heartbeat', h1: /health-heartbeat/ },
    ...(piece.data ? [{ name: 'social-piece', path: `/admin/social/piece/${piece.data.id}`, h1: /./ }] : []),
  ]
  if (!piece.data) check('TEST holds a social post to open', false, 'none; the post page was not judged')

  const browser = await chromium.launch()
  const hrefs = new Set()
  try {
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1, isMobile: vp.width < 768, hasTouch: vp.width < 768, locale: 'en-AU' })
      const page = await context.newPage()
      // A fresh admin per width: an enrolled admin's next sign-in asks for a code (lib/enrolled-admin.mjs).
      const signedIn = await signInEnrolledAdmin(page, BASE, await makeAdmin(vp.label))
      check(`${vp.label} the drive's admin signed in and enrolled through the real form`, signedIn.ok, signedIn.detail)
      if (!signedIn.ok) {
        await context.close()
        continue
      }
      for (const p of pages) {
        const t0 = Date.now()
        const res = await page.goto(`${BASE}${p.path}`, { waitUntil: 'load', timeout: 180000 })
        const ms = Date.now() - t0
        check(`${vp.label} ${p.path} answers 200`, res?.status() === 200, `status ${res?.status()}, ${ms} ms on the local server`)
        await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {})
        if (await answerConsent(page)) console.log(`${TAG} ${vp.label} the analytics question answered 'No thanks' on ${p.path}`)
        const read = await settledRead(page)
        // A page that sends its reader elsewhere after it loads is a finding, never a pass by another page's heading.
        const landed = new URL(page.url())
        check(`${vp.label} ${p.name} stays on its own page`, landed.pathname === new URL(`${BASE}${p.path}`).pathname, landed.pathname)
        check(`${vp.label} ${p.name} has its heading`, p.h1.test(read.h1), read.h1)
        check(`${vp.label} ${p.name}: nothing is wider than the screen`, !read.pageWider && read.wide.length === 0, read.wide.join(', '))
        check(`${vp.label} ${p.name}: no list draws more than a page of 50`, read.rows <= 50, `${read.rows} rows`)
        if (p.tab) check(`${vp.label} ${p.name}: its tab is marked open`, read.current.some((c) => c.toLowerCase().startsWith(p.tab.slice(0, 4))), read.current.join(' | '))
        if (p.name === 'calendar-day' && vp.label === '1440') check('the navigation holds the ten business areas', NAV_GROUPS.every((g) => read.groups.includes(g)), read.groups.join(', '))
        if (p.name === 'calendar-day' && vp.label === '1440') {
          const n = read.nav
          check('1440 the navigation is held to the screen and scrolls on its own', !!n && n.position === 'sticky' && n.height <= n.screen && n.overflowY === 'auto', n ? `${n.position}, ${n.height} px against a ${n.screen} px screen, overflow-y ${n.overflowY}, its own scroll ${n.scrolls ? 'in use' : 'not needed'}` : 'no sidebar drawn')
        }
        for (const h of read.links) if (h && h.startsWith('/') && !h.startsWith('//')) hrefs.add(h.split('#')[0])
        const shot = join(OUT, `${p.name}-${vp.label}.png`)
        await page.screenshot({ path: shot, fullPage: true })
      }
      if (vp.label === '1440') {
        const cookies = await context.cookies()
        const cookie = cookies.map((c) => `${c.name}=${c.value}`).join('; ')
        for (const href of [...hrefs].sort()) {
          const r = await fetch(`${BASE}${href}`, { redirect: 'manual', headers: { cookie } })
          check(`link ${href} answers`, r.status === 200 || (r.status >= 300 && r.status < 400), `status ${r.status}`)
        }
      }
      await context.close()
    }
  } finally {
    await browser.close()
  }
} finally {
  for (const id of created.userIds) {
    try {
      const gone = await db.from('admin_users').delete().eq('id', id)
      if (gone.error) console.error(`${TAG} cleanup: admin_users row ${id}: ${gone.error.message}`)
      await tearDownAccountOrFailTheRun(db, id)
    } catch (error) {
      console.error(`${TAG} cleanup of ${id} failed: ${error.message}`)
      failures += 1
    }
  }
}

writeFileSync(join(OUT, 'admin-operations-result.json'), JSON.stringify({ base: BASE, results }, null, 2))
if (failures) {
  console.error(`${TAG} FAIL: ${failures} of ${results.length}`)
  process.exit(1)
}
console.log(`${TAG} PASS: ${results.length} of ${results.length}`)
