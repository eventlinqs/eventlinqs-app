/**
 * RESEND'S DELIVERY WEBHOOK, REGISTERED BY PRODUCTION ITSELF (WINDOW 5A, 30 November 2026; the readiness gate, area 15).
 *
 * Why: on 30 November 2026 at 23:45:07 AEDT production's /api/webhooks/resend answered 503 "not configured".
 * RESEND_WEBHOOK_SECRET had never been set, the webhook had never been registered in Resend, and email_delivery_events
 * held 0 rows ever, so no bounce and no complaint had ever reached suppression. The step was withdrawn from Lawal's list
 * on 18 November 2026 as "registered by the app on production with its own key" and was never built. This is that.
 *
 * What it does, with the Resend key production already holds (RESEND_API_KEY) and Resend's own calls (list, get and
 * create a webhook: https://resend.com/docs/api-reference/webhooks/create-webhook and
 * https://resend.com/docs/api-reference/webhooks/get-webhook, read 10 November 2026, the shapes
 * scripts/ops/register-resend-webhook.mjs uses):
 *   - the registration already stored for this endpoint: nothing to do;
 *   - one webhook already aimed at the route in Resend: its signing secret is read and stored;
 *   - none: one is made for every event the route records (RECORDED_EVENTS), and its signing secret stored;
 *   - several: refused, nothing stored, for a person to read in Resend.
 * Production holds no Vercel token, so the secret cannot become an environment variable from here; it is kept in
 * resend_webhook_registrations, granted to service_role only (migration 20261205140001), and is never returned, logged
 * or printed. The route verifies with RESEND_WEBHOOK_SECRET when it is set and with the stored secret otherwise.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { RECORDED_EVENTS } from './delivery-events'

const TABLE = 'resend_webhook_registrations'
const RESEND_API = 'https://api.resend.com'

type Db = SupabaseClient
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export type WebhookRegistration =
  | { readonly state: 'present' | 'read' | 'registered'; readonly webhookId: string }
  | { readonly state: 'refused'; readonly reason: string }

/** The stored signing secret, or null. Throws when the table cannot be read. */
async function storedSecret(db: Db): Promise<string | null> {
  const { data, error } = await db.from(TABLE as never).select('signing_secret').eq('id', true).maybeSingle()
  if (error) throw new Error(`${TABLE} could not be read: ${error.message}`)
  const secret = (data as { signing_secret?: unknown } | null)?.signing_secret
  return typeof secret === 'string' && secret.length > 0 ? secret : null
}

/** The secret the route verifies with: the environment variable first, the stored one second, else null. */
export async function resendWebhookSecret(db: Db): Promise<string | null> {
  const fromEnv = process.env.RESEND_WEBHOOK_SECRET
  if (fromEnv) return fromEnv
  try {
    return await storedSecret(db)
  } catch {
    return null
  }
}

export async function ensureResendWebhook(opts: { db: Db; apiKey: string; endpoint: string; fetchImpl?: FetchLike }): Promise<WebhookRegistration> {
  const { db, apiKey, endpoint } = opts
  const fetchImpl: FetchLike = opts.fetchImpl ?? fetch

  const stored = await db.from(TABLE as never).select('webhook_id, endpoint').eq('id', true).maybeSingle()
  if (stored.error) throw new Error(`${TABLE} could not be read: ${stored.error.message}`)
  const row = stored.data as { webhook_id?: string; endpoint?: string } | null
  if (row?.webhook_id && row.endpoint === endpoint) return { state: 'present', webhookId: row.webhook_id }

  const resend = async (path: string, init: RequestInit = {}): Promise<Record<string, unknown>> => {
    const res = await fetchImpl(`${RESEND_API}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    })
    const text = await res.text()
    // The status alone: never the key, never the body (a webhook body carries its secret).
    if (!res.ok) throw new Error(`Resend ${init.method ?? 'GET'} ${path} answered ${res.status}`)
    return JSON.parse(text) as Record<string, unknown>
  }

  const listed = (await resend('/webhooks')) as { data?: { id: string; endpoint: string }[] }
  const ours = (listed.data ?? []).filter((h) => h.endpoint === endpoint)
  if (ours.length > 1) return { state: 'refused', reason: `${ours.length} webhooks already aim at ${endpoint}; a person reads them in Resend first` }

  const holder = ours.length
    ? await resend(`/webhooks/${ours[0].id}`)
    : await resend('/webhooks', { method: 'POST', body: JSON.stringify({ endpoint, events: [...RECORDED_EVENTS] }) })
  const secret = holder.signing_secret
  const webhookId = typeof holder.id === 'string' ? holder.id : ours[0]?.id
  if (typeof secret !== 'string' || secret.length < 10 || !webhookId) return { state: 'refused', reason: 'Resend returned no signing secret' }

  const saved = await db
    .from(TABLE as never)
    .upsert({ id: true, webhook_id: webhookId, endpoint, signing_secret: secret, registered_at: new Date().toISOString() } as never)
  if (saved.error) throw new Error(`${TABLE} could not be written: ${saved.error.message}`)
  return { state: ours.length ? 'read' : 'registered', webhookId }
}
