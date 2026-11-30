import { beforeEach, describe, expect, it } from 'vitest'
import { graphEmailExecutor } from '@/lib/ops/actions/graph-email'
import { ProviderRefused, ProviderUnavailable, type OpsAction } from '@/lib/ops/actions'
import { forgetGraphToken } from '@/lib/outreach/graph'
import { draftContentHash } from '@/lib/outreach/draft-content.mjs'
import { approvedAction } from './harness'

/**
 * PHASE 3, THE EMAIL EXECUTOR: an approved hello@ draft sent by its Graph id with production's application credentials
 * (the path that sent the Gordon email at 12:25:49 on 30 November 2026), its words and recipients read from the draft
 * at send time, and Sent Items read FIRST by the message's own id, so a draft already sent is never sent twice. No
 * network: Microsoft is a fake fetch here.
 */
const CFG = { tenantId: 'tenant', clientId: 'client', clientSecret: 'secret', mailbox: 'hello@eventlinqs.com' }
const DRAFT_ID = 'AAMkDRAFT='
const MESSAGE_ID = '<SYYP282MB1469D9523D44DF75E2299375D2402@SYYP282MB1469.AUSP282.PROD.OUTLOOK.COM>'
const BODY = '<p>Hi Gordon,</p><p>The reply as approved.</p><p>Kind regards,<br />Lawal Adams<br />Founder, EventLinqs</p><hr /><div><b>From:</b> Gordon</div>'

type Call = { url: string; method: string; body: unknown }

function fakeGraph(answers: Record<string, () => Response>) {
  const calls: Call[] = []
  const fetchImpl = async (input: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url: input, method: init?.method ?? 'GET', body: init?.body })
    if (input.includes('/oauth2/v2.0/token')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), { status: 200 })
    for (const [key, answer] of Object.entries(answers)) if (input.includes(key)) return answer()
    return new Response('{"error":{"code":"ErrorItemNotFound"}}', { status: 404 })
  }
  return { calls, fetchImpl }
}

const draftAnswer = () =>
  new Response(
    JSON.stringify({
      isDraft: true,
      internetMessageId: MESSAGE_ID,
      body: { content: BODY },
      toRecipients: [{ emailAddress: { address: 'Gordon.Price@atdw.com.au' } }],
      ccRecipients: [{ emailAddress: { address: 'support@atdw.com.au' } }, { emailAddress: { address: 'distribution@atdw.com.au' } }],
      bccRecipients: [],
    }),
    { status: 200 },
  )

const action = (over: Partial<OpsAction> = {}): OpsAction => approvedAction({ providerRef: DRAFT_ID, providerMessageId: MESSAGE_ID, ...over })

beforeEach(() => forgetGraphToken())

describe('the email executor reads the draft as Microsoft holds it now', () => {
  it("hashes the draft's own words (the quoted thread left out) the way the approval did", async () => {
    const g = fakeGraph({ [`/messages/${encodeURIComponent(DRAFT_ID)}?`]: draftAnswer })
    const { readers } = graphEmailExecutor(CFG, { fetchImpl: g.fetchImpl })
    expect(await readers.content(action())).toBe(draftContentHash(BODY))
  })

  it('reads every recipient, To, Cc and Bcc, in lower case', async () => {
    const g = fakeGraph({ [`/messages/${encodeURIComponent(DRAFT_ID)}?`]: draftAnswer })
    const { readers } = graphEmailExecutor(CFG, { fetchImpl: g.fetchImpl })
    expect([...(await readers.audience(action()))].sort()).toEqual(['distribution@atdw.com.au', 'gordon.price@atdw.com.au', 'support@atdw.com.au'])
  })

  it('a draft that is gone is refused, never guessed', async () => {
    const g = fakeGraph({})
    const { readers } = graphEmailExecutor(CFG, { fetchImpl: g.fetchImpl })
    await expect(readers.content(action())).rejects.toBeInstanceOf(ProviderRefused)
  })

  it('a Microsoft outage while reading is a fault that may pass', async () => {
    const g = fakeGraph({ [`/messages/${encodeURIComponent(DRAFT_ID)}?`]: () => new Response('busy', { status: 503 }) })
    const { readers } = graphEmailExecutor(CFG, { fetchImpl: g.fetchImpl })
    await expect(readers.content(action())).rejects.toBeInstanceOf(ProviderUnavailable)
  })
})

describe('the email executor reads Sent Items first, by the message id, and sends the draft as itself', () => {
  it('finds a message already sent, by its own id, in Sent Items', async () => {
    const g = fakeGraph({
      '/mailFolders/SentItems/messages': () => new Response(JSON.stringify({ value: [{ internetMessageId: MESSAGE_ID, sentDateTime: '2026-11-30T01:25:49Z' }] }), { status: 200 }),
    })
    const { provider } = graphEmailExecutor(CFG, { fetchImpl: g.fetchImpl })
    expect(await provider.lookup(action())).toEqual({ providerMessageId: MESSAGE_ID, acceptedAt: '2026-11-30T01:25:49Z' })
    const sentItems = g.calls.find((c) => c.url.includes('/mailFolders/SentItems/messages'))!
    expect(decodeURIComponent(sentItems.url)).toContain(`internetMessageId eq '${MESSAGE_ID}'`)
    expect(sentItems.url).toContain(`/users/${encodeURIComponent('hello@eventlinqs.com')}/`)
  })

  it('a message not in Sent Items is not sent yet', async () => {
    const g = fakeGraph({ '/mailFolders/SentItems/messages': () => new Response(JSON.stringify({ value: [] }), { status: 200 }) })
    const { provider } = graphEmailExecutor(CFG, { fetchImpl: g.fetchImpl })
    expect(await provider.lookup(action())).toBeNull()
  })

  it('sends the draft by its Graph id with no body, and answers with its message id and the time Microsoft accepted it', async () => {
    const g = fakeGraph({ [`/messages/${encodeURIComponent(DRAFT_ID)}/send`]: () => new Response(null, { status: 202 }) })
    const now = new Date('2026-11-30T01:25:48Z')
    const { provider } = graphEmailExecutor(CFG, { fetchImpl: g.fetchImpl, now: () => now })
    expect(await provider.submit(action())).toEqual({ providerMessageId: MESSAGE_ID, acceptedAt: now.toISOString() })
    const send = g.calls.find((c) => c.url.endsWith('/send'))!
    expect(send.method).toBe('POST')
    expect(send.body ?? null).toBeNull()
  })

  it('429 and 5xx may pass; any other answer, or a draft that is gone, is a refusal', async () => {
    for (const [status, kind] of [
      [429, ProviderUnavailable],
      [503, ProviderUnavailable],
      [400, ProviderRefused],
      [404, ProviderRefused],
    ] as const) {
      forgetGraphToken()
      const g = fakeGraph({ [`/messages/${encodeURIComponent(DRAFT_ID)}/send`]: () => new Response('no', { status }) })
      const { provider } = graphEmailExecutor(CFG, { fetchImpl: g.fetchImpl })
      await expect(provider.submit(action()), String(status)).rejects.toBeInstanceOf(kind)
    }
  })

  it('a network fault may pass', async () => {
    const fetchImpl = async (input: string): Promise<Response> => {
      if (input.includes('/oauth2/v2.0/token')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), { status: 200 })
      throw new TypeError('fetch failed')
    }
    const { provider } = graphEmailExecutor(CFG, { fetchImpl })
    await expect(provider.submit(action())).rejects.toBeInstanceOf(ProviderUnavailable)
  })

  it('an action with no message id on record cannot be looked up, so it is refused before any send', async () => {
    const g = fakeGraph({})
    const { provider } = graphEmailExecutor(CFG, { fetchImpl: g.fetchImpl })
    await expect(provider.lookup(action({ providerMessageId: null }))).rejects.toBeInstanceOf(ProviderRefused)
  })
})
