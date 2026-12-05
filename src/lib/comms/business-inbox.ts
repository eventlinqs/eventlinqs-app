import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { sendEmail } from '@/lib/email/send'
import { founderDestination } from '@/lib/env/destinations'
import { BUSINESS_CLASSES, PLATFORMS, TASK_CLASSES, classifyBusinessMail, type BusinessClass, type BusinessVerdict } from './business-mail'
import { melbourneWords, noticeOwed, noticeWords, type NoticeKind, type OpenMail } from './business-notice'

/**
 * THE BUSINESS INBOX, KEPT (master order section 9, Lawal 12:26 of 5 December 2026; lessons register row 49). The inbox
 * run (outreach-run, every 15 minutes, both mailboxes) hands each received message no contact of ours wrote here. It is
 * classed on its own mailbox row (outreach_message_mailboxes, migration 20261205120001), once; what only Lawal can do is
 * sent to him at once, again before its deadline, and once if a deadline it stated passes, each notice claimed on its row
 * before it goes, so no run sends one twice (LAW 57: never repeat an outward action). A person marks it handled in the
 * admin (/admin/accounts), and nothing more is sent about it.
 */
type Db = SupabaseClient
const T = 'outreach_message_mailboxes'

/** Outlook on the web, the only link a notice carries (Graph's message.webLink, https://learn.microsoft.com/en-us/graph/api/resources/message?view=graph-rest-1.0). */
export function safeWebLink(link: string | null | undefined): string | null {
  const s = (link ?? '').trim()
  return /^https:\/\/outlook\.(office365|office|live)\.com\/[^\s"<>]*$/i.test(s) && s.length <= 2000 ? s : null
}

export type ReceivedMail = {
  readonly internetMessageId: string
  readonly fromAddress: string
  readonly subject: string
  readonly text: string
  readonly receivedAt: string
  readonly headers: Readonly<Record<string, string>>
  readonly conversationId?: string
  readonly webLink?: string
}

/** The class columns of a message, as its row keeps them. */
export function classColumns(v: BusinessVerdict, webLink: string | null | undefined, now: Date) {
  return {
    inbox_class: v.klass,
    inbox_from: v.from,
    inbox_why: v.why.slice(0, 300),
    deadline_at: v.deadlineAt,
    deadline_stated: v.deadlineStated,
    only_lawal: v.onlyLawal,
    step: v.step ? v.step.slice(0, 500) : null,
    sender_verified: v.senderVerified,
    web_link: safeWebLink(webLink),
    classed_at: now.toISOString(),
  }
}

/**
 * Class one received message and keep it on its row: a new message is written with its class; one kept before this
 * existed (the 4 December backlog) takes its class once. A failed write throws, so the inbox run names the message.
 */
export async function classBusinessMail(db: Db, m: ReceivedMail, mailbox: string, contactId: string | null, now: Date): Promise<BusinessVerdict> {
  const v = classifyBusinessMail({ fromAddress: m.fromAddress, subject: m.subject ?? '', text: m.text ?? '', receivedAt: m.receivedAt, headers: m.headers ?? {} })
  if (!m.internetMessageId) return v
  const cols = classColumns(v, m.webLink, now)
  const row = {
    internet_message_id: m.internetMessageId,
    mailbox: mailbox.trim().toLowerCase(),
    direction: 'received',
    counterpart_address: /^[^@\s]+@[^@\s]+$/.test(m.fromAddress) ? m.fromAddress.toLowerCase() : null,
    subject: (m.subject ?? '').slice(0, 998) || null,
    message_at: m.receivedAt || null,
    conversation_id: (m.conversationId ?? '').trim() || null,
    contact_id: contactId,
    ...cols,
  }
  const kept = await db.from(T).upsert(row, { onConflict: 'internet_message_id', ignoreDuplicates: true })
  if (kept.error) throw new Error(`its record was not kept: ${kept.error.message}`)
  const classed = await db.from(T).update(cols).eq('internet_message_id', m.internetMessageId).is('classed_at', null)
  if (classed.error) throw new Error(`its class was not kept: ${classed.error.message}`)
  return v
}

const OPEN_SELECT =
  'internet_message_id, mailbox, inbox_class, inbox_from, inbox_why, subject, message_at, deadline_at, deadline_stated, only_lawal, step, web_link, founder_told_at, founder_reminded_at, founder_missed_at, handled_at'

type OpenRow = {
  internet_message_id: string
  mailbox: string
  inbox_class: string
  inbox_from: string | null
  inbox_why: string | null
  subject: string | null
  message_at: string | null
  deadline_at: string | null
  deadline_stated: boolean | null
  only_lawal: boolean | null
  step: string | null
  web_link: string | null
  founder_told_at: string | null
  founder_reminded_at: string | null
  founder_missed_at: string | null
}

function openMailOf(r: OpenRow): OpenMail {
  return {
    internetMessageId: r.internet_message_id,
    mailbox: r.mailbox,
    klass: (BUSINESS_CLASSES as readonly string[]).includes(r.inbox_class) ? (r.inbox_class as BusinessClass) : 'enquiry',
    from: r.inbox_from,
    subject: r.subject,
    receivedAt: r.message_at ?? r.deadline_at ?? new Date(0).toISOString(),
    deadlineAt: r.deadline_at ?? '',
    deadlineStated: r.deadline_stated === true,
    step: r.step ?? 'Read it and decide',
    webLink: safeWebLink(r.web_link),
    toldAt: r.founder_told_at,
    remindedAt: r.founder_reminded_at,
    missedAt: r.founder_missed_at,
  }
}

export type NoticeReport = { readonly owed: number; readonly sent: string[]; readonly failed: string[]; readonly taken: number }
export type Send = (mail: { subject: string; text: string; html: string }) => Promise<{ id: string }>

/** The founder's notices, through the existing platform alert path to his own mailbox (an operations send). */
export const sendToFounder: Send = (mail) => sendEmail({ to: founderDestination(), ...mail, messageType: 'founder_action_needed', recipientRole: 'platform_owner' })

const CLAIM: Readonly<Record<NoticeKind, 'founder_told_at' | 'founder_reminded_at' | 'founder_missed_at'>> = {
  first: 'founder_told_at',
  reminder: 'founder_reminded_at',
  missed: 'founder_missed_at',
}

/**
 * Every notice owed now, each claimed on its row first (an update that matches only while the claim is empty and the
 * message is not handled), then sent; a send that fails gives its claim back, so the next run sends it, and is named.
 */
export async function sendFounderNotices(db: Db, input: { readonly now: Date; readonly adminUrl: string; readonly send?: Send }): Promise<NoticeReport> {
  const send = input.send ?? sendToFounder
  const open = await db.from(T).select(OPEN_SELECT).eq('only_lawal', true).is('handled_at', null).is('founder_missed_at', null).order('message_at', { ascending: true }).limit(200)
  if (open.error) throw new Error(`the messages only Lawal can act on could not be read: ${open.error.message}`)
  const report: NoticeReport = { owed: 0, sent: [], failed: [], taken: 0 }
  for (const r of (open.data ?? []) as OpenRow[]) {
    const m = openMailOf(r)
    const kind = noticeOwed(m, input.now)
    if (!kind) continue
    report.owed += 1
    const col = CLAIM[kind]
    const claimed = await db.from(T).update({ [col]: input.now.toISOString() }).eq('internet_message_id', m.internetMessageId).is(col, null).is('handled_at', null).select('internet_message_id')
    if (claimed.error) {
      report.failed.push(`${m.from ?? 'a sender'} (${kind}): its claim was refused: ${claimed.error.message}`)
      continue
    }
    if ((claimed.data ?? []).length === 0) {
      report.taken += 1
      continue
    }
    try {
      const sent = await send(noticeWords(m, kind, input.adminUrl))
      report.sent.push(`${m.from ?? 'a sender'} (${kind}, deadline ${melbourneWords(m.deadlineAt || input.now.toISOString())}), Resend id ${sent.id}`)
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err)
      const back = await db.from(T).update({ [col]: null }).eq('internet_message_id', m.internetMessageId)
      report.failed.push(`${m.from ?? 'a sender'} (${kind}): not sent: ${why}${back.error ? `; its claim could not be given back: ${back.error.message}` : '; claim given back, the next run sends it'}`)
    }
  }
  return report
}

export type OpenItem = {
  readonly id: string
  readonly mailbox: string
  readonly klass: BusinessClass
  readonly from: string | null
  readonly why: string | null
  readonly subject: string | null
  readonly receivedAt: string | null
  readonly deadlineAt: string | null
  readonly deadlineStated: boolean
  readonly onlyLawal: boolean
  readonly step: string | null
  readonly webLink: string | null
  readonly toldAt: string | null
  readonly missed: boolean
}

/** Every message still waiting for a person, soonest deadline first. */
export async function readOpenBusinessMail(db: Db, now: Date, limit = 200): Promise<OpenItem[]> {
  const r = await db
    .from(T)
    .select(OPEN_SELECT)
    .in('inbox_class', [...TASK_CLASSES])
    .is('handled_at', null)
    .order('deadline_at', { ascending: true, nullsFirst: false })
    .limit(limit)
  if (r.error) throw new Error(`the business mail waiting could not be read: ${r.error.message}`)
  return ((r.data ?? []) as OpenRow[]).map((row) => ({
    id: row.internet_message_id,
    mailbox: row.mailbox,
    klass: openMailOf(row).klass,
    from: row.inbox_from,
    why: row.inbox_why,
    subject: row.subject,
    receivedAt: row.message_at,
    deadlineAt: row.deadline_at,
    deadlineStated: row.deadline_stated === true,
    onlyLawal: row.only_lawal === true,
    step: row.step,
    webLink: safeWebLink(row.web_link),
    toldAt: row.founder_told_at,
    missed: row.deadline_at !== null && Date.parse(row.deadline_at) <= now.getTime(),
  }))
}

/** Mark a message handled, by a person; a message already handled is left as it is. */
export async function markBusinessMailHandled(db: Db, input: { readonly id: string; readonly by: string; readonly now: Date }): Promise<'handled' | 'already handled or not found'> {
  const r = await db.from(T).update({ handled_at: input.now.toISOString(), handled_by: input.by }).eq('internet_message_id', input.id).is('handled_at', null).select('internet_message_id')
  if (r.error) throw new Error(`it could not be marked handled: ${r.error.message}`)
  return (r.data ?? []).length > 0 ? 'handled' : 'already handled or not found'
}

export type PlatformAccount = {
  readonly name: string
  /** Our mailbox the platform writes to: the account's owner email as the mail shows it; null when none has come. */
  readonly ownerEmail: string | null
  readonly lastMessageAt: string | null
  readonly messages90d: number
  readonly open: number
  readonly soonestDeadline: string | null
  /** Waiting for a person, clear, or no mail read from it yet. */
  readonly status: 'action open' | 'clear' | 'no mail read yet'
}

/**
 * THE REGISTER OF PLATFORM ACCOUNTS, built from the mailbox, never guessed (section 9): each platform's messages of the
 * last ninety days, the mailbox they reach, the newest, and what is open with its soonest deadline. A renewal date is
 * shown only when a message stated it, as an open deadline.
 */
export async function readPlatformAccounts(db: Db, now: Date): Promise<PlatformAccount[]> {
  const since = new Date(now.getTime() - 90 * 86_400_000).toISOString()
  const r = await db
    .from(T)
    .select('mailbox, inbox_from, message_at, inbox_class, handled_at, deadline_at')
    .eq('direction', 'received')
    .in('inbox_class', ['account_action', 'platform_notice', 'suspicious'])
    .gte('message_at', since)
    .order('message_at', { ascending: false })
    .limit(5000)
  if (r.error) throw new Error(`the platform accounts could not be read: ${r.error.message}`)
  const rows = (r.data ?? []) as { mailbox: string; inbox_from: string | null; message_at: string | null; inbox_class: string; handled_at: string | null; deadline_at: string | null }[]
  return PLATFORMS.map((p) => {
    const mine = rows.filter((x) => x.inbox_from === p.name)
    const open = mine.filter((x) => x.inbox_class !== 'platform_notice' && x.handled_at === null)
    const boxes = [...new Set(mine.map((x) => x.mailbox))]
    const deadlines = open.map((x) => x.deadline_at).filter((d): d is string => d !== null).sort()
    return {
      name: p.name,
      ownerEmail: boxes.length > 0 ? boxes.join(', ') : null,
      lastMessageAt: mine[0]?.message_at ?? null,
      messages90d: mine.length,
      open: open.length,
      soonestDeadline: deadlines[0] ?? null,
      status: open.length > 0 ? 'action open' : mine.length > 0 ? 'clear' : 'no mail read yet',
    }
  })
}

/** The open deadline items, one line each, for the 08:00 report (section 9: "The daily report lists open deadline items"). */
export function deadlineLines(items: readonly OpenItem[]): string[] {
  return items.map((i) => {
    const when = i.deadlineAt ? melbourneWords(i.deadlineAt) : 'no deadline'
    const state = i.missed ? 'MISSED' : i.onlyLawal ? 'only you' : 'the team'
    return `${i.from ?? 'A person'}: ${i.step ?? 'read it'} (${state}, ${i.missed ? 'was due' : 'due'} ${when}, ${i.mailbox})`
  })
}
