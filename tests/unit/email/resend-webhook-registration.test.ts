import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ensureResendWebhook, resendWebhookSecret } from '@/lib/email/resend-webhook-registration'
import { RECORDED_EVENTS } from '@/lib/email/delivery-events'

/**
 * RESEND'S DELIVERY WEBHOOK, REGISTERED BY PRODUCTION ITSELF (WINDOW 5A, 30 November 2026; the readiness gate, area 15).
 *
 * On 30 November 2026 at 23:45:07 production's /api/webhooks/resend answered 503 "not configured": RESEND_WEBHOOK_SECRET
 * was never set, the webhook was never registered, and email_delivery_events had 0 rows ever, so no bounce or complaint
 * had ever reached suppression. It was withdrawn from Lawal's list on 18 November as "registered by the app on
 * production with its own key", and never built. Here production registers it with the Resend key it already holds:
 * Resend's list, get and create calls (https://resend.com/docs/api-reference/webhooks/create-webhook and get-webhook,
 * read 10 November 2026; their shapes as scripts/ops/register-resend-webhook.mjs uses them), the signing secret kept in
 * a service role only table and never returned, logged or printed. No network and no database here: both are fakes.
 */
const ENDPOINT = 'https://www.example.test/api/webhooks/resend'
// Made at run time, as tests/unit/email/resend-webhook-route.test.ts makes its secret: a literal of a key's shape is
// what scripts/guards/no-plaintext-credential.mjs refuses, test or not.
const KEY = `re_${randomBytes(12).toString('hex')}`
const SECRET = `whsec_${randomBytes(24).toString('base64')}`

type Call = { url: string; method: string; body: string | null; auth: string | null }

function fakeResend(answers: { list?: unknown; get?: unknown; create?: unknown; status?: number }) {
  const calls: Call[] = []
  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers)
    calls.push({ url, method: init?.method ?? 'GET', body: (init?.body as string) ?? null, auth: headers.get('authorization') })
    if (answers.status) return new Response('{"name":"unauthorized"}', { status: answers.status })
    if ((init?.method ?? 'GET') === 'POST') return new Response(JSON.stringify(answers.create), { status: 201 })
    if (url.endsWith('/webhooks')) return new Response(JSON.stringify(answers.list ?? { data: [] }), { status: 200 })
    return new Response(JSON.stringify(answers.get), { status: 200 })
  }
  return { calls, fetchImpl }
}

function fakeDb(stored: Record<string, unknown> | null, opts: { readError?: string } = {}) {
  const upserts: Record<string, unknown>[] = []
  const db = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => (opts.readError ? { data: null, error: { message: opts.readError } } : { data: stored, error: null }),
        }),
      }),
      upsert: async (row: Record<string, unknown>) => {
        upserts.push(row)
        return { error: null }
      },
    }),
  } as unknown as SupabaseClient
  return { db, upserts }
}

afterEach(() => {
  delete process.env.RESEND_WEBHOOK_SECRET
})

describe('ensureResendWebhook', () => {
  it('does nothing when the registration for this endpoint is already stored', async () => {
    const { db, upserts } = fakeDb({ webhook_id: 'wh_1', endpoint: ENDPOINT })
    const { calls, fetchImpl } = fakeResend({})
    expect(await ensureResendWebhook({ db, apiKey: KEY, endpoint: ENDPOINT, fetchImpl })).toEqual({ state: 'present', webhookId: 'wh_1' })
    expect(calls).toEqual([])
    expect(upserts).toEqual([])
  })

  it('reads the signing secret of the one webhook already aimed at the route, and stores it', async () => {
    const { db, upserts } = fakeDb(null)
    const { calls, fetchImpl } = fakeResend({ list: { data: [{ id: 'wh_9', endpoint: ENDPOINT }, { id: 'wh_x', endpoint: 'https://elsewhere.test/hook' }] }, get: { id: 'wh_9', signing_secret: SECRET } })
    const out = await ensureResendWebhook({ db, apiKey: KEY, endpoint: ENDPOINT, fetchImpl })
    expect(out).toEqual({ state: 'read', webhookId: 'wh_9' })
    expect(JSON.stringify(out)).not.toContain(SECRET)
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['GET https://api.resend.com/webhooks', 'GET https://api.resend.com/webhooks/wh_9'])
    expect(calls.every((c) => c.auth === `Bearer ${KEY}`)).toBe(true)
    expect(upserts).toEqual([expect.objectContaining({ id: true, webhook_id: 'wh_9', endpoint: ENDPOINT, signing_secret: SECRET })])
  })

  it('registers the webhook for every recorded event when none is aimed at the route', async () => {
    const { db, upserts } = fakeDb(null)
    const { calls, fetchImpl } = fakeResend({ list: { data: [] }, create: { id: 'wh_new', signing_secret: SECRET } })
    expect(await ensureResendWebhook({ db, apiKey: KEY, endpoint: ENDPOINT, fetchImpl })).toEqual({ state: 'registered', webhookId: 'wh_new' })
    const post = calls.find((c) => c.method === 'POST')
    expect(post?.url).toBe('https://api.resend.com/webhooks')
    expect(JSON.parse(post?.body ?? '{}')).toEqual({ endpoint: ENDPOINT, events: [...RECORDED_EVENTS] })
    expect(upserts).toEqual([expect.objectContaining({ webhook_id: 'wh_new', signing_secret: SECRET })])
  })

  it('refuses, storing nothing, when several webhooks already aim at the route', async () => {
    const { db, upserts } = fakeDb(null)
    const { fetchImpl } = fakeResend({ list: { data: [{ id: 'a', endpoint: ENDPOINT }, { id: 'b', endpoint: ENDPOINT }] } })
    const out = await ensureResendWebhook({ db, apiKey: KEY, endpoint: ENDPOINT, fetchImpl })
    expect(out.state).toBe('refused')
    expect(upserts).toEqual([])
  })

  it('fails with Resend status alone when Resend refuses: the key never reaches the message', async () => {
    const { db } = fakeDb(null)
    const { fetchImpl } = fakeResend({ status: 401 })
    await expect(ensureResendWebhook({ db, apiKey: KEY, endpoint: ENDPOINT, fetchImpl })).rejects.toThrow(/Resend GET \/webhooks answered 401/)
    await expect(ensureResendWebhook({ db, apiKey: KEY, endpoint: ENDPOINT, fetchImpl })).rejects.not.toThrow(KEY)
  })
})

describe('resendWebhookSecret', () => {
  it('takes the environment variable first', async () => {
    process.env.RESEND_WEBHOOK_SECRET = 'from-env'
    expect(await resendWebhookSecret(fakeDb({ signing_secret: SECRET }).db)).toBe('from-env')
  })
  it('reads the stored secret when the variable is unset', async () => {
    expect(await resendWebhookSecret(fakeDb({ signing_secret: SECRET }).db)).toBe(SECRET)
  })
  it('answers nothing when neither holds a secret, or the table cannot be read', async () => {
    expect(await resendWebhookSecret(fakeDb(null).db)).toBeNull()
    expect(await resendWebhookSecret(fakeDb(null, { readError: 'permission denied' }).db)).toBeNull()
  })
})

describe('the daily heartbeat registers it', () => {
  it('calls ensureResendWebhook on production with the canonical route', () => {
    const src = readFileSync(join(process.cwd(), 'src', 'app', 'api', 'cron', 'health-heartbeat', 'route.ts'), 'utf8')
    expect(src).toMatch(/ensureResendWebhook\(/)
    expect(src).toMatch(/CANONICAL_HOST\}\/api\/webhooks\/resend/)
  })
})
