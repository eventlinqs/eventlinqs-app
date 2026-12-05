import type { BusinessClass } from './business-mail'

/**
 * WHAT ONLY LAWAL CAN DO REACHES HIM AT ONCE, AND AGAIN BEFORE THE DEADLINE (master order section 9: "the exact step, the
 * link and the deadline, and again before the deadline if still open"; "a missed deadline raises an exception"). Pure:
 * which notice a waiting message is owed now, and its words. Each notice is owed once; the store claims it before it goes.
 */

export type OpenMail = {
  readonly internetMessageId: string
  readonly mailbox: string
  readonly klass: BusinessClass
  readonly from: string | null
  readonly subject: string | null
  readonly receivedAt: string
  readonly deadlineAt: string
  readonly deadlineStated: boolean
  readonly step: string
  readonly webLink: string | null
  readonly toldAt: string | null
  readonly remindedAt: string | null
  readonly missedAt: string | null
}

export type NoticeKind = 'first' | 'reminder' | 'missed'

const HOUR = 3_600_000
const MIN = 60_000
/** The reminder comes this long before the deadline at the most. */
export const REMINDER_LEAD_MS = 6 * HOUR
/** A reminder this soon after the first notice would only repeat it, so none is sent. */
export const REMINDER_GAP_MS = 30 * MIN

/** When the reminder is due: six hours before the deadline, or halfway from the first notice if that is nearer. */
export function reminderDueAt(toldAt: string, deadlineAt: string): number {
  const told = Date.parse(toldAt)
  const deadline = Date.parse(deadlineAt)
  return deadline - Math.min(REMINDER_LEAD_MS, (deadline - told) / 2)
}

/**
 * The notice a waiting message is owed at `now`, or null. First, at once, even when first read late; the reminder at its
 * time if the deadline is still ahead and the reminder is not a repeat; missed, once, when a deadline the message itself
 * stated has passed (a response time of our own passing is an exception in the admin, never a second alarm). After a
 * missed notice nothing more is owed.
 */
export function noticeOwed(m: OpenMail, now: Date): NoticeKind | null {
  const t = now.getTime()
  const deadline = Date.parse(m.deadlineAt)
  if (m.missedAt) return null
  // Never told: told now, whatever the hour; only a deadline the message itself stated, already past, is said as missed.
  if (!m.toldAt) return Number.isFinite(deadline) && t >= deadline && m.deadlineStated ? 'missed' : 'first'
  if (!Number.isFinite(deadline)) return null
  if (t >= deadline) return m.deadlineStated ? 'missed' : null
  if (m.remindedAt) return null
  const due = reminderDueAt(m.toldAt, m.deadlineAt)
  return due - Date.parse(m.toldAt) >= REMINDER_GAP_MS && t >= due ? 'reminder' : null
}

const FMT = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })

/** A Melbourne time in words: "Sun 6 Dec, 21:18". */
export function melbourneWords(iso: string): string {
  const p = FMT.formatToParts(new Date(iso))
  const g = (k: string) => p.find((x) => x.type === k)?.value ?? ''
  return `${g('weekday')} ${g('day')} ${g('month')}, ${g('hour')}:${g('minute')}`
}

/** The notice's subject and words. No link from the message's body is ever carried: only its place in our mailbox. */
export function noticeWords(m: OpenMail, kind: NoticeKind, adminUrl: string): { subject: string; text: string; html: string } {
  const who = m.from ?? 'A sender'
  const deadline = melbourneWords(m.deadlineAt)
  const subject =
    kind === 'first'
      ? `Only you can do this: ${who}, before ${deadline}`
      : kind === 'reminder'
        ? `Still open: ${who}, before ${deadline}`
        : `Deadline passed: ${who}, ${deadline}`
  const opening =
    kind === 'first'
      ? `${who} wrote to ${m.mailbox} on ${melbourneWords(m.receivedAt)}, and only you can do what it asks.`
      : kind === 'reminder'
        ? `This is still open, and its deadline is near.`
        : `Its deadline passed at ${deadline} and it is not marked handled. If it can still be done, the message or the account will say how.`
  const deadlineLine = `Deadline: ${deadline} Melbourne, ${m.deadlineStated ? 'as the message states' : 'our approved answer time; the message states none'}.`
  const open = m.webLink ? `Open the message: ${m.webLink}` : `Open ${m.mailbox} and find it by its subject.`
  const lines = [
    'Hi Lawal,',
    '',
    opening,
    '',
    `The message: ${m.subject ?? '(no subject)'}`,
    `The step: ${m.step}.`,
    deadlineLine,
    open,
    `When it is done, mark it handled here, and nothing more is sent about it: ${adminUrl}`,
    '',
    'EventLinqs business inbox',
  ]
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const html =
    `<p>Hi Lawal,</p><p>${escape(opening)}</p>` +
    `<p><strong>The message:</strong> ${escape(m.subject ?? '(no subject)')}<br/><strong>The step:</strong> ${escape(m.step)}.<br/><strong>${escape(deadlineLine)}</strong></p>` +
    `<p>${m.webLink ? `<a href="${escape(m.webLink)}">Open the message</a>` : escape(open)}</p>` +
    `<p>When it is done, <a href="${escape(adminUrl)}">mark it handled here</a>, and nothing more is sent about it.</p><p>EventLinqs business inbox</p>`
  return { subject, text: lines.join('\n'), html }
}
