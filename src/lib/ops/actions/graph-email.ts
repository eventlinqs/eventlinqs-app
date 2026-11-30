import { draftContentHash } from '@/lib/outreach/draft-content.mjs'
import { GraphError, graphToken, type GraphConfig } from '@/lib/outreach/graph'
import { ProviderRefused, ProviderUnavailable, type ActionProvider, type OpsAction, type ProviderAcceptance } from './types'
import type { LiveReaders } from './store'

/**
 * PHASE 3, THE EMAIL EXECUTOR (WINDOW 5A, 30 November 2026). An approved hello@ draft is sent by its Graph id with
 * production's application credentials, as /api/ops/comms/send-approved sent the ATDW reply at 12:25:49 that day:
 * POST /users/{mailbox}/messages/{id}/send, no body, 202 Accepted (Microsoft's message-send page, cited in
 * src/lib/outreach/send-approved.ts). Its words and recipients are read from the draft at send time; Sent Items is read
 * FIRST by the message's own internetMessageId (the draft keeps it when sent: the ATDW draft and its sent copy carry the
 * same id), so a draft already sent is recorded, never sent twice.
 *
 * Faults: 429, a 5xx and a network fault may pass (ProviderUnavailable, retried by the run); anything else, or a draft
 * that is gone, is a refusal (ProviderRefused: failed and alerted, a person decides). An action with no message id on
 * record cannot be proved unsent, so it is refused before any send.
 */

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

const GRAPH = 'https://graph.microsoft.com/v1.0'

const faultOf = (step: string, status: number, detail: string): Error =>
  status === 429 || status >= 500
    ? new ProviderUnavailable(`Microsoft ${step} answered ${status}: ${detail.slice(0, 200)}`)
    : new ProviderRefused(status === 404 ? `the draft is gone from the mailbox (${step} answered 404): sent or deleted by a person; a person checks Sent Items` : `Microsoft ${step} answered ${status}: ${detail.slice(0, 200)}`)

interface DraftNow {
  readonly bodyHtml: string
  readonly recipients: readonly string[]
}

export function graphEmailExecutor(cfg: GraphConfig, deps: { fetchImpl?: Fetch; now?: () => Date } = {}): { provider: ActionProvider; readers: LiveReaders } {
  const fetchImpl = deps.fetchImpl ?? fetch
  const now = deps.now ?? (() => new Date())
  const box = encodeURIComponent(cfg.mailbox)

  const call = async (step: string, url: string, init: RequestInit = {}): Promise<Response> => {
    let token: string
    try {
      token = await graphToken(cfg, fetchImpl)
    } catch (e) {
      if (e instanceof GraphError) throw faultOf('token', e.status, e.message)
      throw new ProviderUnavailable(`Microsoft could not be reached for a token: ${e instanceof Error ? e.message : String(e)}`)
    }
    let res: Response
    try {
      res = await fetchImpl(url, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) } })
    } catch (e) {
      throw new ProviderUnavailable(`Microsoft could not be reached (${step}): ${e instanceof Error ? e.message : String(e)}`)
    }
    if (!res.ok && res.status !== 202) throw faultOf(step, res.status, await res.text().catch(() => ''))
    return res
  }

  const drafts = new Map<string, Promise<DraftNow>>()
  const readDraft = (a: OpsAction): Promise<DraftNow> => {
    const ref = a.providerRef ?? ''
    if (!drafts.has(ref)) {
      drafts.set(
        ref,
        (async () => {
          if (!ref) throw new ProviderRefused('the action names no draft')
          const res = await call('read', `${GRAPH}/users/${box}/messages/${encodeURIComponent(ref)}?$select=isDraft,toRecipients,ccRecipients,bccRecipients,body,internetMessageId`, {
            headers: { prefer: 'outlook.body-content-type="html"' },
          })
          const m = (await res.json()) as {
            isDraft?: boolean
            body?: { content?: string }
            toRecipients?: { emailAddress?: { address?: string } }[]
            ccRecipients?: { emailAddress?: { address?: string } }[]
            bccRecipients?: { emailAddress?: { address?: string } }[]
          }
          if (m.isDraft !== true) throw new ProviderRefused('it is no longer a draft (sent or moved)')
          const recipients = [...(m.toRecipients ?? []), ...(m.ccRecipients ?? []), ...(m.bccRecipients ?? [])]
            .map((r) => (r.emailAddress?.address ?? '').toLowerCase())
            .filter(Boolean)
          return { bodyHtml: m.body?.content ?? '', recipients }
        })(),
      )
    }
    return drafts.get(ref)!
  }

  const readers: LiveReaders = {
    async content(a) {
      return draftContentHash((await readDraft(a)).bodyHtml)
    },
    async audience(a) {
      return (await readDraft(a)).recipients
    },
  }

  const provider: ActionProvider = {
    async lookup(a): Promise<ProviderAcceptance | null> {
      if (!a.providerMessageId) throw new ProviderRefused('no message id on record, so it cannot be proved unsent; nothing is sent')
      const filter = `internetMessageId eq '${a.providerMessageId.replace(/'/g, "''")}'`
      const res = await call('Sent Items read', `${GRAPH}/users/${box}/mailFolders/SentItems/messages?$filter=${encodeURIComponent(filter)}&$select=internetMessageId,sentDateTime&$top=1`)
      const m = (await res.json()) as { value?: { internetMessageId?: string; sentDateTime?: string }[] }
      const hit = (m.value ?? []).find((v) => v.internetMessageId === a.providerMessageId)
      return hit ? { providerMessageId: hit.internetMessageId!, acceptedAt: hit.sentDateTime ?? now().toISOString() } : null
    },
    async submit(a): Promise<ProviderAcceptance> {
      if (!a.providerRef) throw new ProviderRefused('the action names no draft')
      await call('send', `${GRAPH}/users/${box}/messages/${encodeURIComponent(a.providerRef)}/send`, { method: 'POST', headers: { 'content-length': '0' } })
      return { providerMessageId: a.providerMessageId ?? `graph:${a.providerRef}`, acceptedAt: now().toISOString() }
    },
  }

  return { provider, readers }
}
