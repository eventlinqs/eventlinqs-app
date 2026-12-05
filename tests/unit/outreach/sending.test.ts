import { beforeEach, describe, expect, test } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { buildOutreachMime, encodeHeaderValue, outreachOneClickUrl } from '@/lib/outreach/mime'
import { forgetGraphToken, graphReadInbox, graphSendMime, graphToken, GraphError, type GraphConfig } from '@/lib/outreach/graph'
import {
  businessHoursApply,
  clearRecordedOutreachMail,
  DEFAULT_SEND_WINDOW,
  inBusinessHours,
  recordedOutreachMail,
  runOutreachSender,
  sendWindowOf,
  sendWindowWords,
  transportForMode,
} from '@/lib/outreach/sender'
import { HELLO_MAILBOX, LAWAL_MAILBOX } from '@/lib/outreach/addresses'
import { UNCHECKED_WORDS } from '@/lib/outreach/send-recheck'

/**
 * THE SENDING PATH (src/lib/outreach/mime.ts, graph.ts, sender.ts). The database's own refusals are proved on TEST in
 * SQL (C:\dev\EVIDENCE\CRM-28OCT\send-GREEN.txt and auto-on-224.txt); these prove what this code does with them.
 */

const TOKEN = '3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b'
const decode = (mime: string) => Buffer.from(mime.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n/g, ''), 'base64').toString('utf8')

describe('the MIME message', () => {
  const base = {
    fromAddress: 'hello@eventlinqs.com',
    fromName: 'Lawal Adams',
    to: 'sam@venue.example',
    subject: "The Brewpub's Saturday live nights, could I ask you something?",
    text: 'Hi Sam,\nYour nights are on EventLinqs.\n\nKind regards,',
    messageId: '<abc@eventlinqs.com>',
    date: new Date('2026-10-29T00:00:00Z'),
    origin: 'https://www.eventlinqs.com.au',
    unsubscribeToken: TOKEN,
  }
  test('carries the one-click pair at the outreach route, our Message-ID, and a base64 text body', () => {
    const mime = buildOutreachMime(base)
    expect(mime).toContain(`List-Unsubscribe: <https://www.eventlinqs.com.au/api/outreach/one-click-unsubscribe/${TOKEN}>\r\n`)
    expect(mime).toContain('List-Unsubscribe-Post: List-Unsubscribe=One-Click\r\n')
    expect(mime).toContain('Message-ID: <abc@eventlinqs.com>\r\n')
    expect(mime).toContain('Content-Type: text/plain; charset=utf-8\r\n')
    expect(decode(mime)).toBe('Hi Sam,\r\nYour nights are on EventLinqs.\r\n\r\nKind regards,')
  })
  test('a follow-up names the message it follows', () => {
    const mime = buildOutreachMime({ ...base, inReplyTo: '<first@eventlinqs.com>', references: ['<first@eventlinqs.com>'] })
    expect(mime).toContain('In-Reply-To: <first@eventlinqs.com>\r\n')
    expect(mime).toContain('References: <first@eventlinqs.com>\r\n')
  })
  test('a header with a line break is refused, never sent', () => {
    expect(() => buildOutreachMime({ ...base, subject: 'Hello\r\nBcc: someone@else.example' })).toThrow('carries a line break')
  })
  test('the one-click address is https only', () => {
    expect(() => outreachOneClickUrl('http://www.eventlinqs.com.au', TOKEN)).toThrow('https')
  })
  test('a subject that is not plain ASCII is encoded', () => {
    expect(encodeHeaderValue('Café nights')).toBe(`=?UTF-8?B?${Buffer.from('Café nights').toString('base64')}?=`)
  })
})

describe('Graph', () => {
  const cfg: GraphConfig = { tenantId: 't', clientId: 'c', clientSecret: 's', mailbox: 'hello@eventlinqs.com' }
  beforeEach(() => forgetGraphToken())

  test('one token request, reused until shortly before it expires', async () => {
    const calls: string[] = []
    const fetchImpl = async (url: string) => {
      calls.push(url)
      return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3599 }), { status: 200 })
    }
    expect(await graphToken(cfg, fetchImpl, 0)).toBe('tok')
    expect(await graphToken(cfg, fetchImpl, 1000)).toBe('tok')
    expect(calls).toEqual(['https://login.microsoftonline.com/t/oauth2/v2.0/token'])
  })
  test('a send is done only on 202', async () => {
    const fetchImpl = async (url: string, init?: RequestInit) =>
      url.includes('/token') ? new Response(JSON.stringify({ access_token: 'tok', expires_in: 3599 })) : new Response(init?.body === 'b64' ? '' : 'bad', { status: init?.body === 'b64' ? 202 : 400 })
    await expect(graphSendMime(cfg, 'b64', fetchImpl)).resolves.toBeUndefined()
    await expect(graphSendMime(cfg, 'other', fetchImpl)).rejects.toBeInstanceOf(GraphError)
  })
  test('the inbox read asks for text bodies and headers, and follows the next page', async () => {
    const seen: { url: string; prefer: string | null }[] = []
    const fetchImpl = async (url: string, init?: RequestInit) => {
      if (url.includes('/token')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3599 }))
      seen.push({ url, prefer: new Headers(init?.headers).get('prefer') })
      const page = seen.length === 1
        ? { value: [{ id: '1', internetMessageId: '<r1@venue>', subject: 'Re: x', receivedDateTime: '2026-10-29T01:00:00Z', from: { emailAddress: { address: 'Sam@Venue.example', name: 'Sam' } }, body: { content: 'Yes please' }, internetMessageHeaders: [{ name: 'In-Reply-To', value: '<abc@eventlinqs.com>' }] }], '@odata.nextLink': 'https://graph.microsoft.com/next' }
        : { value: [] }
      return new Response(JSON.stringify(page))
    }
    const got = await graphReadInbox(cfg, '2026-10-29T00:00:00Z', fetchImpl)
    expect(seen[0].prefer).toBe('outlook.body-content-type="text"')
    expect(seen[0].url).toContain('internetMessageHeaders')
    expect(seen[1].url).toBe('https://graph.microsoft.com/next')
    expect(got).toEqual([{ graphId: '1', internetMessageId: '<r1@venue>', subject: 'Re: x', fromAddress: 'sam@venue.example', fromName: 'Sam', receivedAt: '2026-10-29T01:00:00Z', text: 'Yes please', headers: { 'in-reply-to': '<abc@eventlinqs.com>' }, hasAttachments: false, conversationId: '' }])
  })
})

describe('business hours in the recipient zone', () => {
  // LAW 44 (Lawal, 21 November 2026, 01:16): from 06:00 and out before 09:00 in the recipient's city, never between nine
  // and five; its Monday to Saturday narrowed to Monday to Friday by LAW 55 (Lawal, 28 November 2026, 22:32: "no official
  // communication goes out on weekends"; src/lib/comms/law-55.ts).
  test('Thursday 06:00 and Friday 07:00 in Melbourne are in; Saturday 07:00, a Sunday, 09:00, Thursday 10:00 and 05:59 are refused', () => {
    expect(inBusinessHours(new Date('2026-10-28T19:00:00Z'), 'Australia/Melbourne')).toBe(true)
    expect(inBusinessHours(new Date('2026-10-29T20:00:00Z'), 'Australia/Melbourne')).toBe(true)
    expect(inBusinessHours(new Date('2026-10-30T20:00:00Z'), 'Australia/Melbourne')).toBe(false)
    expect(inBusinessHours(new Date('2026-10-31T20:00:00Z'), 'Australia/Melbourne')).toBe(false)
    expect(inBusinessHours(new Date('2026-10-29T22:00:00Z'), 'Australia/Melbourne')).toBe(false)
    expect(inBusinessHours(new Date('2026-10-28T23:00:00Z'), 'Australia/Melbourne')).toBe(false)
    expect(inBusinessHours(new Date('2026-10-29T18:59:00Z'), 'Australia/Melbourne')).toBe(false)
  })
  test('the stored window is read, a weekend day in it is never a sending day, and a malformed one is never guessed at', () => {
    const thursdays = sendWindowOf({ send_days: [4], send_from_minute: 360, send_until_minute: 540 })
    expect(inBusinessHours(new Date('2026-10-28T20:00:00Z'), 'Australia/Melbourne', thursdays)).toBe(true)
    expect(inBusinessHours(new Date('2026-10-29T20:00:00Z'), 'Australia/Melbourne', thursdays)).toBe(false)
    // Production's stored days were Monday to Saturday (outreach_sender.send_days, read 5 December 2026): Saturday is dropped.
    const stored = sendWindowOf({ send_days: [1, 2, 3, 4, 5, 6], send_from_minute: 360, send_until_minute: 540 })
    expect(stored.days).toEqual([1, 2, 3, 4, 5])
    expect(inBusinessHours(new Date('2026-10-30T20:00:00Z'), 'Australia/Melbourne', stored)).toBe(false)
    expect(sendWindowOf({ send_days: [6, 7], send_from_minute: 360, send_until_minute: 540 })).toEqual(DEFAULT_SEND_WINDOW)
    expect(sendWindowOf(null)).toEqual(DEFAULT_SEND_WINDOW)
    expect(sendWindowOf({ send_days: [], send_from_minute: 360, send_until_minute: 540 })).toEqual(DEFAULT_SEND_WINDOW)
    expect(sendWindowOf({ send_days: [1, 8], send_from_minute: 360, send_until_minute: 540 })).toEqual(DEFAULT_SEND_WINDOW)
    expect(sendWindowOf({ send_days: [5], send_from_minute: 540, send_until_minute: 360 })).toEqual(DEFAULT_SEND_WINDOW)
    expect(DEFAULT_SEND_WINDOW).toEqual({ days: [1, 2, 3, 4, 5], fromMinute: 360, untilMinute: 540 })
    expect(sendWindowWords(DEFAULT_SEND_WINDOW)).toBe('Monday to Friday, 06:00 to 09:00')
    expect(sendWindowWords(stored)).toBe('Monday to Friday, 06:00 to 09:00')
  })
  test('the same instant read in Perth is three hours earlier: 07:00 in Melbourne is 04:00 there, outside', () => {
    expect(inBusinessHours(new Date('2026-10-28T20:00:00Z'), 'Australia/Melbourne')).toBe(true)
    expect(inBusinessHours(new Date('2026-10-28T20:00:00Z'), 'Australia/Perth')).toBe(false)
  })
})

describe('the transport a mode allows', () => {
  test('hold has none; live without credentials has none', () => {
    expect(transportForMode('hold', 'eventlinqs.com', null)).toBeNull()
    expect(transportForMode('live', 'eventlinqs.com', null)).toBeNull()
  })
  test('test mode refuses any address outside the test domain', async () => {
    const t = transportForMode('test', 'eventlinqs.com', null)!
    await expect(t.send({ to: 'sam@venue.example', base64Mime: 'x', messageId: '<a@b>' })).rejects.toThrow('test mode reaches only @eventlinqs.com')
  })
})

/** A stand-in for the service client: every call is answered by the test's own table of answers. */
type Call = { table: string; op: string; payload?: unknown; filters: [string, unknown][] }
function fakeDb(answer: (call: Call, shape: 'many' | 'one') => { data: unknown; error: { message: string } | null }) {
  const calls: Call[] = []
  const builder = (call: Call) => {
    const b: Record<string, unknown> = {}
    for (const m of ['select', 'order', 'limit', 'range']) b[m] = () => b
    for (const m of ['eq', 'lte', 'neq', 'in', 'gte', 'ilike', 'is']) b[m] = (col: string, val: unknown) => (call.filters.push([`${m}:${col}`, val]), b)
    b.not = (col: string, _op: string, val: unknown) => (call.filters.push([`not:${col}`, val]), b)
    b.single = async () => answer(call, 'one')
    b.maybeSingle = async () => answer(call, 'one')
    // A read of many rows answers a list, as PostgREST does, whatever row the test's table names.
    b.then = (resolve: (v: unknown) => unknown) => {
      const r = answer(call, 'many')
      return resolve(r.data !== null && typeof r.data === 'object' && !Array.isArray(r.data) ? { ...r, data: [r.data] } : r)
    }
    return b
  }
  const db = {
    from: (table: string) => ({
      select: () => { const call = { table, op: 'select', filters: [] }; calls.push(call); return builder(call) },
      update: (payload: unknown) => { const call = { table, op: 'update', payload, filters: [] }; calls.push(call); return builder(call) },
      upsert: (payload: unknown) => { const call = { table, op: 'upsert', payload, filters: [] }; calls.push(call); return builder(call) },
    }),
    rpc: async (name: string) => { calls.push({ table: `rpc:${name}`, op: 'rpc', filters: [] }); return answer({ table: `rpc:${name}`, op: 'rpc', filters: [] }, 'one') },
  }
  return { db: db as unknown as SupabaseClient<Database>, calls }
}

// Inside law 44's window (Monday to Friday under LAW 55, 06:00 to before 09:00 in the recipient's city): Thursday 07:00, Melbourne.
const THURSDAY_7_MELBOURNE = new Date('2026-10-28T20:00:00Z')
const QUEUED = [
  { id: 'q-ok', comms_category: 'PERM', contact_id: 'c-ok', subject: 'Your nights', body: 'Hi Sam,\nEventLinqs.', in_reply_to: null },
  { id: 'q-refused', comms_category: 'PERM', contact_id: 'c-ok', subject: 'Your nights', body: 'Hi Jo,\nEventLinqs.', in_reply_to: null },
]

/** The conversation the sender reads (sender.ts readConversation): our messages sent, theirs received, and their mailboxes. */
type Conversation = {
  ours?: { id: string; internet_message_id: string; sent_at: string; comms_category: string | null; purpose: string; provider: string | null }[]
  theirs?: { source_message_id: string; received_at: string; touch_id: string | null }[]
  mailboxes?: { internet_message_id: string; mailbox: string }[]
  /** Messages of ours on record only by their mailbox row (sent by hand), by the contact. */
  hand?: { internet_message_id: string; mailbox: string; message_at: string }[]
}
function standardDb(
  mode: string,
  opts: { refuse?: string[]; address?: string; queued?: unknown[]; conversation?: Conversation; receivedAt?: string; stated?: string; stopped?: string[]; wroteFrom?: string; sendDays?: number[]; pageUrl?: string; website?: string; organisationReplies?: { contact_id: string; received_at: string; outcome?: string }[]; checkedBy?: string | null } = {},
) {
  return fakeDb((call, shape) => {
    const has = (k: string, v?: unknown) => call.filters.some(([fk, fv]) => fk === k && (v === undefined || fv === v))
    // THE ORGANISATION'S REPLIES, read by the organiser's contacts (in) by the one first letter rule and the contact policy.
    if (opts.organisationReplies && call.table === 'outreach_replies' && call.op === 'select' && has('in:contact_id')) return { data: opts.organisationReplies, error: null }
    // THE CONVERSATION: read by the contact (eq), where the contact policy reads by organiser (in).
    if (call.table === 'outreach_touches' && call.op === 'select' && has('eq:state', 'sent') && has('eq:contact_id')) return { data: opts.conversation?.ours ?? [], error: null }
    if (call.table === 'outreach_replies' && call.op === 'select' && has('eq:contact_id')) return { data: opts.conversation?.theirs ?? [], error: null }
    // The message an answer answers, by its id: when it arrived.
    if (call.table === 'outreach_replies' && call.op === 'select' && has('eq:source_message_id')) return { data: opts.receivedAt ? { received_at: opts.receivedAt } : null, error: null }
    if (call.table === 'outreach_message_mailboxes' && call.op === 'select') {
      // The message an answer answers, by its id: who it came from.
      if (has('eq:internet_message_id')) return { data: opts.wroteFrom ? { counterpart_address: opts.wroteFrom, direction: 'received' } : null, error: null }
      if (has('eq:contact_id')) return { data: opts.conversation?.hand ?? [], error: null }
      return { data: opts.conversation?.mailboxes ?? [], error: null }
    }
    if (call.table === 'outreach_message_mailboxes' && call.op === 'upsert') return { data: null, error: null }
    if (call.table === 'outreach_unsubscribes' && has('eq:email')) return { data: (opts.stopped ?? []).filter((e) => has('eq:email', e)).map((email) => ({ email })), error: null }
    if (call.table === 'outreach_sender')
      return { data: { mode, from_address: 'hello@eventlinqs.com', test_domain: 'eventlinqs.com', ...(opts.sendDays ? { send_days: opts.sendDays, send_from_minute: 360, send_until_minute: 540 } : {}) }, error: null }
    if (call.table === 'rpc:outreach_close_stuck_sends') return { data: 0, error: null }
    if (call.table === 'outreach_touches' && call.op === 'select' && call.filters.some(([k, v]) => k === 'eq:state' && v === 'queued')) return { data: opts.queued ?? QUEUED, error: null }
    if (call.table === 'outreach_touches' && call.op === 'select') return { data: [], error: null }
    if (call.table === 'organiser_contacts' && call.op === 'select')
      return {
        data: {
          id: 'c-ok',
          organiser_id: 'o1',
          address: opts.address ?? 'sam@eventlinqs.com',
          unsubscribe_token: TOKEN,
          basis: 'conspicuous_publication',
          stated_address: opts.stated ?? null,
          published_on_url: opts.pageUrl ?? null,
          // Who cleared the address on its page: the engine, unless a case says otherwise (Lawal's 19:42 (1)).
          page_checked_by: opts.checkedBy === undefined ? 'engine' : opts.checkedBy,
          organisers: { website_url: opts.website ?? null },
        },
        error: null,
      }
    if (call.table === 'organiser_contacts' && call.op === 'update') return { data: null, error: null }
    if (call.table === 'organiser_venues') return { data: [], error: null }
    // The contact policy's reads (src/lib/outreach/contact-policy.ts): an organiser with no account, nothing heard back,
    // no address suppressed, nothing bounced.
    if (call.table === 'organisations') return { data: [], error: null }
    if (call.table === 'organisers') return shape === 'many' ? { data: [], error: null } : { data: { organisation_id: null }, error: null }
    if (['outreach_replies', 'outreach_unsubscribes', 'outreach_delivery_events'].includes(call.table)) return { data: [], error: null }
    if (call.table === 'outreach_touches' && call.op === 'update') {
      const id = call.filters.find(([k]) => k === 'eq:id')?.[1] as string
      const to = (call.payload as { state: string }).state
      if (to === 'sending' && opts.refuse?.includes(id)) return { data: null, error: { message: 'refused: the play has sent its 20 for today.' } }
      return { data: { id }, error: null }
    }
    return { data: null, error: { message: `unexpected ${call.op} on ${call.table}` } }
  })
}

describe('the run', () => {
  beforeEach(() => clearRecordedOutreachMail())

  test('on hold nothing is claimed and nothing leaves', async () => {
    const { db, calls } = standardDb('hold')
    const r = await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(r.note).toBe('the sender is on hold: nothing is claimed')
    expect(calls.some((c) => c.op === 'update')).toBe(false)
  })

  test('a claim the database refuses stays queued and is reported in its words; the other is sent with our Message-ID', async () => {
    const { db, calls } = standardDb('test', { refuse: ['q-refused'] })
    const r = await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(r.sent).toEqual(['q-ok'])
    expect(r.refused).toEqual([{ id: 'q-refused', reason: 'the play has sent its 20 for today.' }])
    const sentUpdate = calls.find((c) => c.op === 'update' && (c.payload as { state: string }).state === 'sent')
    const mail = recordedOutreachMail()
    expect(mail).toHaveLength(1)
    expect((sentUpdate?.payload as { internet_message_id: string }).internet_message_id).toBe(mail[0].messageId)
    expect(sentUpdate?.filters).toContainEqual(['eq:state', 'sending'])
  })

  test('test mode fails a message to an outside address, and the row says why', async () => {
    const { db, calls } = standardDb('test', { address: 'sam@venue.example' })
    const r = await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(r.sent).toEqual([])
    expect(r.failed[0].reason).toContain('test mode reaches only @eventlinqs.com')
    expect(calls.some((c) => c.op === 'update' && (c.payload as { state: string }).state === 'failed')).toBe(true)
    expect(recordedOutreachMail()).toHaveLength(0)
  })

  test('on a Sunday nothing is claimed for an organiser (07:00 on Sunday in Melbourne)', async () => {
    const { db, calls } = standardDb('test', { address: 'sam@venue.example' })
    const r = await runOutreachSender(db, { now: new Date('2026-10-31T20:00:00Z'), origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(r.outsideHours).toBe(2)
    expect(calls.some((c) => c.op === 'update')).toBe(false)
  })

  // The PM's 00:10 of 21 November 2026, item 2 (Lawal's 'start now'): business hours protect a recipient; our own test
  // mailbox is not one, so a letter to an address on the sender's own test domain goes at any hour.
  test('our own test mailbox is sent outside business hours; an organiser never is', async () => {
    const { db } = standardDb('test')
    const r = await runOutreachSender(db, { now: new Date('2026-10-31T20:00:00Z'), origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(r.outsideHours).toBe(0)
    expect(r.sent.length).toBeGreaterThan(0)
    expect(businessHoursApply('sam@eventlinqs.com', 'eventlinqs.com')).toBe(false)
    expect(businessHoursApply('SAM@EventLinqs.com', 'eventlinqs.com')).toBe(false)
    expect(businessHoursApply('sam@venue.example', 'eventlinqs.com')).toBe(true)
    expect(businessHoursApply('sam@eventlinqs.com.evil.example', 'eventlinqs.com')).toBe(true)
    expect(businessHoursApply(null, 'eventlinqs.com')).toBe(true)
    expect(businessHoursApply('sam@eventlinqs.com', null)).toBe(true)
  })

  // LAW 42 (Lawal, 20 November 2026, 23:58): a letter whose slot fell on a missed day is never sent as that day's.
  test('a letter from a missed day is re planned from today; one whose words name a time is held for a redraft', async () => {
    const yesterday = '2026-10-27T20:00:00Z' // Wednesday 28 October, 07:00 in Melbourne; the run is Thursday the 29th
    const { db, calls } = standardDb('test', {
      queued: [
        { ...QUEUED[0], scheduled_for: yesterday },
        { ...QUEUED[1], id: 'q-dated', body: 'Hi Jo,\nYour night on Saturday is on our guide. EventLinqs.', scheduled_for: yesterday },
      ],
    })
    const r = await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    const updates = calls.filter((c) => c.op === 'update' && c.table === 'outreach_touches')
    const ofRow = (id: string) => updates.filter((c) => c.filters.some(([k, v]) => k === 'eq:id' && v === id)).map((c) => c.payload as Record<string, unknown>)
    expect(ofRow('q-ok')[0]).toEqual({ scheduled_for: THURSDAY_7_MELBOURNE.toISOString() })
    expect(ofRow('q-dated')[0]).toMatchObject({ state: 'held' })
    expect(String((ofRow('q-dated')[0].held_because as string[])[0])).toContain("its words name a time ('Saturday')")
    expect(ofRow('q-dated').some((p) => p.state === 'sending' || p.state === 'sent')).toBe(false)
    expect(r.replanned).toHaveLength(2)
  })

  // LAW 33 (a), the PM's 00:50 of 21 November 2026, item 1: the run itself, not only the table, sends an acquisition
  // letter from lawal@ and a permission request from hello@, whatever outreach_sender.from_address reads.
  test('an acquisition letter leaves the run from lawal@, a permission request from hello@', async () => {
    const { db } = standardDb('test', { queued: [{ ...QUEUED[0], comms_category: 'ACQ' }, { ...QUEUED[1], comms_category: 'PERM' }] })
    await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    const mail = recordedOutreachMail()
    expect(mail.map((m) => m.from)).toEqual([LAWAL_MAILBOX, HELLO_MAILBOX])
  })

  // The PM's 07:03 of 25 November 2026, item 1: a reply goes from the address they wrote to, the mailbox of the letter
  // it answers, whatever its own template's category names (reply_existing_ticketing is TKT, hello@).
  const OUR_ACQ = { id: 't-answered', internet_message_id: '<ours-1@eventlinqs.com>', sent_at: '2026-11-19T20:15:19Z', comms_category: 'ACQ', purpose: 'cadence', provider: 'graph' }
  const THEIRS = { source_message_id: '<theirs@eventlinqs.com>', received_at: '2026-11-20T22:02:00Z', touch_id: 't-answered' }
  // When the message an answer answers arrived, as the sender reads it for the answer's floor: two hours before the run.
  const RECEIVED = '2026-10-28T18:00:00Z'
  test('a reply to our acquisition letter leaves from lawal@, the address they wrote to; with no conversation, its own address', async () => {
    const reply = { ...QUEUED[0], id: 'q-reply', purpose: 'reply', comms_category: 'TKT', in_reply_to: '<theirs@eventlinqs.com>' }
    const { db } = standardDb('test', { queued: [reply], conversation: { ours: [OUR_ACQ], theirs: [THEIRS] }, receivedAt: RECEIVED })
    await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(recordedOutreachMail().map((m) => m.from)).toEqual([LAWAL_MAILBOX])
    clearRecordedOutreachMail()
    const unread = standardDb('test', { queued: [reply], receivedAt: RECEIVED })
    await runOutreachSender(unread.db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(recordedOutreachMail().map((m) => m.from)).toEqual([HELLO_MAILBOX])
  })

  // Festival Indonesia (the PM's 09:39 of 25 November 2026): their reply answers our letter of 18 November, sent before
  // each message type had its own address (#309, 19 November 19:24), when every letter left from hello@.
  test('a reply to a letter sent before the addresses split goes from hello@, whatever that letter is classed now', async () => {
    const reply = { ...QUEUED[0], id: 'q-old', purpose: 'reply', comms_category: 'ACQ', in_reply_to: '<theirs@eventlinqs.com>' }
    const { db } = standardDb('test', { queued: [reply], conversation: { ours: [{ ...OUR_ACQ, sent_at: '2026-11-18T05:21:00Z' }], theirs: [THEIRS] }, receivedAt: RECEIVED })
    await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(recordedOutreachMail().map((m) => m.from)).toEqual([HELLO_MAILBOX])
  })

  // ONE CHANNEL PER CONVERSATION (Lawal, 25 November 2026, 14:41 and 14:43; the PM's 14:43, item 4): Stage 29 Studios
  // wrote to lawal@, our answer went from hello@ by hand (recorded from hello@'s Sent Items), so her conversation lives
  // on hello@: even our acquisition follow up, whose category names lawal@, goes from hello@, in her thread.
  test('the same address is kept: an acquisition letter to a conversation on hello@ goes from hello@, threaded to its newest message', async () => {
    const letter = { ...QUEUED[0], id: 'q-acq', purpose: 'relationship', comms_category: 'ACQ' }
    const answer = { id: 't-answer', internet_message_id: '<answer@outlook>', sent_at: '2026-11-24T20:01:16Z', comms_category: null, purpose: 'reply', provider: 'by_hand' }
    const { db, calls } = standardDb('test', {
      queued: [letter],
      conversation: { ours: [OUR_ACQ, answer], theirs: [THEIRS], mailboxes: [{ internet_message_id: '<answer@outlook>', mailbox: HELLO_MAILBOX }] },
    })
    await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    const mail = recordedOutreachMail()
    expect(mail.map((m) => m.from)).toEqual([HELLO_MAILBOX])
    const headers = Buffer.from(mail[0].base64Mime, 'base64').toString('utf8').split('\r\n\r\n')[0]
    expect(headers).toMatch(/In-Reply-To: <answer@outlook>/)
    expect(headers).toMatch(/References: .*<ours-1@eventlinqs\.com>.*<theirs@eventlinqs\.com>.*<answer@outlook>/)
    // Its mailbox is recorded, so the next message keeps to it.
    expect(calls.find((c) => c.op === 'upsert')?.payload).toMatchObject({ internet_message_id: mail[0].messageId, mailbox: HELLO_MAILBOX, direction: 'sent' })
  })

  test('the same address is kept: a permission letter to a conversation on lawal@ goes from lawal@', async () => {
    const letter = { ...QUEUED[0], id: 'q-perm', comms_category: 'PERM' }
    const { db } = standardDb('test', { queued: [letter], conversation: { theirs: [THEIRS], mailboxes: [{ internet_message_id: THEIRS.source_message_id, mailbox: LAWAL_MAILBOX }] } })
    await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(recordedOutreachMail().map((m) => m.from)).toEqual([LAWAL_MAILBOX])
  })

  // Lawal's 14:43, item 2: the only change of channel is theirs; an address they stated is written to from then on.
  test('a stated address is written to; one that asked to stop is never written to', async () => {
    const { db } = standardDb('test', { queued: [QUEUED[0]], stated: 'bookings@eventlinqs.com' })
    await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(recordedOutreachMail().map((m) => m.to)).toEqual(['bookings@eventlinqs.com'])
    clearRecordedOutreachMail()
    const stopped = standardDb('test', { queued: [QUEUED[0]], stated: 'bookings@eventlinqs.com', stopped: ['bookings@eventlinqs.com'] })
    const r = await runOutreachSender(stopped.db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(recordedOutreachMail()).toHaveLength(0)
    expect(r.refused[0].reason).toMatch(/their stated address bookings@eventlinqs\.com asked to stop/)
  })

  // THE PM'S 16:28: an answer goes to the address they wrote from (someone of the organisation writing from another
  // address in the thread), never once it asked to stop; and a message of ours sent by hand, on record only by its
  // mailbox row, is part of the conversation.
  test('an answer goes to the address they wrote from; never once it asked to stop', async () => {
    const reply = { ...QUEUED[0], id: 'q-shared', purpose: 'reply', comms_category: 'TKT', in_reply_to: '<theirs@eventlinqs.com>' }
    const { db } = standardDb('test', { queued: [reply], receivedAt: RECEIVED, wroteFrom: 'shared@eventlinqs.com' })
    await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(recordedOutreachMail().map((m) => m.to)).toEqual(['shared@eventlinqs.com'])
    clearRecordedOutreachMail()
    const stopped = standardDb('test', { queued: [reply], receivedAt: RECEIVED, wroteFrom: 'shared@eventlinqs.com', stopped: ['shared@eventlinqs.com'] })
    const r = await runOutreachSender(stopped.db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(recordedOutreachMail()).toHaveLength(0)
    expect(r.refused[0].reason).toMatch(/the address they wrote from shared@eventlinqs\.com asked to stop/)
  })

  test('a message of ours sent by hand, on record only by its mailbox row, keeps the conversation on its mailbox', async () => {
    const letter = { ...QUEUED[0], id: 'q-acq-2', purpose: 'relationship', comms_category: 'ACQ' }
    const { db } = standardDb('test', {
      queued: [letter],
      conversation: { ours: [OUR_ACQ], theirs: [THEIRS], hand: [{ internet_message_id: '<hand@outlook>', mailbox: HELLO_MAILBOX, message_at: '2026-11-24T20:01:16Z' }] },
    })
    await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    const mail = recordedOutreachMail()
    expect(mail.map((m) => m.from)).toEqual([HELLO_MAILBOX])
    expect(Buffer.from(mail[0].base64Mime, 'base64').toString('utf8').split('\r\n\r\n')[0]).toMatch(/In-Reply-To: <hand@outlook>/)
  })

  // HOW FAST WE ANSWER (Lawal, 25 November 2026, 15:14 and 15:16): never under 50 minutes; inside 07:00 to 21:00, so an
  // answer goes on a Saturday morning, when no letter does; on a Sunday LAW 55 holds it (the test below).
  test('an answer not yet 50 minutes old waits for a later run; at 50 minutes it goes', async () => {
    const reply = { ...QUEUED[0], id: 'q-young', purpose: 'reply', comms_category: 'TKT', in_reply_to: '<theirs@eventlinqs.com>', outreach_templates: { key: 'reply_cost' } }
    const young = standardDb('test', { queued: [reply], address: 'sam@venue.example', receivedAt: new Date(THURSDAY_7_MELBOURNE.getTime() - 30 * 60_000).toISOString() })
    const r = await runOutreachSender(young.db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(r.tooSoon).toBe(1)
    expect(young.calls.some((c) => c.op === 'update')).toBe(false)
    // At 50 minutes it passes the floor and reaches the transport (test mode refuses an outside address, and says so).
    const old = standardDb('test', { queued: [reply], address: 'sam@venue.example', receivedAt: new Date(THURSDAY_7_MELBOURNE.getTime() - 50 * 60_000).toISOString() })
    const s2 = await runOutreachSender(old.db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(s2.tooSoon ?? 0).toBe(0)
    expect(s2.failed.map((f) => f.id)).toEqual(['q-young'])
  })

  // LAW 55 (Lawal, 28 November 2026, 22:32 and 22:35: "unless very important or inquiries are responded to on Saturdays",
  // "never on Sunday"), newer than the answering hours of 25 November, governs the weekend (LAW 56): an answer to an
  // enquiry goes on a Saturday inside its hours, never on a Sunday; the confirmations the law asks for (a stop, a take
  // down, a withdrawal: ./answer-timing.ts ACT_NOW_KEYS) go any day (LAW 55 (f)).
  test('on a Sunday at 19:00 in Melbourne an answer waits for Monday and nothing is written; a stop confirmation goes', async () => {
    const sunday = new Date('2026-11-01T08:00:00Z')
    const reply = { ...QUEUED[0], id: 'q-sunday', purpose: 'reply', comms_category: 'TKT', in_reply_to: '<theirs@eventlinqs.com>' }
    const letter = { ...QUEUED[1], id: 'q-letter' }
    const held = standardDb('test', { queued: [reply, letter], address: 'sam@venue.example', receivedAt: '2026-11-01T06:00:00Z' })
    const r = await runOutreachSender(held.db, { now: sunday, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(r.outsideHours).toBe(2)
    expect(r.failed).toEqual([])
    expect(r.weekendHold).toBe('law 55: no official mail at the weekend; it may go from Monday 2 November 2026, 06:00 in Melbourne; the letter stays queued')
    expect(held.calls.some((c) => c.op === 'update')).toBe(false)
    const stop = { ...reply, id: 'q-stop', outreach_templates: { key: 'reply_stop' } }
    const goes = standardDb('test', { queued: [stop], address: 'sam@venue.example', receivedAt: '2026-11-01T06:00:00Z' })
    const s = await runOutreachSender(goes.db, { now: sunday, origin: 'https://www.eventlinqs.com.au', graph: null })
    // The confirmation passed LAW 55 and reached the transport (test mode refuses an outside address, and says so).
    expect(s.failed.map((f) => f.id)).toEqual(['q-stop'])
  })

  test('on a Saturday at 07:00 in Melbourne, with the stored days Monday to Saturday, a letter waits and an answer goes', async () => {
    const saturday = new Date('2026-10-30T20:00:00Z')
    const reply = { ...QUEUED[0], id: 'q-answer', purpose: 'reply', comms_category: 'TKT', in_reply_to: '<theirs@eventlinqs.com>' }
    const letter = { ...QUEUED[1], id: 'q-letter' }
    const { db, calls } = standardDb('test', { queued: [letter, reply], address: 'sam@venue.example', receivedAt: '2026-10-30T18:00:00Z', sendDays: [1, 2, 3, 4, 5, 6] })
    const r = await runOutreachSender(db, { now: saturday, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(r.outsideHours).toBe(1)
    expect(r.weekendHold).toBe('law 55: no official mail at the weekend; it may go from Monday 2 November 2026, 06:00 in Melbourne; the letter stays queued')
    // Only the answer reached the transport; the letter was never claimed.
    expect(r.failed.map((f) => f.id)).toEqual(['q-answer'])
    expect(calls.some((c) => c.op === 'update' && c.filters.some(([k, v]) => k === 'eq:id' && v === 'q-letter'))).toBe(false)
  })

  test('to our own test mailbox the weekend does not apply: it is not a recipient', async () => {
    const saturday = new Date('2026-10-30T20:00:00Z')
    const { db } = standardDb('test', { queued: [{ ...QUEUED[0], id: 'q-own' }], address: 'sam@eventlinqs.com', sendDays: [1, 2, 3, 4, 5, 6] })
    const r = await runOutreachSender(db, { now: saturday, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(r.sent).toEqual(['q-own'])
    expect(r.weekendHold).toBeUndefined()
  })

  test("a letter slotted earlier today, or with no slot, is today's and is not re planned", async () => {
    const { db } = standardDb('test', { queued: [{ ...QUEUED[0], scheduled_for: '2026-10-28T19:30:00Z' }, { ...QUEUED[1] }] })
    const r = await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(r.replanned ?? []).toEqual([])
  })
})

/*
 * ONE LETTER A RUN (the PM's 08:20 of 18 November 2026): the letters go 15 minutes apart, one each run of the outreach cron
 * (vercel.json, every 15 minutes), never all at once; ten minutes apart would need the cron changed, which is Lawal's
 * (law 20). The sender claimed up to 25 a run.
 */
describe('one letter a run', () => {
  test('the sender claims one queued letter a run, and claims by that one number', async () => {
    const { SEND_BATCH } = await import('@/lib/outreach/sender')
    expect(SEND_BATCH).toBe(1)
    const { readFileSync } = await import('node:fs')
    const src = readFileSync('src/lib/outreach/sender.ts', 'utf8')
    expect(src).toMatch(/\.limit\(SEND_BATCH\)/)
    expect(src).not.toMatch(/const BATCH = /)
  })
})

/*
 * ONE SEND PATH, NO DOUBLES (the PM's 09:15 of 18 November 2026, item 2): the 14 letters wait as drafts in hello@'s
 * Outlook for Lawal's review, and the play sends them on his go. If he sends one himself, the sync records it from
 * hello@'s Sent Items (src/lib/outreach/sent-sync.ts) as a sent touch, and the engine never writes that recipient a
 * first letter again. The run read Sent Items AFTER the sender (route.ts), so a draft he sent between runs could go
 * twice; and the sender never asked whether the contact was already written.
 */
describe('one send path, no doubles', () => {
  beforeEach(() => clearRecordedOutreachMail())

  test('a first letter to a contact already written (Lawal sent the draft himself) is voided, never sent', async () => {
    const queued = [{ id: 'q-first', comms_category: 'PERM', contact_id: 'c-lawal', subject: 'Helping more people find your night', body: 'Hi Sam,\nEventLinqs.', in_reply_to: null, outreach_templates: { key: 'segment_a_first' } }]
    const { db, calls } = fakeDb((call) => {
      if (call.table === 'outreach_sender') return { data: { mode: 'test', from_address: 'hello@eventlinqs.com', test_domain: 'eventlinqs.com' }, error: null }
      if (call.table === 'rpc:outreach_close_stuck_sends') return { data: 0, error: null }
      if (call.table === 'outreach_touches' && call.op === 'select' && call.filters.some(([k, v]) => k === 'eq:state' && v === 'queued')) return { data: queued, error: null }
      // The sync recorded his own message from hello@'s Sent Items as a sent touch for the same contact.
      if (call.table === 'outreach_touches' && call.op === 'select' && call.filters.some(([k, v]) => k === 'eq:state' && v === 'sent')) return { data: [{ id: 'his-own', sent_at: '2026-11-18T23:05:00Z' }], error: null }
      if (call.table === 'outreach_touches' && call.op === 'select') return { data: [], error: null }
      if (call.table === 'organiser_contacts' && call.op === 'select') return { data: { organiser_id: 'o1', address: 'sam@eventlinqs.com', unsubscribe_token: TOKEN }, error: null }
      if (call.table === 'organiser_venues') return { data: [], error: null }
      if (call.table === 'outreach_touches' && call.op === 'update') return { data: { id: 'q-first' }, error: null }
      return { data: null, error: { message: `unexpected ${call.op} on ${call.table}` } }
    })
    const r = await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(r.sent).toEqual([])
    expect(recordedOutreachMail()).toHaveLength(0)
    const voided = calls.find((c) => c.op === 'update' && (c.payload as { state: string }).state === 'void')
    expect((voided?.payload as { void_reason: string }).void_reason).toMatch(/already written/)
    expect(calls.some((c) => c.op === 'update' && (c.payload as { state: string }).state === 'sending')).toBe(false)
  })

  test('the run reads hello@ Sent Items before it sends anything', async () => {
    const { readFileSync } = await import('node:fs')
    const route = readFileSync('src/app/api/cron/outreach-run/route.ts', 'utf8')
    expect(route.indexOf('await syncSentItems(')).toBeGreaterThan(-1)
    expect(route.indexOf('await syncSentItems(')).toBeLessThan(route.indexOf('await runOutreachSender('))
  })
})

/*
 * ITS WORDS, READ AGAIN AT SEND TIME (the PM's 20:40 of 19 November 2026, item 2): a letter carrying the founder sentence
 * went at 9.30 am that day. Every queued message passes the voice gate's word rules at the one send path.
 */
describe('its words, read again at send time', () => {
  beforeEach(() => clearRecordedOutreachMail())
  const SENTENCE = "I'm Lawal Adams, and I'm building EventLinqs, a new Australian platform that builds a community around every event it lists."
  test('a queued letter carrying the founder sentence is voided with why and never sent; the clean one goes', async () => {
    const queued = [{ ...QUEUED[0], id: 'q-v1', body: `Hi Sam,\n${SENTENCE}\nEventLinqs.` }, { ...QUEUED[0], id: 'q-clean' }]
    const { db, calls } = standardDb('test', { queued })
    const r = await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(r.sent).toEqual(['q-clean'])
    expect(r.refused.map((x) => x.id)).toEqual(['q-v1'])
    expect(r.refused[0].reason).toMatch(/founder sentence/)
    const voided = calls.find((c) => c.op === 'update' && (c.payload as { state: string }).state === 'void')
    expect(voided?.filters).toContainEqual(['eq:id', 'q-v1'])
    expect(voided?.filters).toContainEqual(['eq:state', 'queued'])
    expect(recordedOutreachMail()).toHaveLength(1)
  })
  test('the drill: the same letter without it is sent', async () => {
    const { db } = standardDb('test', { queued: [{ ...QUEUED[0], id: 'q-v2' }] })
    const r = await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(r.sent).toEqual(['q-v2'])
    expect(r.refused).toEqual([])
  })
})

// THE PAGE, READ AGAIN AT THE MINUTE IT WOULD LEAVE (the organiser acquisition order of 5 December 2026, A1;
// src/lib/outreach/send-recheck.ts): on a live send to an outside address, an unasked letter goes only while the page its
// address was cleared on still carries the basis. Live mode through a stand in Graph; the page through a stand in fetcher.
describe('the page read again at send (A1)', () => {
  const cfg: GraphConfig = { tenantId: 't', clientId: 'c', clientSecret: 's', mailbox: 'hello@eventlinqs.com' }
  const PAGE = 'https://venue.example/contact'
  const ROBOTS = 'https://venue.example/robots.txt'
  const ALLOW = { status: 200, body: 'User-agent: *\nAllow: /' }
  beforeEach(() => forgetGraphToken())
  const graphOf = (sent: string[]) => async (url: string, init?: RequestInit) => {
    if (url.includes('/token')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3599 }))
    sent.push(String(init?.body ?? ''))
    return new Response('', { status: 202 })
  }
  const pagesOf = (pages: Record<string, { status: number; body: string } | 'no answer'>, asked: string[]) =>
    (async (url: string) => {
      asked.push(url)
      const p = pages[url]
      if (!p || p === 'no answer') throw new Error('no answer')
      return { status: p.status, text: async () => p.body }
    }) as never
  const live = (pages: Record<string, { status: number; body: string } | 'no answer'>, opts: { receivedAt?: string; queued?: unknown[]; checkedBy?: string | null } = {}) => {
    const { db, calls } = standardDb('live', { queued: [QUEUED[0]], address: 'sam@venue.example', pageUrl: PAGE, website: 'https://venue.example', ...opts })
    const sent: string[] = []
    const asked: string[] = []
    const run = () =>
      runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: cfg, fetchImpl: graphOf(sent), pageFetcher: pagesOf(pages, asked), pagePauseMs: 0 })
    return { calls, sent, asked, run }
  }

  test('the page still publishes the address with no statement against messages: the letter goes', async () => {
    const t = live({ [ROBOTS]: ALLOW, [PAGE]: { status: 200, body: '<p>Bookings: sam@venue.example</p>' } })
    const r = await t.run()
    expect(t.asked).toEqual([ROBOTS, PAGE])
    expect(r.sent).toEqual(['q-ok'])
    expect(t.sent).toHaveLength(1)
  })

  test('the page now says "no unsolicited emails": the letter is voided with the words quoted, the address unticked, nothing sent', async () => {
    const t = live({ [ROBOTS]: ALLOW, [PAGE]: { status: 200, body: '<p>Bookings: sam@venue.example. No unsolicited emails please.</p>' } })
    const r = await t.run()
    expect(r.sent).toEqual([])
    expect(t.sent).toHaveLength(0)
    const why = 'its page was read again at send and no longer carries the basis: a statement against messages on its page: "No unsolicited"'
    expect(r.refused).toEqual([{ id: 'q-ok', reason: why }])
    const voided = t.calls.find((c) => c.table === 'outreach_touches' && c.op === 'update' && (c.payload as { state?: string }).state === 'void')
    expect(voided?.payload).toEqual({ state: 'void', void_reason: why })
    const untick = t.calls.find((c) => c.table === 'organiser_contacts' && c.op === 'update')
    expect(untick?.payload).toEqual({ no_marketing_statement_checked: false, engine_check_note: why, engine_checked_on: '2026-10-29' })
    expect(t.calls.some((c) => c.op === 'update' && (c.payload as { state?: string }).state === 'sending')).toBe(false)
  })

  test('the page no longer publishes the address: voided, nothing sent', async () => {
    const t = live({ [ROBOTS]: ALLOW, [PAGE]: { status: 200, body: '<p>Write to us at events@venue.example</p>' } })
    const r = await t.run()
    expect(r.sent).toEqual([])
    expect(r.refused[0].reason).toContain('its page no longer publishes the address')
  })

  // Lawal's 19:42 (1) of 5 December 2026: "The engine's own recorded check against Spam Act 2003 Schedule 2 clause 4, per
  // address, automatically". 60 addresses on production carried a person's tick and no engine check (21:42 that night).
  test("an address only a person ticked: the letter stays queued until the engine's own check is recorded; nothing read, voided or sent", async () => {
    const t = live({ [ROBOTS]: ALLOW, [PAGE]: { status: 200, body: '<p>Bookings: sam@venue.example</p>' } }, { checkedBy: null })
    const r = await t.run()
    expect(t.asked).toEqual([])
    expect(r.sent).toEqual([])
    expect(t.sent).toHaveLength(0)
    expect(r.refused).toEqual([{ id: 'q-ok', reason: `${UNCHECKED_WORDS}; it stays queued` }])
    expect(t.calls.some((c) => c.op === 'update')).toBe(false)
  })

  test('the page could not be read this minute: the letter stays queued, nothing voided, nothing sent', async () => {
    const t = live({ [ROBOTS]: 'no answer' })
    const r = await t.run()
    expect(r.sent).toEqual([])
    expect(r.refused).toEqual([{ id: 'q-ok', reason: 'its page could not be read again: robots.txt answered nothing: not read; not sent on a guess' }])
    expect(t.calls.some((c) => c.op === 'update')).toBe(false)
  })

  test('an answer to their own message is not asked about the page', async () => {
    const t = live({}, { receivedAt: '2026-10-28T18:00:00Z', queued: [{ ...QUEUED[0], in_reply_to: '<theirs@venue.example>' }] })
    const r = await t.run()
    expect(t.asked).toEqual([])
    expect(r.sent).toEqual(['q-ok'])
  })
})

/*
 * THE ONE FIRST LETTER RULE, BOTH SIDES, AT THE ONE SEND PATH (Lawal's 19:35 of 5 December 2026, condition 3: "The one
 * first letter rule refuses only unsolicited acquisition repeats. It never blocks a reply, a follow up they asked for,
 * activation, or a relationship under way. Tests prove both sides."). The rule runs on a step 1 letter only (sender.ts),
 * and the database keeps step for cadence alone (outreach_touches_step_is_cadence, read on production at 21:26 that
 * night: "CHECK (((purpose = 'cadence'::text) = (step IS NOT NULL)))", no step 1 row of any other purpose), so an answer
 * and a relationship message can never meet it. One run, one organisation that has written back: the answer and the
 * relationship message leave; the cold first letter is refused by the rule, in its words.
 */
describe('the one first letter rule refuses a cold repeat and never a reply or a relationship under way', () => {
  beforeEach(() => clearRecordedOutreachMail())
  const RECEIVED = '2026-10-28T18:00:00Z'
  const REPLIED = [{ contact_id: 'c-ok', received_at: '2026-10-27T22:00:00Z', outcome: 'interested' }]
  const answer = { ...QUEUED[0], id: 'q-answer', purpose: 'reply', step: null, comms_category: 'ACQ', in_reply_to: '<theirs@eventlinqs.com>' }
  const partner = { ...QUEUED[0], id: 'q-partner', purpose: 'relationship', step: null, comms_category: 'ACQ', subject: 'Your next night' }
  const cold = { ...QUEUED[0], id: 'q-cold', purpose: 'cadence', step: 1, comms_category: 'ACQ', subject: 'Sell your nights on EventLinqs' }

  test('after their reply: the answer and the relationship message leave; the cold first letter is voided by the rule', async () => {
    const { db, calls } = standardDb('test', { queued: [answer, partner, cold], receivedAt: RECEIVED, organisationReplies: REPLIED })
    const r = await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect([...r.sent].sort()).toEqual(['q-answer', 'q-partner'])
    expect(r.refused).toEqual([{ id: 'q-cold', reason: expect.stringMatching(/^they have replied \(sam@eventlinqs\.com, 2026-10-27T22:00:00Z\)/) }])
    const voided = calls.filter((c) => c.table === 'outreach_touches' && c.op === 'update' && (c.payload as { state?: string }).state === 'void')
    expect(voided.map((c) => c.filters.find(([k]) => k === 'eq:id')?.[1])).toEqual(['q-cold'])
    expect(recordedOutreachMail()).toHaveLength(2)
  })

  test('before any reply or letter: the cold first letter is the one first letter, and leaves', async () => {
    const { db } = standardDb('test', { queued: [cold] })
    const r = await runOutreachSender(db, { now: THURSDAY_7_MELBOURNE, origin: 'https://www.eventlinqs.com.au', graph: null })
    expect(r.sent).toEqual(['q-cold'])
    expect(r.refused).toEqual([])
  })
})
