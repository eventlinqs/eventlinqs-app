/**
 * THE RULES EVERY ORGANISER MESSAGE PASSES, AND THE FILLING OF A TEMPLATE (window 6, 28 October 2026).
 *
 * The rules are the project manager's, binding, in C:\dev\START-16OCT\EVENTLINQS-ORGANISER-MESSAGES-28OCT.md: "opens
 * Hi [first name], or Hi [venue] team,; one true line from the listing; you/your outnumber we/our; exactly one
 * question; no ROI claims, no promises of sales or reach; email body under 125 words, DM under 60; Lawal's full
 * signature ... and an unsubscribe line on every email; DMs end Lawal, EventLinqs (reply stop and I won't message
 * again); no em or en dashes; no exclamation marks; never I'm Lawal from, never we're new, never rules for the
 * recipient." A draft that fails any is HELD with the rule named (the project manager's 20:10), never sent; the
 * database refuses to queue or send a message whose held_because is not empty (20261028213001).
 *
 * THE NUMERICAL RULES ARE GONE (Lawal, 20:45 of 22 November 2026, adopting C:\dev\START-16OCT\COMMS-STANDARD-REVIEW-22NOV.md:
 * "I would remove that numerical rule entirely ... Remove arbitrary numerical writing rules, including requirements that
 * 'you' must appear more frequently than 'we'. Evaluate communication by its actual quality and purpose, not superficial
 * word counts"; the PM's 20:47, item 1). The you and we count, the question counts and the 125 and 60 word limits are
 * removed; no count stands in for quality. What is law or fact stays: the greeting, no unfilled field (no invented fact),
 * no promise of sales or reach, the sender's signature and the unsubscribe line, no dashes, no exclamation marks.
 *
 * ONE READING, where the file's own texts would fail its own rules as written, said here so nobody re-derives it:
 * "A signature and an unsubscribe line on every email" wins over the shorter "Kind regards, Lawal" closings of
 * messages 7, 8 and 9: those are commercial messages too (Spam Act ss 17 and 18), and the database refuses an email
 * with no unsubscribe link.
 *
 * PURE: no database, no network. The template's text comes from its row (outreach_templates), never from here.
 */

import { PLATFORM_ENTITY } from '@/lib/legal/platform-entity'
import { templateForFields } from './letter-fields'

export type MessageChannel = 'email' | 'dm'
export type MessagePurpose = 'cadence' | 'relationship' | 'reply'

/** Lawal's signature, word for word from the messages file; the name and the ABN read from the one platform entity. */
export const LAWAL_SIGNATURE = [
  PLATFORM_ENTITY.legalName,
  `Founder, ${PLATFORM_ENTITY.tradingName}`,
  'eventlinqs.com.au',
  `ABN ${PLATFORM_ENTITY.abnFormatted}`,
  'Geelong, VIC, Australia',
].join('\n')

/** How a follow up and a reply sign: the name and the role, without the ABN block (the voice file's reply sign off). */
export const REPLY_SIGNATURE = [PLATFORM_ENTITY.legalName, `Founder, ${PLATFORM_ENTITY.tradingName}`].join('\n')

/** How every DM ends, word for word. */
export const DM_SIGN_OFF = "Lawal, EventLinqs (reply stop and I won't message again)"

/** Promises the file forbids: returns, sales, reach. Matched case-insensitively on word boundaries. */
const PROMISES = [
  /\bguarantee(d|s)?\b/i,
  /\bROI\b/,
  /\breturn on (your )?investment\b/i,
  /\b(more|extra|increase(d)?|boost(ed)?|double|grow) (your )?(sales|tickets sold|revenue|bookings|reach|audience)\b/i,
  /\bsell[- ]?out\b/i,
  /\breach (thousands|millions|\d[\d,]* people)\b/i,
]

/** Lines the file names as never. */
const NEVER = [
  { pattern: /\bI'?m Lawal from\b/i, rule: 'never "I\'m Lawal from"' },
  { pattern: /\bwe'?re (a )?new\b/i, rule: 'never "we\'re new"' },
]

/** Rules for the recipient: telling them what they must do. */
const INSTRUCTIONS = [/\byou (must|need to|have to|should)\b/i, /\bplease (ensure|make sure)\b/i, /\bmake sure (you|that)\b/i]

const PLACEHOLDER = /\[([^\]\n]{1,40})\]/g

export type Draft = {
  channel: MessageChannel
  purpose: MessagePurpose
  /** The cadence step, 1 to 3; null outside the cadence. */
  step: number | null
  subject: string | null
  /** The message from the greeting to the last line before the closing. */
  content: string
  /** The closing: "Kind regards," and the signature and unsubscribe line for an email; the sign-off for a DM. */
  closing: string
}

/** Every rule the draft fails, each named in plain words. Empty means it may queue. */
export function ruleFailures(draft: Draft): string[] {
  const failures: string[] = []
  const whole = `${draft.subject ?? ''}\n${draft.content}\n${draft.closing}`

  const unfilled = [...new Set([...whole.matchAll(PLACEHOLDER)].map((m) => m[1]))]
  if (unfilled.length > 0) failures.push(`a field could not be filled from verified facts: ${unfilled.map((f) => `[${f}]`).join(', ')}`)

  if (!/^Hi [^,\n]{1,80},/.test(draft.content)) failures.push('opens "Hi [first name]," or "Hi [venue] team,"')

  for (const p of PROMISES) if (p.test(whole)) failures.push('no ROI claims and no promises of sales or reach')
  for (const n of NEVER) if (n.pattern.test(whole)) failures.push(n.rule)
  for (const i of INSTRUCTIONS) if (i.test(draft.content)) failures.push('never rules for the recipient')

  if (draft.channel === 'email') {
    if (!draft.subject || draft.subject.trim().length < 3) failures.push('an email has a subject')
    // A first letter signs whole; every other message, a follow up, a reply or a relationship message, signs as Lawal
    // replies, without the ABN block (VOICE-EVENTLINQS.md: "Replies sign 'Kind regards, Lawal Adams, Founder, EventLinqs'
    // with no ABN block"; the gateway: first_sig for a first contact alone), exactly as renderTemplate signs it.
    const followUp = !(draft.purpose === 'cadence' && (draft.step ?? 1) <= 1)
    if (!draft.closing.includes(followUp ? REPLY_SIGNATURE : LAWAL_SIGNATURE)) failures.push(followUp ? "Lawal's reply signature on a follow up" : "Lawal's full signature on every email")
    if (!draft.closing.includes('https://www.eventlinqs.com.au/unsubscribe/outreach')) failures.push('an unsubscribe line on every email')
  } else if (!draft.closing.trim().endsWith(DM_SIGN_OFF)) {
    failures.push(`DMs end "${DM_SIGN_OFF}"`)
  }

  if (/[\u2013\u2014]/.test(whole)) failures.push('no em or en dashes')
  if (whole.includes('!')) failures.push('no exclamation marks')

  return [...new Set(failures)]
}

/**
 * Fill a template's [fields] from verified facts. A field with no value is left as written, so ruleFailures names it
 * and the draft is held: a message is never sent with a generic stand-in for a fact we do not have.
 */
/** A guide address's path, where a placeholder takes its field's slug form ('[city]' after it reads 'geelong'). */
export const GUIDE_PATH = '/city/'

export function fillTemplate(text: string, fields: Record<string, string | null | undefined>): string {
  return text.replace(PLACEHOLDER, (whole, name: string, offset: number) => {
    // Inside an address the field's slug is used, never its name: a link is never written with capitals or spaces
    // (Lawal's approved acq_first v1 reads 'eventlinqs.com.au/city/[city]'; the letters he approved read /city/geelong).
    const key = name.trim().toLowerCase()
    const inPath = text.slice(Math.max(0, offset - GUIDE_PATH.length), offset) === GUIDE_PATH
    const value = inPath ? fields[`${key} slug`] : fields[key]
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : whole
  })
}

/**
 * The unsubscribe line every email ends with: Lawal's own words from his sent mail (VOICE-EVENTLINQS.md), which the
 * communication gateway requires of a first message (voice-gate.ts OPT_OUT). Until 12 November 2026 it read "If you'd
 * rather not hear from me again", so every templated draft failed the gateway at the Sent press.
 */
export function unsubscribeLine(unsubscribeUrl: string): string {
  return `If you'd rather I didn't write again, just reply and say so, or unsubscribe here: ${unsubscribeUrl}`
}

/** The email closing: the template's own sign-off line, then the signature, then the unsubscribe line. */
export function emailClosing(signOff: string, unsubscribeUrl: string): string {
  return `${signOff}\n${LAWAL_SIGNATURE}\n\n${unsubscribeLine(unsubscribeUrl)}`
}

/** The whole body as stored and sent: content, a blank line, the closing. */
export function composeBody(draft: Pick<Draft, 'content' | 'closing'>): string {
  return `${draft.content.trim()}\n\n${draft.closing.trim()}`
}

/** Where the closing starts in a template: "Kind regards,", a bare [signature] line, or the DM sign-off. */
export function splitClosing(body: string): { content: string; closing: string } {
  const lines = body.split('\n')
  const at = lines.findIndex((line) => {
    const l = line.trim()
    return /^Kind regards,?$/.test(l) || l === '[signature]' || l === LAWAL_SIGNATURE.split('\n')[0] || l === DM_SIGN_OFF
  })
  if (at < 0) return { content: body.trim(), closing: '' }
  return { content: lines.slice(0, at).join('\n').trim(), closing: lines.slice(at).join('\n').trim() }
}

export type TemplateRow = { channel: MessageChannel; purpose: MessagePurpose; step: number | null; subject: string | null; body: string }

export type Rendered = Draft & { body: string; heldBecause: string[] }

/**
 * A template row filled for one contact: the signature and the unsubscribe line are the platform's, every other field
 * comes from verified facts. heldBecause names every rule the result fails; empty means it may queue.
 */
export function renderTemplate(template: TemplateRow, fields: Record<string, string | null | undefined>, unsubscribeUrl: string | null): Rendered {
  const all: Record<string, string | null | undefined> = {}
  for (const [k, v] of Object.entries(fields)) all[k.trim().toLowerCase()] = v
  // A reply signs as Lawal replies, without the ABN block (VOICE-EVENTLINQS.md; voice-gate.ts: 'replies sign without the
  // ABN block'). Until 25 November 2026 every reply template rendered the full signature, so no reply ever passed the
  // voice gate and every one waited for a person (the PM's 07:00 and 07:03). THE CLASS (WINDOW 5C, the same day): the
  // gateway wants the full block on a first contact alone (gateway.py: first_sig for 'first_contact', reply_sig for every
  // other category), so a relationship message to a partner (the results note, message 9) signs as Lawal replies too; its
  // sample was refused 'replies sign without the ABN block' at 14:5x until this.
  const firstContact = template.purpose === 'cadence' && (template.step ?? 1) <= 1
  all.signature = firstContact ? LAWAL_SIGNATURE : REPLY_SIGNATURE
  all.unsubscribe = unsubscribeUrl ? unsubscribeLine(unsubscribeUrl) : null
  // A template that writes its own unsubscribe line (acq_first v1) names only the address: '[unsubscribe link]'.
  all['unsubscribe link'] = unsubscribeUrl
  // An optional field with no value takes its own words out of the letter, never holds it (./letter-fields.ts, row 90).
  const subject = template.subject ? fillTemplate(templateForFields(template.subject, all).text, all) : null
  const { content, closing } = splitClosing(fillTemplate(templateForFields(template.body, all).text, all))
  const draft: Draft = { channel: template.channel, purpose: template.purpose, step: template.step, subject, content, closing }
  return { ...draft, body: composeBody(draft), heldBecause: ruleFailures(draft) }
}
