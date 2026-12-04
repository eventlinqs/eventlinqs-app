/**
 * A DRIVE'S ADMIN, ENROLLED THROUGH THE REAL FORM (5 December 2026).
 *
 * Since AUTH-03 (30 October 2026) a fresh admin's sign-in opens /admin/enrol-2fa and nothing else
 * (src/lib/admin/auth.ts): every other admin page sends it back there. A drive that signs in a throwaway admin
 * and goes straight to its pages judges the enrolment page instead, at every width. The operations drive found
 * this on 5 December, when its new 'stays on its own page' check read /admin/enrol-2fa on all nineteen pages.
 *
 * This completes enrolment the way a person does: read the base32 secret the page prints, compute the six digit
 * code from it (RFC 6238, written here rather than imported from src/lib/admin/totp.ts, as
 * ux5-enrol-2fa-proof.mjs does, so the product's verifier is checked by an independent generator), type it into
 * the page's own form and wait for the recovery codes. No gate is bypassed and no row is written by hand: the
 * product's own action stores the secret. The sign-in's two-factor proof stands afterwards (only sign-out clears
 * it, src/app/admin/actions.ts), so the same session then opens every admin page. An enrolled admin's next
 * sign-in asks for a code, so a drive enrols one fresh admin per browser context.
 */
import { createHmac } from 'node:crypto'

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function base32Decode(s) {
  const clean = s.replace(/=+$/, '').replace(/\s+/g, '').toUpperCase()
  let bits = 0
  let value = 0
  const bytes = []
  for (const ch of clean) {
    const idx = B32.indexOf(ch)
    if (idx === -1) throw new Error(`not base32: ${ch}`)
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes.push((value >>> bits) & 0xff)
    }
  }
  return Buffer.from(bytes)
}

/** The RFC 6238 code (SHA-1, 30 second step, six digits) for a base32 secret at a moment. */
export function totpAt(secretBase32, atMs) {
  const counter = Math.floor(atMs / 1000 / 30)
  const buf = Buffer.alloc(8)
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0)
  buf.writeUInt32BE(counter >>> 0, 4)
  const mac = createHmac('sha1', base32Decode(secretBase32)).update(buf).digest()
  const offset = mac[mac.length - 1] & 0x0f
  const bin =
    ((mac[offset] & 0x7f) << 24) |
    ((mac[offset + 1] & 0xff) << 16) |
    ((mac[offset + 2] & 0xff) << 8) |
    (mac[offset + 3] & 0xff)
  return String(bin % 1_000_000).padStart(6, '0')
}

/**
 * Signs in through /admin/login and, when the admin is sent to enrolment, enrols through the page's own form.
 * Returns { ok, landed, detail }: ok only when the session can open admin pages. Never throws for a refusal;
 * the caller records it as a failed check and judges nothing at that width.
 */
export async function signInEnrolledAdmin(page, base, { email, password }) {
  await page.goto(`${base}/admin/login`, { waitUntil: 'domcontentloaded', timeout: 180000 })
  await page.locator('input[name="email"]').fill(email)
  await page.locator('input[name="password"]').fill(password)
  await page.waitForFunction(() => !document.querySelector('button[type="submit"]')?.disabled, undefined, { timeout: 60000 })
  await page.locator('button[type="submit"]').click()
  await page.waitForURL((u) => !u.pathname.endsWith('/admin/login'), { timeout: 120000 }).catch(() => {})
  // The form moves on client side (router.push, then router.refresh): let that chain finish before reading.
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {})
  let landed = new URL(page.url()).pathname
  if (landed.endsWith('/admin/login')) return { ok: false, landed, detail: 'admin sign-in refused' }
  if (landed !== '/admin/enrol-2fa') return { ok: true, landed, detail: 'signed in; no enrolment asked' }

  const secret = await page
    .waitForFunction(
      () => {
        const codes = [...document.querySelectorAll('code')].map((c) => (c.textContent ?? '').replace(/\s+/g, ''))
        return codes.find((c) => /^[A-Z2-7]{16,}$/.test(c)) ?? null
      },
      undefined,
      { timeout: 60000 },
    )
    .then((h) => h.jsonValue())
    .catch(() => null)
  if (!secret) return { ok: false, landed, detail: 'the enrolment page printed no base32 secret' }

  // A code typed in the last seconds of its 30 second step can expire on the way; one more try with the next step.
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const left = 30000 - (Date.now() % 30000)
    if (left < 4000) await page.waitForTimeout(left + 500)
    await page.locator('input[name="code"]').fill(totpAt(secret, Date.now()))
    await page.locator('form button[type="submit"]').click()
    const accepted = await page
      .waitForFunction(() => /Save your recovery codes/i.test(document.body.innerText), undefined, { timeout: 60000 })
      .then(() => true)
      .catch(() => false)
    if (accepted) return { ok: true, landed, detail: 'enrolled through the real form: a code computed from the printed secret was accepted' }
  }
  const body = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160)
  return { ok: false, landed, detail: `the enrolment form refused the code twice: ${body}` }
}
