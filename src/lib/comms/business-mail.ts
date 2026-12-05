import { answerAt, type AnswerClass } from '@/lib/outreach/answer-timing'
import { midnightIn } from '@/lib/dates/zone-midnight'
import { CANONICAL_HOST } from '@/lib/site-url'
import { getSenderDomain } from '@/lib/email/sender'

/**
 * EVERY MESSAGE IN THE BUSINESS MAILBOXES, READ AND CLASSED (Lawal's master order, section 9, 5 December 2026 12:26: "Every
 * inbound message is read and classed"). The incident it answers: TikTok for Business wrote to hello@ on 4 December at
 * 21:18 Melbourne with a code valid for 48 hours, and the inbox run, built for organisers' replies, kept it as unmatched and
 * told no one (lessons register row 49). Pure: it reads the sender's domain, the sender's authentication as our mail server
 * recorded it, and the words; it decides the class, the platform, the deadline and whether only Lawal can act.
 *
 * What a person must never be led into: a message that claims a platform but fails the platform's own sender
 * authentication (DMARC) is SUSPICIOUS, never an action for Lawal, and no step ever carries a link from a message's body:
 * the only links are the message's own place in our mailbox and the admin.
 */

export const BUSINESS_CLASSES = [
  'account_action',
  'unrequested',
  'legal',
  'customer',
  'organiser_or_partner',
  'enquiry',
  'supplier',
  'platform_notice',
  'own_system',
  'suspicious',
  'noise',
] as const
export type BusinessClass = (typeof BUSINESS_CLASSES)[number]

/** The classes that become a task with a due time, and stay in the admin until a person marks them handled. */
export const TASK_CLASSES: ReadonlySet<BusinessClass> = new Set(['account_action', 'legal', 'customer', 'organiser_or_partner', 'enquiry', 'suspicious'])

/** The classes told to Lawal by notice: what only he can do, and an account code nothing of ours asked for. */
export const NOTICE_CLASSES: readonly BusinessClass[] = ['account_action', 'unrequested', 'legal']

/**
 * OUR OWN RECORD OF REQUESTS (master order section 9 amendment, 12:39 of 5 December 2026, on Lawal's 12:31: "Before any
 * verification code, sign in alert, password reset or account confirmation is shown to Lawal, the engine matches it
 * against its own record of who requested it ... Matched: a task with its deadline ... Unmatched: reported to Lawal at
 * once as UNREQUESTED, with the advice not to enter the code or click anything, plus a security check of that account if
 * one exists. Never presented as a task."; lessons register row 53). The record is public.platform_requests, written
 * from /admin/accounts when a person or a window asks a platform for one. Nothing of ours asks a platform by itself: a
 * search of src on 5 December 2026 found only our own site's sign in (magic link, password reset, the admin's second
 * factor), and the action ledger's kinds hold no request to a platform. A record that cannot be read matches nothing, so
 * every code is then UNREQUESTED: the safe side.
 */
export type PlatformRequest = { readonly platform: string; readonly at: string }
/** A request answers a message that arrives within this long after it. */
export const REQUEST_MATCH_MS = 30 * 60_000

/** True when a request to this platform, made at most REQUEST_MATCH_MS before the message, explains it. */
export function requestedByUs(platform: string, receivedAt: string, requests: readonly PlatformRequest[]): boolean {
  const received = Date.parse(receivedAt)
  return requests.some((r) => r.platform === platform && received >= Date.parse(r.at) && received - Date.parse(r.at) <= REQUEST_MATCH_MS)
}

/**
 * The checks of ours that watch a platform's connection (src/lib/health/checks.ts, results at /admin/health); a platform
 * not named here has none, and the notice says so.
 */
export const SECURITY_CHECKS: Readonly<Record<string, string>> = { Stripe: 'payment', Supabase: 'database', Resend: 'email' }

/** The security line for an unrequested code: the check of ours that watches the account, or that none does. */
export function securityLine(platform: string): string {
  const check = SECURITY_CHECKS[platform]
  return check
    ? `Our own ${check} check watches the ${platform} connection on every health run; read its latest result at /admin/health`
    : `No check of ours watches the ${platform} account. If you did not ask ${platform} yourself, change its password in ${platform} itself`
}

/**
 * EventLinqs' platform accounts, by the domains their mail comes from. Built from the business mailboxes themselves (the
 * senders of production's received messages, EVIDENCE/EL-5DEC/inbox/inbox-read-4.txt, read 5 December 2026) and the
 * accounts section 9 names; a domain is matched whole or as a parent (mail.instagram.com is Instagram).
 */
export const PLATFORMS: readonly { readonly name: string; readonly domains: readonly string[] }[] = [
  { name: 'TikTok', domains: ['tiktok.com', 'tiktok-for-business.com'] },
  { name: 'Instagram', domains: ['instagram.com'] },
  { name: 'Facebook', domains: ['facebookmail.com', 'facebook.com'] },
  { name: 'Meta', domains: ['meta.com', 'metamail.com'] },
  { name: 'Google', domains: ['google.com'] },
  { name: 'Microsoft', domains: ['microsoft.com', 'microsoftonline.com', 'office.com'] },
  { name: 'Resend', domains: ['resend.com', 'resend.dev'] },
  { name: 'Stripe', domains: ['stripe.com'] },
  { name: 'Vercel', domains: ['vercel.com'] },
  { name: 'GitHub', domains: ['github.com'] },
  { name: 'Supabase', domains: ['supabase.com', 'supabase.io'] },
  { name: 'Sentry', domains: ['getsentry.com', 'sentry.io'] },
  { name: 'Upstash', domains: ['upstash.com'] },
  { name: 'Blotato', domains: ['blotato.com'] },
]

/** Partners and data providers that write to us (the same read): a person answers them. */
const PARTNERS: readonly { readonly name: string; readonly domains: readonly string[] }[] = [
  { name: 'ATDW', domains: ['atdw.com.au'] },
  { name: 'Bandsintown', domains: ['bandsintown.com'] },
]
const SUPPLIERS: readonly { readonly name: string; readonly domains: readonly string[] }[] = [{ name: 'Australia Post', domains: ['auspost.com.au'] }]
// Our own domains are read where each lives once (guard canonical-host): the mail domain from sender.ts, at call time as
// it reads EMAIL_FROM, and the site's domain from site-url.ts.
const ownDomains = (): readonly string[] => [getSenderDomain(), CANONICAL_HOST.replace(/^www\./, '')]
/** Machine reports about our own mail (DMARC aggregate reports and the like): read, classed, never a task. */
const REPORT_SENDERS = /(^|\.)(mimecastreport\.com)$|^dmarc\./i

export type BusinessMail = {
  readonly fromAddress: string
  readonly subject: string
  readonly text: string
  readonly receivedAt: string
  /** Header name, lower case, to its value, as the Graph reader gives them. */
  readonly headers: Readonly<Record<string, string>>
  /** Our record of requests to platforms (public.platform_requests, read once per inbox run); none given matches nothing. */
  readonly requests?: readonly PlatformRequest[]
}

export type BusinessVerdict = {
  readonly klass: BusinessClass
  /** The platform, partner or supplier the message is from, by name; null for a person or an unknown sender. */
  readonly from: string | null
  /** The deadline: the one the message states, else the approved response time for its class; null when no task. */
  readonly deadlineAt: string | null
  readonly deadlineStated: boolean
  /** Only Lawal can do it: a sign in, a verification code, a payment, accepting terms, a legal answer. */
  readonly onlyLawal: boolean
  /** The step, in words, for the task and the notice; null when no task. */
  readonly step: string | null
  /** Why it is in its class, in a few words. */
  readonly why: string
  /** False when our mail server recorded that the sender failed its domain's DMARC; null when nothing was recorded. */
  readonly senderVerified: boolean | null
}

export function domainOf(address: string): string {
  const at = address.trim().toLowerCase().lastIndexOf('@')
  return at < 0 ? '' : address.trim().toLowerCase().slice(at + 1)
}

function nameByDomain(domain: string, list: readonly { readonly name: string; readonly domains: readonly string[] }[]): string | null {
  for (const p of list) if (p.domains.some((d) => domain === d || domain.endsWith(`.${d}`))) return p.name
  return null
}

/** The platform a sender's domain belongs to, or null. */
export function platformOf(address: string): string | null {
  return nameByDomain(domainOf(address), PLATFORMS)
}

/**
 * The sender's authentication as our mail server recorded it (Authentication-Results, RFC 8601): false on dmarc=fail,
 * true on dmarc=pass, null when the header says neither.
 */
export function senderVerifiedOf(headers: Readonly<Record<string, string>>): boolean | null {
  const results = `${headers['authentication-results'] ?? ''} ${headers['arc-authentication-results'] ?? ''}`
  if (/\bdmarc=fail\b/i.test(results)) return false
  if (/\bdmarc=pass\b/i.test(results)) return true
  return null
}

// The words. Each is read from the subject and the first part of the body, where a notice states its point.
const CODE =
  /\b(verification code|verify (your|this|the)\b|confirm (your|this) (email|account|identity|address|device)|one[- ]time (code|passcode|password)|security code|login code|sign[- ]in code|passcode|two[- ]factor|2fa|\d{4,8} is your\b|your (\w+ )?code (is|:))/i
const SIGN_IN = /\b(new sign[- ]in|sign[- ]in attempt|unusual (sign[- ]in|login|activity)|new login|password (reset|change|expir)|reset your password|suspicious (activity|login))\b/i
const MONEY = /\b(payment (failed|declined|unsuccessful|was not|could not|is overdue|due)|card (was )?(declined|expired|expires|expiring)|past due|overdue|update your (payment|billing|card)|billing (issue|problem|failed)|unpaid|insufficient funds)\b/i
const AT_STAKE =
  /\b(suspend(ed|ion)?|disabled|restricted|deactivat(ed|ion)|will be (paused|deleted|removed|closed)|has been (paused|locked)|locked|action required|requires? your (action|attention)|expires? (on|in|soon)|expiring|renew(al)?|policy (violation|update|change)|terms (of service )?(update|change)|accept the (new )?terms|appeal|review your account|verification (required|pending|request))\b/i
const LEGAL =
  /\b(legal notice|letter of demand|solicitors?|lawyers?|attorneys?|subpoena|court|tribunal|infring(e|ement|ing)|copyright (claim|complaint|notice)|dmca|cease and desist|privacy complaint|oaic|acma|accc|fair trading|defamat(ion|ory))\b/i
const CUSTOMER = /\b(refund|my tickets?|ticket (order|purchase)|order (number|no\.?|#)|my (order|booking)|i (was|have been) charged|charged twice|can(no|')?t find my tickets?|transfer my tickets?|cancel my (order|booking|tickets?))\b/i
const ORGANISER = /\b(my event|our event|list (my|our|an?) event|sell tickets|ticketing for|our (gig|show|festival|venue)|i run|we run|promoter|event organiser)\b/i
const INVOICE = /\b(invoice|receipt|statement|tax invoice)\b/i
const BULK = /\b(unsubscribe|newsletter|webinar|% off|limited time|special offer)\b/i

const UNIT_MS: Readonly<Record<string, number>> = { minute: 60_000, min: 60_000, hour: 3_600_000, hr: 3_600_000, day: 86_400_000 }
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const ZONE = 'Australia/Melbourne'

function unitMs(word: string): number {
  const w = word.toLowerCase().replace(/s$/, '')
  return UNIT_MS[w] ?? UNIT_MS[w.slice(0, 3)] ?? 0
}

/** The Melbourne midnight that begins a calendar date: a stated date is taken at its earliest, so no reminder is late. */
function melbourneDayStart(year: number, month: number, day: number): Date {
  return midnightIn(new Date(Date.UTC(year, month, day, 12)), ZONE)
}

/**
 * The deadline the message states, or null: a duration from its arrival ("valid for 48 hours", "expires in 10 minutes",
 * "within 7 days") or a date beside a deadline word ("by 12 December 2026", "expires on December 12, 2026"). The earliest
 * after its arrival wins.
 */
export function statedDeadline(words: string, receivedAt: string): Date | null {
  const received = Date.parse(receivedAt)
  if (!Number.isFinite(received)) return null
  const found: number[] = []
  const durations = /\b(?:valid|expires?|expiring|good|active|available)\s+(?:for|in|within)\s+(?:the\s+next\s+)?(\d{1,3})\s*(minutes?|mins?|hours?|hrs?|days?)\b|\bwithin\s+(\d{1,3})\s*(hours?|days?)\b/gi
  for (const m of words.matchAll(durations)) {
    const n = Number(m[1] ?? m[3])
    const ms = unitMs(m[2] ?? m[4] ?? '')
    if (n > 0 && ms > 0) found.push(received + n * ms)
  }
  const monthWords = MONTHS.join('|')
  const dayFirst = new RegExp(String.raw`\b(?:by|before|on|until|expires?|due|deadline:?)\s+(?:\w+day,?\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(${monthWords})\s+(\d{4})\b`, 'gi')
  const monthFirst = new RegExp(String.raw`\b(?:by|before|on|until|expires?|due|deadline:?)\s+(?:\w+day,?\s+)?(${monthWords})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b`, 'gi')
  for (const m of words.matchAll(dayFirst)) found.push(melbourneDayStart(Number(m[3]), MONTHS.indexOf(m[2].toLowerCase()), Number(m[1])).getTime())
  for (const m of words.matchAll(monthFirst)) found.push(melbourneDayStart(Number(m[3]), MONTHS.indexOf(m[1].toLowerCase()), Number(m[2])).getTime())
  const after = found.filter((t) => t > received)
  return after.length > 0 ? new Date(Math.min(...after)) : null
}

/** Each task class's approved answer time (COMMUNICATION-RESPONSE-TIMES-25NOV.md, as answer-timing.ts holds it). */
const ANSWER_CLASS: Readonly<Partial<Record<BusinessClass, AnswerClass>>> = {
  customer: 'letter',
  organiser_or_partner: 'sale',
  enquiry: 'general',
  account_action: 'general',
  legal: 'general',
  suspicious: 'general',
}

/** The due time when the message states none: the latest of its class's approved time, inside the answering hours. */
export function dueByResponseTime(klass: BusinessClass, receivedAt: string): Date | null {
  const answer = ANSWER_CLASS[klass]
  if (!answer) return null
  const at = new Date(receivedAt)
  return answerAt({ receivedAt: at, klass: answer, now: at, random: 1 })
}

function stepFor(klass: BusinessClass, from: string | null, words: string): string | null {
  const who = from ?? 'the sender'
  switch (klass) {
    case 'account_action':
      if (MONEY.test(words)) return `Open the ${who} message and settle the payment it names yourself; nothing is paid by the engine`
      return `Open the ${who} message and do what it asks of the account yourself, before its deadline`
    case 'unrequested':
      return `UNREQUESTED: nothing in our record of requests asked ${who} for a code, a sign in or a reset. Do not enter the code or click anything in it. ${securityLine(who)}`
    case 'legal':
      return 'Open the message and decide the answer yourself; no reply goes until you have'
    case 'suspicious':
      return `Do not act on it: it claims to be from ${who} but failed ${who}'s own sender check. Look at it in the mailbox and mark it handled`
    case 'customer':
      return 'Answer the buyer within the approved time: find their order and reply from the mailbox it reached'
    case 'organiser_or_partner':
      return from ? `Answer ${from} within the approved time from the mailbox it reached` : 'Answer the organiser within the approved time from the mailbox it reached'
    case 'enquiry':
      return 'Read it and answer within the approved time from the mailbox it reached'
    default:
      return null
  }
}

/** The class, the platform, the deadline, the step and whether only Lawal can act. */
export function classifyBusinessMail(m: BusinessMail): BusinessVerdict {
  const domain = domainOf(m.fromAddress)
  const words = `${m.subject}\n${m.text.slice(0, 6000)}`
  const verified = senderVerifiedOf(m.headers)
  const platform = nameByDomain(domain, PLATFORMS)
  const partner = nameByDomain(domain, PARTNERS)
  const supplier = nameByDomain(domain, SUPPLIERS)
  const asksOfAccount = CODE.test(words) || SIGN_IN.test(words) || MONEY.test(words) || AT_STAKE.test(words)
  const verdict = (klass: BusinessClass, from: string | null, why: string, onlyLawal = false): BusinessVerdict => {
    const task = TASK_CLASSES.has(klass)
    const stated = task ? statedDeadline(words, m.receivedAt) : null
    const due = stated ?? (task ? dueByResponseTime(klass, m.receivedAt) : null)
    // An unrequested code is no task and has no deadline, but its notice carries its step: the advice and the security line.
    const step = task || klass === 'unrequested' ? stepFor(klass, from, words) : null
    return { klass, from, deadlineAt: due ? due.toISOString() : null, deadlineStated: stated !== null, onlyLawal, step, why, senderVerified: verified }
  }

  const own = ownDomains().some((d) => domain === d || domain.endsWith(`.${d}`))
  if (verified === false && (own || platform !== null || asksOfAccount)) {
    return verdict('suspicious', own ? 'EventLinqs' : platform, 'it failed its sender domain check (DMARC) while claiming a known sender or asking something of an account')
  }
  if (own) return verdict('own_system', 'EventLinqs', 'from our own domain: our own systems, read by their own checks')
  // Something at stake for the account (a payment, a suspension, terms to accept) is Lawal's to do. A code, a sign in or a
  // reset is matched against our own record of requests first (the 12:39 amendment; row 53): matched, it is a task with
  // its deadline; unmatched, it is UNREQUESTED, flagged to Lawal and never a task.
  if (platform && (MONEY.test(words) || AT_STAKE.test(words))) return verdict('account_action', platform, `${platform} asks something of the account`, true)
  if (platform && (CODE.test(words) || SIGN_IN.test(words))) {
    if (requestedByUs(platform, m.receivedAt, m.requests ?? [])) return verdict('account_action', platform, `${platform} answers a request in our record`, true)
    return verdict('unrequested', platform, `a code, sign in or reset from ${platform} that nothing in our record of requests asked for`)
  }
  if (LEGAL.test(words) && !BULK.test(words)) return verdict('legal', partner ?? supplier ?? platform, 'it speaks of a legal matter', true)
  if (platform) return verdict('platform_notice', platform, `a notice from ${platform} that asks nothing of the account`)
  if (REPORT_SENDERS.test(domain) || /^report domain:/i.test(m.subject)) return verdict('noise', null, 'a machine report about our mail')
  if (partner) return verdict('organiser_or_partner', partner, `${partner} writes as a partner`)
  if (supplier) return verdict('supplier', supplier, `a notice from ${supplier}`)
  const bulk = Boolean(m.headers['list-unsubscribe']) || /^(no-?reply|do-?not-?reply|notifications?|news|marketing)@/i.test(m.fromAddress.trim())
  if (CUSTOMER.test(words) && !bulk) return verdict('customer', null, 'a buyer asks about their tickets')
  if (ORGANISER.test(words) && !bulk) return verdict('organiser_or_partner', null, 'an organiser writes about their event')
  if (bulk) return verdict(INVOICE.test(words) ? 'supplier' : 'noise', null, INVOICE.test(words) ? 'an invoice or receipt from a service' : 'bulk mail that asks nothing')
  return verdict('enquiry', null, 'a person wrote to us')
}
