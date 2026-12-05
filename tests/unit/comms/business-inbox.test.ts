import { describe, expect, it } from 'vitest'
import { classifyBusinessMail, requestedByUs, statedDeadline, type BusinessMail } from '@/lib/comms/business-mail'
import { noticeOwed, noticeWords, reminderDueAt, type OpenMail } from '@/lib/comms/business-notice'
import {
  deadlineLines,
  markBusinessMailHandled,
  readFlaggedMail,
  readOpenBusinessMail,
  readPlatformAccounts,
  readPlatformRequests,
  recordPlatformRequest,
  sendFounderNotices,
} from '@/lib/comms/business-inbox'
import { handleInbox } from '@/lib/outreach/replies'
import { businessMailItems, queueOf, type Source } from '@/lib/admin/today-math'
import { tasksFromQueue } from '@/lib/crm/tasks-math'

/*
 * THE BUSINESS INBOX (Lawal's master order, section 9, 5 December 2026 12:26; lessons register row 49). TikTok for
 * Business wrote to hello@ on 4 December at 21:18 Melbourne with a code valid for 48 hours; the inbox run kept it as
 * unmatched and told no one for 15 hours. Section 9's acceptance: "a planted verification email produces a task, a CRM
 * record and a founder notification within the inbox check's cadence; a missed deadline raises an exception." Its
 * amendment of 12:39 (Lawal's 12:31; row 53): a code, a sign in or a reset is matched against our own record of requests
 * first; matched, it is a task with its deadline; unmatched, it is flagged UNREQUESTED to Lawal at once, with the advice
 * not to enter the code or click anything and the account's security check, and never a task: "Proven with two planted
 * emails: one requested code (tasked) and one unrequested code (flagged, not tasked)."
 */

// ---------------------------------------------------------------------------------------------------------------
// An in-memory table store: the PostgREST builder's chain (select, filters, order, limit, upsert, update), enough for
// the inbox run, the thread matcher and the notice run to run on it as they run on production.
type Row = Record<string, unknown>
function memoryDb(seed: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, v.map((r) => ({ ...r }))]))
  const keyOf: Record<string, string> = { outreach_message_mailboxes: 'internet_message_id' }
  const from = (table: string) => {
    const rows = (tables[table] ??= [])
    const filters: ((r: Row) => boolean)[] = []
    let op: 'select' | 'upsert' | 'update' | 'insert' = 'select'
    let payload: Row | Row[] | null = null
    let ignoreDuplicates = false
    let wantRows = false
    let order: { col: string; asc: boolean } | null = null
    let limit = Infinity
    const cmp = (a: unknown, b: unknown) => {
      const pa = typeof a === 'string' ? Date.parse(a) : NaN
      const pb = typeof b === 'string' ? Date.parse(b) : NaN
      return Number.isFinite(pa) && Number.isFinite(pb) ? pa - pb : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0
    }
    const run = () => {
      if (op === 'upsert' || op === 'insert') {
        const list = Array.isArray(payload) ? payload : [payload as Row]
        const key = keyOf[table]
        const kept: Row[] = []
        for (const p of list) {
          const existing = key ? rows.find((r) => r[key] === p[key]) : undefined
          if (existing) {
            if (!ignoreDuplicates) Object.assign(existing, p)
            continue
          }
          const row = { ...p }
          rows.push(row)
          kept.push(row)
        }
        return { data: kept, error: null }
      }
      const hit = rows.filter((r) => filters.every((f) => f(r)))
      if (op === 'update') {
        for (const r of hit) Object.assign(r, payload)
        return { data: wantRows ? hit.map((r) => ({ ...r })) : null, error: null }
      }
      let out = hit.slice()
      if (order) out.sort((a, b) => (order!.asc ? 1 : -1) * cmp(a[order!.col], b[order!.col]))
      out = out.slice(0, limit)
      return { data: out.map((r) => ({ ...r })), error: null }
    }
    const b: Record<string, unknown> = {}
    b.select = () => ((wantRows = true), b)
    b.eq = (c: string, v: unknown) => (filters.push((r) => r[c] === v), b)
    b.neq = (c: string, v: unknown) => (filters.push((r) => r[c] !== v), b)
    b.in = (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), b)
    b.is = (c: string, v: null) => (filters.push((r) => (v === null ? r[c] === null || r[c] === undefined : r[c] === v)), b)
    b.not = (c: string, o: string, v: null) => (filters.push((r) => (o === 'is' && v === null ? r[c] !== null && r[c] !== undefined : true)), b)
    b.gte = (c: string, v: unknown) => (filters.push((r) => cmp(r[c], v) >= 0), b)
    b.lt = (c: string, v: unknown) => (filters.push((r) => cmp(r[c], v) < 0), b)
    b.lte = (c: string, v: unknown) => (filters.push((r) => cmp(r[c], v) <= 0), b)
    b.ilike = () => b
    b.order = (c: string, o?: { ascending?: boolean }) => ((order = { col: c, asc: o?.ascending !== false }), b)
    b.limit = (n: number) => ((limit = n), b)
    b.insert = (p: Row | Row[]) => ((op = 'insert'), (payload = p), b)
    b.upsert = (p: Row | Row[], o?: { ignoreDuplicates?: boolean }) => ((op = 'upsert'), (payload = p), (ignoreDuplicates = o?.ignoreDuplicates === true), b)
    b.update = (p: Row) => ((op = 'update'), (payload = p), b)
    b.maybeSingle = async () => {
      const r = run()
      return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: null }
    }
    b.single = b.maybeSingle
    b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, bad)
    return b
  }
  return { db: { from, rpc: async () => ({ data: null, error: null }) } as never, tables }
}

// ---------------------------------------------------------------------------------------------------------------
const HELLO = 'hello@eventlinqs.com'
const RECEIVED = '2026-12-04T10:18:08Z' // 21:18 Melbourne, as production's row records it (EVIDENCE/EL-5DEC/inbox/inbox-read-3.txt)
const WEB_LINK = 'https://outlook.office365.com/owa/?ItemID=AAMkAGI2TG93AAA%3D&exvsurl=1&viewmodel=ReadMessageItem'

const tiktok: BusinessMail & { internetMessageId: string; graphId: string; fromName: string; webLink: string } = {
  graphId: 'g-tiktok',
  internetMessageId: '<verify-1@tiktok-for-business.com>',
  fromAddress: 'no-reply@tiktok-for-business.com',
  fromName: 'TikTok for Business',
  subject: 'Your TikTok for Business verification code',
  text: 'Your verification code is 482913. The code is valid for 48 hours. Do not share it. Visit https://phish.example/verify for help.',
  receivedAt: RECEIVED,
  headers: { 'authentication-results': 'spf=pass smtp.mailfrom=tiktok-for-business.com; dkim=pass; dmarc=pass action=none header.from=tiktok-for-business.com' },
  webLink: WEB_LINK,
}

const tiktokPay: typeof tiktok = {
  ...tiktok,
  graphId: 'g-tiktok-pay',
  internetMessageId: '<billing-1@tiktok-for-business.com>',
  subject: 'Your TikTok for Business payment failed',
  text: 'We could not charge your card. Update your payment method within 48 hours to keep your ads running. Visit https://phish.example/pay',
}
const instaCode: typeof tiktok = {
  ...tiktok,
  graphId: 'g-insta',
  internetMessageId: '<code-1@mail.instagram.com>',
  fromAddress: 'security@mail.instagram.com',
  fromName: 'Instagram',
  subject: '123456 is your Instagram code',
  text: 'Use 123456 to verify your account. Do not share it. Visit https://phish.example/insta',
  headers: { 'authentication-results': 'spf=pass; dkim=pass; dmarc=pass action=none header.from=mail.instagram.com' },
}
const UNREQUESTED_SUBJECT = 'UNREQUESTED: TikTok sent a code or sign in we did not ask for; do not act on it'
const ADMIN = 'https://www.eventlinqs.com/admin/accounts'
/** A request of ours to TikTok, recorded twenty minutes before its code came (21:18 Melbourne). */
const TIKTOK_ASKED = { platform: 'TikTok', what: 'code', requested_at: '2026-12-04T09:58:00Z' }

const mail = (over: Partial<BusinessMail>): BusinessMail => ({ fromAddress: 'someone@example.com', subject: '', text: '', receivedAt: RECEIVED, headers: {}, ...over })

describe('every message is classed (section 9)', () => {
  it('the 4 December TikTok code: nothing in our record asked for it, so it is flagged UNREQUESTED, never a task (the 12:39 amendment)', () => {
    const v = classifyBusinessMail(tiktok)
    expect(v).toMatchObject({ klass: 'unrequested', from: 'TikTok', onlyLawal: false, deadlineAt: null, deadlineStated: false, senderVerified: true })
    // No task, so no deadline; its notice carries the advice and the account's security check.
    expect(v.step).toContain('UNREQUESTED: nothing in our record of requests asked TikTok for a code, a sign in or a reset')
    expect(v.step).toContain('Do not enter the code or click anything in it')
    expect(v.step).toContain('No check of ours watches the TikTok account')
    expect(v.step).not.toMatch(/https?:|482913|enter its code in TikTok yourself/)
  })

  it('a code is matched against our own record of requests: a request to that platform in the 30 minutes before explains it', () => {
    expect(requestedByUs('TikTok', RECEIVED, [{ platform: 'TikTok', at: '2026-12-04T10:00:00Z' }])).toBe(true)
    expect(requestedByUs('TikTok', RECEIVED, [{ platform: 'TikTok', at: '2026-12-04T09:40:00Z' }])).toBe(false)
    expect(requestedByUs('TikTok', RECEIVED, [{ platform: 'TikTok', at: '2026-12-04T10:30:00Z' }])).toBe(false)
    expect(requestedByUs('TikTok', RECEIVED, [{ platform: 'Instagram', at: '2026-12-04T10:10:00Z' }])).toBe(false)
    expect(requestedByUs('TikTok', RECEIVED, [])).toBe(false)
    // Matched, the same code is a task only Lawal can do, due when the code itself lapses (its 48 hours).
    const asked = classifyBusinessMail({ ...tiktok, requests: [{ platform: 'TikTok', at: TIKTOK_ASKED.requested_at }] })
    expect(asked).toMatchObject({ klass: 'account_action', from: 'TikTok', onlyLawal: true, deadlineAt: '2026-12-06T10:18:08.000Z', deadlineStated: true })
    expect(asked.step).not.toContain('UNREQUESTED')
  })

  it('an unrequested code names the security check of ours that watches its account, where one does', () => {
    const stripe = classifyBusinessMail(mail({ fromAddress: 'support@stripe.com', subject: 'Your Stripe verification code', text: 'Your verification code is 123456.' }))
    expect(stripe).toMatchObject({ klass: 'unrequested', from: 'Stripe', deadlineAt: null })
    expect(stripe.step).toContain('Our own payment check watches the Stripe connection on every health run; read its latest result at /admin/health')
  })

  it('a platform message that states its own deadline for something at stake is an account action only Lawal can do', () => {
    const v = classifyBusinessMail(tiktokPay)
    expect(v).toMatchObject({ klass: 'account_action', from: 'TikTok', onlyLawal: true, deadlineStated: true, senderVerified: true })
    expect(v.deadlineAt).toBe('2026-12-06T10:18:08.000Z')
    expect(v.step).toContain('settle the payment it names yourself')
    expect(v.step).not.toMatch(/https?:/)
  })

  it('an Instagram code nothing in our record asked for is unrequested, with no deadline: it is no task', () => {
    const v = classifyBusinessMail(mail({ fromAddress: 'security@mail.instagram.com', subject: '123456 is your Instagram code', receivedAt: '2026-12-05T02:00:00Z' }))
    expect(v).toMatchObject({ klass: 'unrequested', from: 'Instagram', onlyLawal: false, deadlineAt: null, deadlineStated: false })
  })

  it("GitHub's run notices and a payment that failed", () => {
    expect(classifyBusinessMail(mail({ fromAddress: 'notifications@github.com', subject: '[eventlinqs/eventlinqs-app] Run failed: heavy run', text: 'All jobs have failed. View results.' }))).toMatchObject({ klass: 'platform_notice', from: 'GitHub', deadlineAt: null, step: null })
    const stripe = classifyBusinessMail(mail({ fromAddress: 'billing@stripe.com', subject: 'Your payment failed', text: 'We could not charge your card. Update your payment method.' }))
    expect(stripe).toMatchObject({ klass: 'account_action', from: 'Stripe', onlyLawal: true })
    expect(stripe.step).toContain('settle the payment')
  })

  it('a message claiming a platform that fails its own sender check is suspicious, never an action for Lawal', () => {
    const v = classifyBusinessMail({ ...tiktok, headers: { 'authentication-results': 'spf=fail; dkim=fail; dmarc=fail action=quarantine header.from=tiktok-for-business.com' } })
    expect(v).toMatchObject({ klass: 'suspicious', onlyLawal: false, senderVerified: false })
    expect(v.step).toContain('Do not act on it')
    // Our own domain, failing its check, is not ours.
    expect(classifyBusinessMail(mail({ fromAddress: 'alerts@eventlinqs.com', headers: { 'authentication-results': 'dmarc=fail' } })).klass).toBe('suspicious')
  })

  it('our own systems, machine reports, bulk mail and a supplier: classed, no task', () => {
    for (const [m, klass] of [
      [mail({ fromAddress: 'alerts@eventlinqs.com', subject: 'EventLinqs CRITICAL: a check failed' }), 'own_system'],
      [mail({ fromAddress: 'noreply@dmarc.yahoo.com', subject: 'Report domain: eventlinqs.com' }), 'noise'],
      [mail({ fromAddress: 'reports@au-1.mimecastreport.com', subject: 'DMARC aggregate report' }), 'noise'],
      [mail({ fromAddress: 'news@brand.example', subject: 'Our summer sale', headers: { 'list-unsubscribe': '<mailto:u@brand.example>' } }), 'noise'],
      [mail({ fromAddress: 'noreply@notifications.auspost.com.au', subject: 'Your parcel is on its way' }), 'supplier'],
    ] as const) {
      const v = classifyBusinessMail(m)
      expect(v.klass, m.fromAddress).toBe(klass)
      expect(v.deadlineAt, m.fromAddress).toBeNull()
    }
  })

  it('a legal matter, a buyer, an organiser and a partner: a task each, at its class time', () => {
    expect(classifyBusinessMail(mail({ fromAddress: 'sam@gmail.com', text: 'This is a letter of demand about copyright infringement on your site.' }))).toMatchObject({ klass: 'legal', onlyLawal: true })
    const buyer = classifyBusinessMail(mail({ fromAddress: 'jo@gmail.com', text: 'Hi, I need a refund for my tickets, order number 1234.', receivedAt: '2026-12-05T02:00:00Z' }))
    expect(buyer).toMatchObject({ klass: 'customer', onlyLawal: false })
    expect(buyer.deadlineAt).toBe('2026-12-05T03:45:00.000Z')
    expect(classifyBusinessMail(mail({ fromAddress: 'kim@venue.example', text: 'We run a monthly gig at our venue. Can we list our event?' })).klass).toBe('organiser_or_partner')
    expect(classifyBusinessMail(mail({ fromAddress: 'data@atdw.com.au', subject: 'Your ATDW distribution key' }))).toMatchObject({ klass: 'organiser_or_partner', from: 'ATDW' })
    expect(classifyBusinessMail(mail({ fromAddress: 'pat@gmail.com', text: 'Hello, a quick question about your site.' })).klass).toBe('enquiry')
  })

  it('reads a stated deadline as a duration or a date, the earliest after arrival', () => {
    expect(statedDeadline('This code will expire in 10 minutes.', RECEIVED)?.toISOString()).toBe('2026-12-04T10:28:08.000Z')
    // A date is taken at its Melbourne midnight (AEDT, UTC+11), so no reminder comes late.
    expect(statedDeadline('Your subscription expires on 12 December 2026.', RECEIVED)?.toISOString()).toBe('2026-12-11T13:00:00.000Z')
    expect(statedDeadline('Please respond by Monday, December 7, 2026.', RECEIVED)?.toISOString()).toBe('2026-12-06T13:00:00.000Z')
    expect(statedDeadline('Thanks for joining.', RECEIVED)).toBeNull()
  })
})

// ---------------------------------------------------------------------------------------------------------------
const open = (over: Partial<OpenMail> = {}): OpenMail => ({
  internetMessageId: tiktokPay.internetMessageId,
  mailbox: HELLO,
  klass: 'account_action',
  from: 'TikTok',
  subject: tiktokPay.subject,
  receivedAt: RECEIVED,
  deadlineAt: '2026-12-06T10:18:08.000Z',
  deadlineStated: true,
  step: 'Open the TikTok message and settle the payment it names yourself; nothing is paid by the engine',
  webLink: WEB_LINK,
  toldAt: null,
  remindedAt: null,
  missedAt: null,
  ...over,
})

describe('what only Lawal can do reaches him at once, again before the deadline, and once if it passes', () => {
  it('first at once, the reminder six hours before, missed once after, then nothing', () => {
    expect(noticeOwed(open(), new Date('2026-12-05T02:00:00Z'))).toBe('first')
    const told = open({ toldAt: '2026-12-05T02:00:00Z' })
    expect(reminderDueAt(told.toldAt!, told.deadlineAt)).toBe(Date.parse('2026-12-06T04:18:08Z'))
    expect(noticeOwed(told, new Date('2026-12-06T04:00:00Z'))).toBeNull()
    expect(noticeOwed(told, new Date('2026-12-06T04:20:00Z'))).toBe('reminder')
    const reminded = open({ toldAt: '2026-12-05T02:00:00Z', remindedAt: '2026-12-06T04:20:00Z' })
    expect(noticeOwed(reminded, new Date('2026-12-06T09:00:00Z'))).toBeNull()
    expect(noticeOwed(reminded, new Date('2026-12-06T10:30:00Z'))).toBe('missed')
    expect(noticeOwed({ ...reminded, missedAt: '2026-12-06T10:30:00Z' }, new Date('2026-12-07T00:00:00Z'))).toBeNull()
  })

  it('a ten minute code is told once, never "reminded" a minute later; our own answer time passing raises no second alarm', () => {
    const quick = open({ deadlineAt: '2026-12-04T10:28:08.000Z', toldAt: '2026-12-04T10:19:00Z' })
    expect(noticeOwed(quick, new Date('2026-12-04T10:25:00Z'))).toBeNull()
    expect(noticeOwed(open({ deadlineStated: false, toldAt: '2026-12-05T02:00:00Z', deadlineAt: '2026-12-05T05:45:00.000Z' }), new Date('2026-12-05T06:00:00Z'))).toBeNull()
  })

  it('a message first read after its own answer time is still told; one past a stated deadline is told as missed', () => {
    expect(noticeOwed(open({ deadlineStated: false, deadlineAt: '2026-12-05T05:45:00.000Z' }), new Date('2026-12-05T07:00:00Z'))).toBe('first')
    expect(noticeOwed(open(), new Date('2026-12-06T11:00:00Z'))).toBe('missed')
  })

  it('the notice: the step, the deadline in Melbourne, the message in our mailbox and the admin, never a link from its body', () => {
    const n = noticeWords(open(), 'first', 'https://www.eventlinqs.com/admin/accounts')
    expect(n.subject).toBe('Only you can do this: TikTok, before Sun 6 Dec, 21:18')
    expect(n.text).toContain('settle the payment it names yourself')
    expect(n.text).toContain('Deadline: Sun 6 Dec, 21:18 Melbourne, as the message states.')
    expect(n.text).toContain(WEB_LINK)
    expect(n.text).toContain('https://www.eventlinqs.com/admin/accounts')
    expect(`${n.text}${n.html}`).not.toContain('phish.example')
    expect(`${n.subject}${n.text}`).not.toMatch(/[–—]| - /)
  })

  it('an unrequested code is flagged once, at once, as UNREQUESTED: no deadline, never reminded, never called missed', () => {
    const v = classifyBusinessMail(tiktok)
    // As the store reads its row back: no deadline is kept for it, so its deadline reads empty.
    const u = open({ internetMessageId: tiktok.internetMessageId, klass: 'unrequested', subject: tiktok.subject, deadlineAt: '', deadlineStated: false, step: v.step! })
    expect(noticeOwed(u, new Date('2026-12-04T10:30:00Z'))).toBe('first')
    const told = { ...u, toldAt: '2026-12-04T10:30:00Z' }
    for (const at of ['2026-12-04T10:45:00Z', '2026-12-04T20:00:00Z', '2026-12-04T21:00:00Z', '2026-12-09T00:00:00Z']) expect(noticeOwed(told, new Date(at)), at).toBeNull()
    const n = noticeWords(u, 'first', ADMIN)
    expect(n.subject).toBe(UNREQUESTED_SUBJECT)
    expect(n.text).toContain('a code, a sign in or a reset that nothing in our record of requests asked for. Do not enter the code or click anything in it.')
    expect(n.text).toContain('No check of ours watches the TikTok account')
    expect(n.text).toContain('It is not a task and nothing is due from it')
    expect(n.text).toContain(`record it here, and its message comes as a task: ${ADMIN}`)
    // No link to the message itself, nothing to mark handled, nothing from its body.
    expect(`${n.subject}${n.text}${n.html}`).not.toMatch(/Only you can do this|mark it handled|Open the message|482913|phish\.example/)
    expect(`${n.text}${n.html}`).not.toContain(WEB_LINK)
    expect(`${n.subject}${n.text}`).not.toMatch(/[–—]| - /)
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('ACCEPTANCE: a planted verification email gives a task, a CRM record and a founder notice in one inbox run; a missed deadline is an exception', () => {
  const deps = (now: string) => ({ mailbox: HELLO, origin: 'https://www.eventlinqs.com', actingUser: 'u', now: new Date(now) })

  it('the whole path for something only Lawal can do, as the 15 minute run takes it', async () => {
    const { db, tables } = memoryDb()
    const sent: { subject: string; text: string }[] = []
    const send = async (m: { subject: string; text: string; html: string }) => (sent.push(m), { id: `re_${sent.length}` })
    const at = '2026-12-05T02:00:00Z'

    // 1. The inbox step reads the planted message (no contact of ours wrote it) and keeps it, classed: the CRM record.
    const report = await handleInbox(db, [tiktokPay] as never, deps(at))
    expect(report.failed).toEqual([])
    expect(report.business).toEqual({ account_action: 1 })
    const row = tables.outreach_message_mailboxes.find((r) => r.internet_message_id === tiktokPay.internetMessageId)!
    expect(row).toMatchObject({ mailbox: HELLO, direction: 'received', inbox_class: 'account_action', inbox_from: 'TikTok', only_lawal: true, deadline_at: '2026-12-06T10:18:08.000Z', deadline_stated: true, web_link: WEB_LINK, contact_id: null })

    // 2. The same run's notice step tells Lawal, once.
    const first = await sendFounderNotices(db, { now: new Date(at), adminUrl: 'https://www.eventlinqs.com/admin/accounts', send })
    expect(first.sent).toHaveLength(1)
    expect(sent[0].subject).toBe('Only you can do this: TikTok, before Sun 6 Dec, 21:18')
    expect(row.founder_told_at).toBe('2026-12-05T02:00:00.000Z')
    const again = await sendFounderNotices(db, { now: new Date('2026-12-05T02:15:00Z'), adminUrl: 'x', send })
    expect(again.sent).toHaveLength(0)
    expect(sent).toHaveLength(1)

    // 3. The task: the queue's item, due at the deadline, and the task the run makes of it.
    const items = businessMailItems(await readOpenBusinessMail(db, new Date(at)))
    expect(items.missed).toEqual([])
    const sources: Source[] = [{ key: 'business_mail', section: 'deadlines', name: 'Business mail with a deadline', read: { state: 'read', items: items.deadlines } }]
    const tasks = tasksFromQueue(queueOf(sources), new Date(at))
    expect(tasks).toEqual([
      expect.objectContaining({
        source_key: `inbox:${tiktokPay.internetMessageId}`,
        record_type: 'message',
        record_id: null,
        workflow: 'operations',
        kind: 'deadlines',
        status: 'open',
        due_on: '2026-12-06',
        due_at: '2026-12-06T10:18:08.000Z',
      }),
    ])
    expect(tasks[0].next_action).toContain('Only you can do this.')

    // 4. The reminder before the deadline, once; then the deadline passes unhandled: missed, once, and an exception.
    expect((await sendFounderNotices(db, { now: new Date('2026-12-06T04:20:00Z'), adminUrl: 'x', send })).sent).toHaveLength(1)
    expect(sent[1].subject).toBe('Still open: TikTok, before Sun 6 Dec, 21:18')
    expect((await sendFounderNotices(db, { now: new Date('2026-12-06T05:00:00Z'), adminUrl: 'x', send })).sent).toHaveLength(0)
    expect((await sendFounderNotices(db, { now: new Date('2026-12-06T10:30:00Z'), adminUrl: 'x', send })).sent).toHaveLength(1)
    expect(sent[2].subject).toBe('Deadline passed: TikTok, Sun 6 Dec, 21:18')
    expect((await sendFounderNotices(db, { now: new Date('2026-12-07T00:00:00Z'), adminUrl: 'x', send })).sent).toHaveLength(0)
    const late = businessMailItems(await readOpenBusinessMail(db, new Date('2026-12-06T10:30:00Z')))
    expect(late.missed).toEqual([expect.objectContaining({ id: `missed:${tiktokPay.internetMessageId}`, href: '/admin/accounts' })])
    expect(late.missed[0].what).toBe('Deadline passed: TikTok: Your TikTok for Business payment failed')

    // 5. Marked handled: it leaves the queue (its task closes at its source) and nothing more is sent.
    expect(await markBusinessMailHandled(db, { id: tiktokPay.internetMessageId, by: 'lawal', now: new Date('2026-12-07T00:00:00Z') })).toBe('handled')
    expect(await readOpenBusinessMail(db, new Date('2026-12-07T00:00:00Z'))).toEqual([])
    expect(sent).toHaveLength(3)

    // 6. The platform register: TikTok's account, from the mail, owned at hello@.
    const accounts = await readPlatformAccounts(db, new Date('2026-12-07T00:00:00Z'))
    expect(accounts.find((a) => a.name === 'TikTok')).toMatchObject({ ownerEmail: HELLO, messages90d: 1, open: 0, status: 'clear' })
    expect(accounts.find((a) => a.name === 'Stripe')).toMatchObject({ ownerEmail: null, status: 'no mail read yet' })
  })

  it('TWO PLANTED EMAILS (the 12:39 amendment): the requested code is tasked; the unrequested code is flagged, not tasked', async () => {
    // Our record holds one request: TikTok, twenty minutes before its code. Nothing asked Instagram for anything.
    const { db, tables } = memoryDb({ platform_requests: [TIKTOK_ASKED] })
    const sent: { subject: string; text: string; html: string }[] = []
    const send = async (m: { subject: string; text: string; html: string }) => (sent.push(m), { id: `re_${sent.length}` })
    const at = '2026-12-04T10:30:00Z' // the first 15 minute run after both arrived
    const report = await handleInbox(db, [tiktok, { ...instaCode, receivedAt: '2026-12-04T10:20:00Z' }] as never, deps(at))
    expect(report.failed).toEqual([])
    expect(report.business).toEqual({ account_action: 1, unrequested: 1 })
    const asked = tables.outreach_message_mailboxes.find((r) => r.internet_message_id === tiktok.internetMessageId)!
    const flagged = tables.outreach_message_mailboxes.find((r) => r.internet_message_id === instaCode.internetMessageId)!
    expect(asked).toMatchObject({ inbox_class: 'account_action', inbox_from: 'TikTok', only_lawal: true, deadline_at: '2026-12-06T10:18:08.000Z', deadline_stated: true })
    expect(flagged).toMatchObject({ inbox_class: 'unrequested', inbox_from: 'Instagram', only_lawal: false, deadline_at: null, deadline_stated: false })

    // Both reach Lawal at once: the requested one as his to do, the other flagged UNREQUESTED.
    expect((await sendFounderNotices(db, { now: new Date(at), adminUrl: ADMIN, send })).sent).toHaveLength(2)
    expect(sent.map((m) => m.subject).sort()).toEqual(['Only you can do this: TikTok, before Sun 6 Dec, 21:18', 'UNREQUESTED: Instagram sent a code or sign in we did not ask for; do not act on it'])
    const flag = sent.find((m) => m.subject.startsWith('UNREQUESTED'))!
    expect(flag.text).toContain('Do not enter the code or click anything in it')
    expect(`${flag.text}${flag.html}`).not.toMatch(/123456|phish\.example|Only you can do this/)

    // The task: only the requested code, due when it lapses. The unrequested code is no task and no deadline item.
    const waiting = await readOpenBusinessMail(db, new Date(at))
    expect(waiting.map((w) => w.id)).toEqual([tiktok.internetMessageId])
    const items = businessMailItems(waiting)
    const sources: Source[] = [{ key: 'business_mail', section: 'deadlines', name: 'Business mail with a deadline', read: { state: 'read', items: items.deadlines } }]
    expect(tasksFromQueue(queueOf(sources), new Date(at))).toEqual([expect.objectContaining({ source_key: `inbox:${tiktok.internetMessageId}`, kind: 'deadlines', status: 'open', due_at: '2026-12-06T10:18:08.000Z' })])
    expect(deadlineLines(waiting).join('\n')).not.toContain('Instagram')
    // Flagged where the admin shows it, and kept as the CRM record of the message.
    expect((await readFlaggedMail(db, new Date(at))).map((f) => f.from)).toEqual(['Instagram'])

    // Later runs: the flagged one is never told again and never becomes an exception; the task runs its own course.
    for (const t of ['2026-12-04T10:45:00Z', '2026-12-05T02:00:00Z', '2026-12-09T00:00:00Z']) await sendFounderNotices(db, { now: new Date(t), adminUrl: ADMIN, send })
    expect(sent.filter((m) => m.text.includes('Instagram'))).toHaveLength(1)
    expect(businessMailItems(await readOpenBusinessMail(db, new Date('2026-12-09T00:00:00Z'))).missed.map((m) => m.id)).toEqual([`missed:${tiktok.internetMessageId}`])
    const insta = (await readPlatformAccounts(db, new Date('2026-12-09T00:00:00Z'))).find((a) => a.name === 'Instagram')
    expect(insta).toMatchObject({ messages90d: 1, open: 0, status: 'clear' })
  })

  it('a request is recorded only for a platform of ours, and read back within the day', async () => {
    const { db, tables } = memoryDb()
    await expect(recordPlatformRequest(db, { platform: 'Myspace', what: 'code', by: null, note: null, now: new Date(RECEIVED) })).rejects.toThrow('is not a platform of ours')
    await recordPlatformRequest(db, { platform: 'TikTok', what: 'code', by: 'u-1', note: 'adding the business account', now: new Date('2026-12-04T09:58:00Z') })
    expect(tables.platform_requests).toEqual([{ platform: 'TikTok', what: 'code', requested_at: '2026-12-04T09:58:00.000Z', requested_by: 'u-1', note: 'adding the business account' }])
    expect(await readPlatformRequests(db, new Date(RECEIVED))).toEqual({ requests: [{ platform: 'TikTok', at: '2026-12-04T09:58:00.000Z' }], fault: null })
    expect((await readPlatformRequests(db, new Date('2026-12-06T00:00:00Z'))).requests).toEqual([])
  })

  it('a record of requests that cannot be read is named in the run, and every code stays UNREQUESTED: the safe side', async () => {
    const { db, tables } = memoryDb({ platform_requests: [TIKTOK_ASKED] })
    const refused: Record<string, unknown> = {}
    for (const k of ['select', 'gte', 'order', 'limit']) refused[k] = () => refused
    refused.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: 'permission denied for table platform_requests' } }).then(ok)
    const real = db as unknown as { from: (t: string) => unknown; rpc: unknown }
    const broken = { ...real, from: (t: string) => (t === 'platform_requests' ? refused : real.from(t)) } as never
    const report = await handleInbox(broken, [tiktok] as never, deps('2026-12-04T10:30:00Z'))
    expect(report.business).toEqual({ unrequested: 1 })
    expect(report.failed).toEqual([{ messageId: null, error: 'our record of requests could not be read, so every code read this run is UNREQUESTED: permission denied for table platform_requests' }])
    expect(tables.outreach_message_mailboxes[0]).toMatchObject({ inbox_class: 'unrequested' })
  })

  it('two runs at once send one notice: the claim on the row decides', async () => {
    const { db } = memoryDb()
    await handleInbox(db, [tiktok] as never, deps('2026-12-05T02:00:00Z'))
    let sends = 0
    const send = async () => ((sends += 1), { id: 're' })
    const [a, b] = await Promise.all([
      sendFounderNotices(db, { now: new Date('2026-12-05T02:00:00Z'), adminUrl: 'x', send }),
      sendFounderNotices(db, { now: new Date('2026-12-05T02:00:00Z'), adminUrl: 'x', send }),
    ])
    expect(sends).toBe(1)
    expect(a.taken + b.taken).toBe(1)
  })

  it('a send that fails gives its claim back and is named; the next run sends it', async () => {
    const { db, tables } = memoryDb()
    await handleInbox(db, [tiktok] as never, deps('2026-12-05T02:00:00Z'))
    const failed = await sendFounderNotices(db, { now: new Date('2026-12-05T02:00:00Z'), adminUrl: 'x', send: async () => Promise.reject(new Error('Resend answered 503')) })
    expect(failed.failed[0]).toContain('not sent: Resend answered 503; claim given back')
    expect(tables.outreach_message_mailboxes[0].founder_told_at).toBeNull()
    let sends = 0
    await sendFounderNotices(db, { now: new Date('2026-12-05T02:15:00Z'), adminUrl: 'x', send: async () => ((sends += 1), { id: 're' }) })
    expect(sends).toBe(1)
  })

  it("a platform's machine mail (Auto-Submitted) is classed, not dropped as an out of office; a person's out of office still is", async () => {
    const { db, tables } = memoryDb()
    const auto = { ...tiktok, internetMessageId: '<auto-1@tiktok-for-business.com>', headers: { ...tiktok.headers, 'auto-submitted': 'auto-generated' } }
    const ooo = { ...tiktok, internetMessageId: '<ooo-1@venue.example>', fromAddress: 'kim@venue.example', subject: 'Automatic reply: Your night on EventLinqs', text: 'I am out of the office until Monday.', headers: { 'auto-submitted': 'auto-replied' } }
    const report = await handleInbox(db, [auto, ooo] as never, deps('2026-12-05T02:00:00Z'))
    expect(report.autoReplies).toBe(1)
    expect(report.business).toEqual({ unrequested: 1 })
    expect(tables.outreach_message_mailboxes.map((r) => r.internet_message_id)).toEqual(['<auto-1@tiktok-for-business.com>'])
  })

  it('while the sender is on hold the business inbox is still read; a contact\'s message is kept for the replies engine, unanswered', async () => {
    const { db, tables } = memoryDb({ organiser_contacts: [{ id: 'contact-1', channel: 'email', address: 'kim@venue.example' }] })
    const theirs = { ...tiktok, internetMessageId: '<theirs-1@venue.example>', fromAddress: 'kim@venue.example', subject: 'Re: your letter', text: 'Yes please.', headers: {} }
    const report = await handleInbox(db, [tiktok, theirs] as never, { ...deps('2026-12-05T02:00:00Z'), businessOnly: true })
    expect(report.failed).toEqual([])
    expect(report.business).toEqual({ unrequested: 1 })
    expect(tables.outreach_replies ?? []).toEqual([])
    expect(tables.outreach_message_mailboxes.find((r) => r.internet_message_id === '<theirs-1@venue.example>')).toMatchObject({ contact_id: 'contact-1' })
  })
})
