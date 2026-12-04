/**
 * A DRIVE'S ADMIN REACHES THE PAGES IT JUDGES (5 December 2026).
 *
 * Since AUTH-03 (30 October 2026) a fresh admin's sign-in opens /admin/enrol-2fa and nothing else. A browser
 * drive that grants a throwaway admin and goes straight to its pages judges the enrolment page at every width:
 * the operations drive did exactly that on 5 December until its 'stays on its own page' check read
 * /admin/enrol-2fa on all nineteen pages. scripts/verify/lib/enrolled-admin.mjs enrols through the real form.
 *
 * Two halves:
 *   - the helper's code generator agrees with the product's verifier, so a code it types is one the enrolment
 *     form accepts, and the helper refuses nothing a person's authenticator would produce;
 *   - every drive that grants an admin and signs in at /admin/login enrols through the helper, except the
 *     drives that prove the un-enrolled state itself, and the drives written before the helper that have not
 *     been moved yet. That last list may only shrink: a listed drive that now uses the helper, or no longer signs an
 *     admin in, fails here until its name is removed.
 */
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { generateTotpSecret, verifyTotp } from '@/lib/admin/totp'
import { totpAt } from '../../../scripts/verify/lib/enrolled-admin.mjs'

const VERIFY = join(process.cwd(), 'scripts', 'verify')

/** Drives whose subject IS the un-enrolled admin: they must not enrol before they look. */
const PROVE_THE_UNENROLLED_STATE = new Set(['auth03-unenrolled-admin-drive.mjs', 'ux5-enrol-2fa-proof.mjs'])

/**
 * Written before this helper existed, matched by the predicate below and not yet moved to it: 27 on 5 December
 * 2026. Not every one is broken: a drive that opens only the login page, or only pages an un-enrolled admin may
 * reach, judges what it means to; each is read and judged when it moves. Every one that opens a strict admin page
 * lands on /admin/enrol-2fa there. Remove a name when its drive moves; never add one.
 */
const BEFORE_THE_HELPER_NOT_YET_MOVED = new Set([
  'admin-collected-pages-drive.mjs',
  'admin-search-comma-drive.mjs',
  'admin-tables-fit-drive.mjs',
  'aq1-discovery-consent-drive.mjs',
  'aq3-organic-vs-direct-drive.mjs',
  'd1-slot-ledger-proof.mjs',
  'engine-h-pages-drive.mjs',
  'fo1-founding-offer-drive.mjs',
  'ga1v3-consent-ledger-drive.mjs',
  'ga2-matcher-drive.mjs',
  'ga3-attribution-drive.mjs',
  'ga4-campaigner-drive.mjs',
  'ga5-proof-page-drive.mjs',
  'lb-ceiling-drive.mjs',
  'lb-flagcache-drive.mjs',
  'lb-matches-button-probe.mjs',
  'lb-readfail-drive.mjs',
  'mobile-viewport-width-drive.mjs',
  's1-account-health-proof.mjs',
  'social-admin-phone-drive.mjs',
  'submit-event-drive.mjs',
  'unfulfilled-order-drill.mjs',
  'ux3-admin-feed-proof.mjs',
  'ux3-day-boundary-proof.mjs',
  'ux3-digest-carryover-proof.mjs',
  'ux3-digest-retry-proof.mjs',
  'ux3-push-escalation-proof.mjs',
])

function signsInAGrantedAdmin(source: string): boolean {
  return /from\(\s*['"]admin_users['"]\s*\)\s*\.insert/.test(source) && source.includes('/admin/login')
}

function usesTheHelper(source: string): boolean {
  return /from\s+['"]\.\/lib\/enrolled-admin\.mjs['"]/.test(source)
}

describe("the drive helper's codes are codes the product accepts", () => {
  it('a code from totpAt verifies with src/lib/admin/totp.ts, now and at a step boundary', () => {
    const { secretBase32 } = generateTotpSecret('drive@eventlinqs.test')
    const now = Date.now()
    expect(verifyTotp(totpAt(secretBase32, now), secretBase32, now)).toBe(true)
    const boundary = Math.floor(now / 30000) * 30000
    expect(verifyTotp(totpAt(secretBase32, boundary), secretBase32, boundary)).toBe(true)
    expect(verifyTotp(totpAt(secretBase32, boundary - 1), secretBase32, boundary - 1)).toBe(true)
  })

  it('a code for another secret is refused, so the agreement above is not the verifier accepting anything', () => {
    const a = generateTotpSecret('a@eventlinqs.test').secretBase32
    const b = generateTotpSecret('b@eventlinqs.test').secretBase32
    const now = Date.now()
    const code = totpAt(a, now)
    // Six digits collide one time in a million per step; three steps are checked, so retry on the rare clash.
    const clash = [-1, 0, 1].some((s) => totpAt(b, now + s * 30000) === code)
    if (!clash) expect(verifyTotp(code, b, now)).toBe(false)
  })
})

describe('every admin drive reaches the pages it judges', () => {
  const files = readdirSync(VERIFY).filter((f) => f.endsWith('.mjs'))
  const sources = new Map(files.map((f) => [f, readFileSync(join(VERIFY, f), 'utf8')]))

  it('a drive that grants an admin and signs it in enrols it through lib/enrolled-admin.mjs', () => {
    const offenders = files.filter((f) => {
      const s = sources.get(f) as string
      return signsInAGrantedAdmin(s) && !usesTheHelper(s) && !PROVE_THE_UNENROLLED_STATE.has(f) && !BEFORE_THE_HELPER_NOT_YET_MOVED.has(f)
    })
    expect(offenders, `these drives would judge /admin/enrol-2fa instead of their pages: ${offenders.join(', ')}`).toEqual([])
  })

  it('the list of drives not yet moved only shrinks: every name on it still signs in an un-enrolled admin', () => {
    const stale = [...BEFORE_THE_HELPER_NOT_YET_MOVED].filter((f) => {
      const s = sources.get(f)
      return s === undefined || !signsInAGrantedAdmin(s) || usesTheHelper(s)
    })
    expect(stale, `remove these names from BEFORE_THE_HELPER_NOT_YET_MOVED: ${stale.join(', ')}`).toEqual([])
  })

  it('the operations drive uses the helper', () => {
    const s = sources.get('admin-operations-drive.mjs') as string
    expect(signsInAGrantedAdmin(s) || /signInEnrolledAdmin/.test(s)).toBe(true)
    expect(usesTheHelper(s)).toBe(true)
  })
})
