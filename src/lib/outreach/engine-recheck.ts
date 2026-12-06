import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { COLLECTOR_AGENT, robotsVerdict } from '@/lib/listings/collect'
import { FETCH_TIMEOUT_MS, type Fetcher } from '@/lib/listings/collect-run'
import { readPlatformOrganiserIds } from '@/lib/growth/platform-organiser'
import { AGAINST, FREE_MAIL, addressKind, addressesOn, domainOf, quoteFor, words } from './basis-find'
import { ACQ_GUIDE_CITIES } from './acq-target'
import { engineCheck, POOL_HOUR, POOL_MINUTE_FROM } from './basis-pool'
import { organiserCitySlugs } from './organiser-city'

/**
 * THE ENGINE READS AGAIN THE PAGES OF ADDRESSES IT HAS NOT CLEARED (the PM's 15:48 of 22 November 2026, F5; Lawal's
 * platform reliability directive of 15:13, sections 1 and 4: no workflow waits on a person when no human decision is
 * needed). The pool's own page check (./basis-pool.ts engineCheck) ran only for an address recorded new that night, so
 * every contact recorded before it, and every one it left unticked, waited for a person's tick indefinitely, and the self
 * queue refused their first letters forever.
 *
 * Each pool turn's second run (23:45) reads, for each such contact, the page its address was published on, under the
 * same robots rules, politely, one contact at a time, each in its own guard. Where the page still publishes the address,
 * at the organiser's own domain or a free mail provider, with no statement against messages, and the organiser runs
 * events in a guide city, engineCheck saves the page with its sha256 and ticks the contact, by the engine. Otherwise the
 * exact reason is recorded on the contact (engine_check_note, migration 20261122160001) with the day, and the contact is
 * read again next turn: it stays in the CRM, simply not yet eligible for email marketing. A statement against messages
 * is quoted as it reads on the page.
 */

export type UntickedContact = {
  readonly contactId: string
  readonly organiserId: string
  readonly website: string | null
  readonly address: string
  readonly pageUrl: string
  readonly inGuideCity: boolean
  /** Whether any road placed the organiser in a city at all (a guide city or another). */
  readonly cityKnown?: boolean
  /** The https page the organiser was found running events on (organisers.found_on), the relevance evidence when no city is known. */
  readonly eventsSeenOn?: string | null
  /** The Melbourne day the engine last read this contact's page (engine_checked_on), or null when it never has. */
  readonly checkedOn?: string | null
}

export type RecheckOutcome = { readonly contactId: string; readonly address: string; readonly outcome: string }

export interface RecheckStore {
  /** Every contact the engine has not cleared itself; with `only`, those of them among the contacts named. */
  unticked(only?: readonly string[]): Promise<UntickedContact[]>
  /** The contacts a drafted first letter is held for, waiting to queue. */
  waitingLetters?(): Promise<readonly string[]>
  /** The engine's check with the page as read: 'checked' once the copy is saved and the contact ticked. */
  check(r: { organiserId: string; address: string; pageUrl: string; pageHtml: string; inGuideCity: boolean; eventsSeenOn?: string | null; kind: 'own domain' | 'free mail'; quote: string }): Promise<'checked' | 'left'>
  /** The reason the engine could not clear it, or that it did, with the day. */
  note(contactId: string, note: string, day: string): Promise<void>
  /** A verdict about the address itself, applied to the contact's held first letters (row 166): what was done, or null when none is held. */
  releaseHeld?(c: UntickedContact, verdict: string): Promise<string | null>
}

export const RECHECK_PER_TURN = 40

const melbourneDay = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)

async function get(fetcher: Fetcher, url: string): Promise<{ status: number | null; body: string; url: string }> {
  try {
    const res = await fetcher(url, { headers: { 'User-Agent': COLLECTOR_AGENT, Accept: 'text/html' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    return { status: res.status, body: res.status >= 200 && res.status < 300 ? await res.text() : '', url }
  } catch {
    return { status: null, body: '', url }
  }
}

/** Why the engine cannot clear this address from its page as read, or null when it can. Pure. */
export function recheckRefusal(c: UntickedContact, html: string): string | null {
  const pageWords = words(html)
  const against = AGAINST.map((re) => pageWords.match(re)).find((m) => m !== null)
  if (against) return `a statement against messages on its page: "${against[0]}"`
  if (!addressesOn(html).includes(c.address.toLowerCase())) return 'its page no longer publishes the address'
  const site = c.website ? domainOf(c.website) : null
  const domain = (c.address.split('@')[1] ?? '').toLowerCase()
  const kind = site ? addressKind(c.address, site) : FREE_MAIL.has(domain) ? 'free mail' : null
  if (kind === null) return 'the organiser has no website on record to judge the address against'
  if (kind === 'another domain') return `another organisation's domain (${domain}), not theirs`
  // THE THIRD CONDITION, THAT THE LETTER IS RELEVANT TO THEM: they run events. In a guide city by a road, as before; with no
  // city on record (row 90, Lawal's 23:55 of 5 December 2026: city is optional, never a refusal), by the page they were
  // found running events on. A known city outside the four guide cities is outside the general letter's cohort.
  if (!c.inGuideCity) {
    if (c.cityKnown === true) return 'its city is outside the four guide cities the general letter serves'
    if (!c.eventsSeenOn || !/^https:\/\/\S+$/i.test(c.eventsSeenOn)) return 'no road places the organiser in a city, and no page on record shows the events it runs'
  }
  return null
}

/**
 * A HELD LETTER IS NEVER LEFT WITHOUT A WAY ON (lessons register row 166; LAW 57, complete autonomous execution: reroute is
 * one of the engine's paths, and the customer is never the recovery). A verdict about the address itself (its page no
 * longer publishes it, it is at another organisation's domain, or the page it was published on is gone, 404 or 410) left
 * its held first letter with no terminal path, and while that letter was held the database refused every other address
 * of the same organiser (outreach_touch_is_lawful lines 81 and 82: "refused: this organiser is already being contacted
 * through %."). Production, 6 December 2026: Seanchai Irish Pub's letter held from 5 December 17:15 UTC on "its page no
 * longer publishes the address", its second published address refused at every turn. Such a verdict now voids the held
 * letter, the verdict its reason, when the organiser has another address never written to; the planner drafts that one in
 * its next turn through every check again. Nothing was sent, so the one contact rule holds. With no other address the
 * letter stays held and is read again, never dropped. A verdict about the organiser (a statement against messages, no
 * website, its city) never releases: every address of theirs meets it. Reversal condition: a held first letter voided
 * while its address passed the engine's check, or while the organiser had no other unwritten address.
 */
export function reroutes(outcome: string): boolean {
  return outcome === 'its page no longer publishes the address' || outcome.startsWith("another organisation's domain (") || /^the page answered (404|410)$/.test(outcome)
}

/** What an address verdict does to a contact's held first letters, given the organiser's other addresses. Pure. */
export function releaseDecision(
  heldIds: readonly string[],
  others: readonly { readonly id: string; readonly written: boolean }[],
  verdict: string,
): { readonly void: readonly string[]; readonly why: string } | { readonly keep: string } | null {
  if (heldIds.length === 0) return null
  if (!others.some((o) => !o.written)) return { keep: 'its held first letter stays held, since the organiser has no other unwritten address; it is read again next turn' }
  return { void: [...heldIds], why: `${verdict}: voided by the engine so the organiser's next unwritten address is drafted in the next turn, through every check again (lessons register row 166)` }
}

/** One turn: up to `cap` unticked contacts, each read once, each in its own guard; no new read past the deadline. */
export async function recheckUnticked(store: RecheckStore, fetcher: Fetcher, now: Date, deadline: number, options: { cap?: number; pauseMs?: number } = {}): Promise<RecheckOutcome[]> {
  const cap = options.cap ?? RECHECK_PER_TURN
  return recheckContacts(store, fetcher, (await store.unticked()).slice(0, cap), now, deadline, options.pauseMs ?? 1000)
}

/**
 * MONDAY IS PREPARED NOW, NEVER LEFT FOR THE NIGHT (Lawal's final directive of 6 December 2026, 04:26, section 11; the PM's
 * 04:40 (4)(a)). A drafted first letter on the published address basis queues only once the engine's own check of its
 * address is recorded (./self-queue.ts condition 4), and that check ran only in the 23:45 turn, so letters the engine
 * drafted in the morning waited the whole day to queue: on production two drafted at 04:15 on Sunday 6 December waited
 * for that night. Now every turn, before the self queue, the engine reads the page of each address a held first letter
 * waits on, the same read and the same check as the night's, at most once a Melbourne day for each address (a page read
 * today, cleared or not, waits for the 23:45 turn or tomorrow) and at most WAITING_RECHECK_PER_TURN a turn, politely, so
 * the letter queues in the same turn for the next send window. Only the send waits for the weekend (LAW 55): preparing,
 * checking and queuing never do.
 */
export const WAITING_RECHECK_PER_TURN = 10

/** How long after a run's start the waiting letters' reads may begin: the run's other steps keep the rest of its time. */
export const WAITING_RECHECK_BUDGET_MS = 90_000

/** Whether this turn reads the waiting letters' pages: every turn but the night's two pool turns (23:30 and 23:45 in Melbourne), which read their own. Pure. */
export function readsWaitingThisTurn(now: Date, zone = 'Australia/Melbourne'): boolean {
  const parts = new Intl.DateTimeFormat('en-AU', { timeZone: zone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now)
  const hour = Number(parts.find((p) => p.type === 'hour')?.value)
  const minute = Number(parts.find((p) => p.type === 'minute')?.value)
  return !(hour === POOL_HOUR && minute >= POOL_MINUTE_FROM && minute < POOL_MINUTE_FROM + 30)
}

/** Whether a contact's page is read this turn for the letter waiting on it: a letter waits, and it was not read today. Pure. */
export function waitingDue(c: UntickedContact, waiting: ReadonlySet<string>, day: string): boolean {
  return waiting.has(c.contactId) && (c.checkedOn ?? null) !== day
}

export async function recheckWaiting(store: RecheckStore, fetcher: Fetcher, now: Date, deadline: number, options: { cap?: number; pauseMs?: number } = {}): Promise<RecheckOutcome[]> {
  if (!store.waitingLetters) return []
  const waiting = [...new Set(await store.waitingLetters())]
  if (waiting.length === 0) return []
  const day = melbourneDay(now)
  const due = (await store.unticked(waiting)).filter((c) => waitingDue(c, new Set(waiting), day))
  return recheckContacts(store, fetcher, due.slice(0, options.cap ?? WAITING_RECHECK_PER_TURN), now, deadline, options.pauseMs ?? 1000)
}

async function recheckContacts(store: RecheckStore, fetcher: Fetcher, contacts: readonly UntickedContact[], now: Date, deadline: number, pauseMs: number): Promise<RecheckOutcome[]> {
  const day = melbourneDay(now)
  const out: RecheckOutcome[] = []
  for (const c of contacts) {
    if (Date.now() >= deadline) break
    let outcome: string
    try {
      outcome = await readOne(store, fetcher, c, pauseMs)
    } catch (error) {
      outcome = `the read failed: ${error instanceof Error ? error.message : String(error)}`
    }
    // Row 166: a verdict about the address itself releases its held first letter to the organiser's next address. Its own guard.
    if (store.releaseHeld && reroutes(outcome)) {
      try {
        const done = await store.releaseHeld(c, outcome)
        if (done) outcome = `${outcome}; ${done}`
      } catch (error) {
        outcome = `${outcome}; its held first letter could not be released: ${error instanceof Error ? error.message : String(error)}`
      }
    }
    try {
      await store.note(c.contactId, outcome === 'checked' ? 'cleared by the engine: its page saved with its sha256' : outcome, day)
    } catch (error) {
      outcome = `${outcome}; the note could not be kept: ${error instanceof Error ? error.message : String(error)}`
    }
    out.push({ contactId: c.contactId, address: c.address, outcome })
  }
  return out
}

/**
 * A published page as read now, under its robots rules, once, politely; or why it was not read. `lasting` says whether
 * the reason is the page's own (an address that is not one, not https, robots barring it, the page gone with 404 or 410)
 * or the moment's (no answer, a refusal to answer, a server fault), which the next read may not meet. Shared by this
 * turn and by the sender's read at the minute a letter would leave (./send-recheck.ts).
 */
export async function readPublishedPage(
  fetcher: Fetcher,
  pageUrl: string,
  pauseMs: number,
): Promise<{ readonly html: string } | { readonly why: string; readonly lasting: boolean }> {
  let at: URL
  try {
    at = new URL(pageUrl)
  } catch {
    return { why: 'its recorded page is not an address', lasting: true }
  }
  if (at.protocol !== 'https:') return { why: 'its recorded page is not read over https', lasting: true }
  const robots = await get(fetcher, `${at.origin}/robots.txt`)
  if (robots.status === null || robots.status === 403 || robots.status === 429 || robots.status >= 500) return { why: `robots.txt answered ${robots.status ?? 'nothing'}: not read`, lasting: false }
  if (robotsVerdict(robots.status, robots.body, at.pathname + at.search) === 'disallowed') return { why: 'its robots.txt does not allow the page to be read', lasting: true }
  if (pauseMs > 0) await new Promise((r) => setTimeout(r, pauseMs))
  const page = await get(fetcher, pageUrl)
  if (!page.body) return { why: `the page answered ${page.status ?? 'nothing'}`, lasting: page.status === 404 || page.status === 410 }
  return { html: page.body }
}

async function readOne(store: RecheckStore, fetcher: Fetcher, c: UntickedContact, pauseMs: number): Promise<string> {
  const page = await readPublishedPage(fetcher, c.pageUrl, pauseMs)
  if ('why' in page) return page.why
  const refusal = recheckRefusal(c, page.html)
  if (refusal) return refusal
  const site = c.website ? domainOf(c.website) : null
  const kind = site ? (addressKind(c.address, site) as 'own domain' | 'free mail') : 'free mail'
  const checked = await store.check({ organiserId: c.organiserId, address: c.address, pageUrl: c.pageUrl, pageHtml: page.html, inGuideCity: c.inGuideCity, eventsSeenOn: c.inGuideCity ? null : (c.eventsSeenOn ?? null), kind, quote: quoteFor(words(page.html), c.address) })
  return checked === 'checked' ? 'checked' : 'the page copy or the tick could not be saved'
}

type Db = SupabaseClient<Database>

/**
 * The store over production's rows: the contacts the engine has not cleared itself (unticked, or ticked by a person only),
 * least recently read first, the platform's own never.
 */
export function engineRecheckStore(db: Db): RecheckStore {
  return {
    async unticked(only) {
      if (only && only.length === 0) return []
      let read = db
        .from('organiser_contacts')
        .select('id, organiser_id, address, published_on_url, engine_checked_on, organisers(id, website_url, found_on, organisation_id)')
      if (only) read = read.in('id', [...only])
      const { data, error } = await read
        .eq('channel', 'email')
        .eq('basis', 'conspicuous_publication')
        /* EVERY ADDRESS THE ENGINE HAS NOT CLEARED ITSELF (Lawal, 5 December 2026, 19:42 (1): "The engine's own recorded
           check against Spam Act 2003 Schedule 2 clause 4, per address, automatically"): unticked, or ticked by a person
           only. Read on production at 21:42 that night: 60 addresses a person ticked had no engine check at all, because
           this read took unticked addresses alone. One the engine cleared (page_checked_by 'engine') is not read again
           here; the sender reads its page again at send (./send-recheck.ts). */
        .or('no_marketing_statement_checked.eq.false,page_checked_by.is.null,page_checked_by.neq.engine')
        .not('published_on_url', 'is', null)
        .order('engine_checked_on', { ascending: true, nullsFirst: true })
        .limit(500)
      if (error) throw new Error(`the unticked contacts could not be read: ${error.message}`)
      const platform = await readPlatformOrganiserIds(db)
      type Row = { id: string; organiser_id: string; address: string; published_on_url: string; engine_checked_on: string | null; organisers: { id: string; website_url: string | null; found_on: string | null; organisation_id: string | null } | null }
      const rows = ((data ?? []) as unknown as Row[]).filter((r) => r.organisers && !platform.has(r.organiser_id))
      const cities = await organiserCitySlugs(
        db,
        rows.map((r) => ({ id: r.organiser_id, found_on: r.organisers?.found_on ?? null, organisation_id: r.organisers?.organisation_id ?? null })),
        new Date(),
      ).catch((error: unknown) => {
        // An unread city is never read as no city (Lawal's 21:37 of 5 December 2026, section 18: unknown is not zero):
        // the turn says why, and the next turn reads again.
        throw new Error(`the organisers' cities could not be read: ${error instanceof Error ? error.message : String(error)}`)
      })
      return rows.map((r) => ({
        contactId: r.id,
        organiserId: r.organiser_id,
        website: r.organisers?.website_url ?? null,
        address: String(r.address).toLowerCase(),
        pageUrl: r.published_on_url,
        inGuideCity: ACQ_GUIDE_CITIES.includes(cities.get(r.organiser_id) ?? ''),
        cityKnown: cities.has(r.organiser_id),
        eventsSeenOn: r.organisers?.found_on && /^https:\/\/\S+$/i.test(r.organisers.found_on) ? r.organisers.found_on : null,
        checkedOn: r.engine_checked_on ?? null,
      }))
    },
    check(r) {
      return engineCheck(db, r)
    },
    async note(contactId, note, day) {
      const { error } = await db.from('organiser_contacts').update({ engine_check_note: note.slice(0, 500), engine_checked_on: day }).eq('id', contactId)
      if (error) throw new Error(error.message)
    },
    // Row 166: the contact's held general first letters (ACQ, step 1, cadence), the organiser's other addresses and whether
    // each was ever written to (any touch, as the planner's pool counts it); the void only while each letter is still held.
    async releaseHeld(c, verdict) {
      const held = await db.from('outreach_touches').select('id').eq('contact_id', c.contactId).eq('state', 'held').eq('step', 1).eq('purpose', 'cadence').eq('comms_category', 'ACQ')
      if (held.error) throw new Error(`its held first letters could not be read: ${held.error.message}`)
      const heldIds = (held.data ?? []).map((t) => t.id as string)
      if (heldIds.length === 0) return null
      const others = await db.from('organiser_contacts').select('id').eq('organiser_id', c.organiserId).eq('channel', 'email').neq('basis', 'none').neq('id', c.contactId)
      if (others.error) throw new Error(`the organiser's other addresses could not be read: ${others.error.message}`)
      const ids = (others.data ?? []).map((o) => o.id as string)
      const touched = ids.length > 0 ? await db.from('outreach_touches').select('contact_id').in('contact_id', ids) : { data: [] as { contact_id: string }[], error: null }
      if (touched.error) throw new Error(`the other addresses' letters could not be read: ${touched.error.message}`)
      const written = new Set((touched.data ?? []).map((t) => t.contact_id as string))
      const decision = releaseDecision(heldIds, ids.map((id) => ({ id, written: written.has(id) })), verdict)
      if (decision === null) return null
      if ('keep' in decision) return decision.keep
      const voided = await db.from('outreach_touches').update({ state: 'void', void_reason: decision.why }).in('id', [...decision.void]).eq('state', 'held').select('id')
      if (voided.error) throw new Error(`its held first letter could not be voided: ${voided.error.message}`)
      return `its held first letter voided (${(voided.data ?? []).length}); the organiser's next unwritten address is drafted in the next turn`
    },
  }
}
