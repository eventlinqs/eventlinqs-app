import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { addressesOn, basisFinds, protectsAddresses } from '@/lib/outreach/basis-find'
import { PROTECTED_LINE, runBasisPool, type PoolStore } from '@/lib/outreach/basis-pool'
import type { Fetcher } from '@/lib/listings/collect-run'

/*
 * A PROTECTED ADDRESS IS NAMED, NEVER DECODED (lessons register row 151; the PM's 05:40 of 6 December 2026, (2)). Read on
 * 6 December, 19 of the basis pool's 66 open organisers protect their address with Cloudflare's email protection and one
 * writes it as "name [at] domain": measures against automated collection, which the engine never decodes (the Spam Act's
 * address harvesting provisions; Lawal's 19:35 of 5 December 2026). The pool recorded each as "no address it publishes
 * on its own pages", which is false (row 90's class: a result recorded as something it is not).
 */
const SITE = 'https://bp-proof-nights.com.au'
const ADDRESS = 'events@bp-proof-nights.com.au'
// Cloudflare's encoding, made here as a site's host makes it: a key byte, then each character's byte under that key.
const encoded = (address: string, key = 0x42) => [key, ...[...address].map((c) => c.charCodeAt(0) ^ key)].map((b) => b.toString(16).padStart(2, '0')).join('')
const CF_PAGE = `<footer>Email <a href="/cdn-cgi/l/email-protection#${encoded(ADDRESS)}"><span class="__cf_email__" data-cfemail="${encoded(ADDRESS)}">[email&#160;protected]</span></a></footer>`
const AT_PAGE = '<p>Write to events [at] bp-proof-nights [dot] com [dot] au</p>'
const PLAIN_PAGE = '<p>Tickets at the door.</p>'

const night = (body: string) => {
  const fetcher: Fetcher = async (url) =>
    url.endsWith('/robots.txt') ? { status: 200, text: async () => 'User-agent: *\nAllow: /' } : url === `${SITE}/` ? { status: 200, text: async () => body } : { status: 404, text: async () => '' }
  const recorded: string[] = []
  const store: PoolStore = {
    candidates: async () => [{ id: 'o1', name: 'Bp Proof Nights', website: `${SITE}/`, known: [] }],
    record: async (r) => {
      recorded.push(r.address)
      return true
    },
  }
  return { fetcher, store, recorded }
}

describe('a protected address is named, never decoded', () => {
  it("a page that protects its address, by Cloudflare's email protection or as name [at] domain, is named as protecting it", () => {
    expect(protectsAddresses(CF_PAGE)).toBe(true)
    expect(protectsAddresses(AT_PAGE)).toBe(true)
    expect(protectsAddresses(PLAIN_PAGE)).toBe(false)
    expect(protectsAddresses(`<a href="mailto:${ADDRESS}">Email us</a>`)).toBe(false)
  })

  it('a protected address is never decoded: the finder takes nothing from it', () => {
    expect(addressesOn(CF_PAGE)).toEqual([])
    expect(addressesOn(AT_PAGE)).toEqual([])
    const judged = basisFinds({ name: 'Bp Proof Nights', website: `${SITE}/` }, [{ url: `${SITE}/`, html: CF_PAGE }], [])
    expect(judged.finds).toEqual([])
    expect(JSON.stringify(judged)).not.toContain(ADDRESS)
  })

  it('the pool says the address is protected, never that the site publishes none, and records nothing', async () => {
    const p = night(CF_PAGE)
    const [out] = await runBasisPool(p.store, p.fetcher, new Date('2026-12-06T12:30:00Z'), Infinity, { pauseMs: 0 })
    expect(out.outcome).toBe(`0 recorded${PROTECTED_LINE}`)
    expect(out.outcome).not.toContain('no address it publishes')
    expect(p.recorded).toEqual([])
    const q = night(PLAIN_PAGE)
    const [none] = await runBasisPool(q.store, q.fetcher, new Date('2026-12-06T12:30:00Z'), Infinity, { pauseMs: 0 })
    expect(none.outcome).toBe('0 recorded; no address it publishes on its own pages')
  })

  it('no code of the pool or its finder decodes an address', () => {
    for (const file of ['src/lib/outreach/basis-find.ts', 'src/lib/outreach/basis-pool.ts']) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/fromCharCode|atob\(|Buffer\.from\([^)]*'hex'/)
    }
  })
})
