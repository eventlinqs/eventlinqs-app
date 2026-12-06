/**
 * AN APPROVED PLAY DRAFTS ITS OWN MESSAGES (window 6, 28 October 2026; the engine plan's FULL AUTOMATION: "Lawal
 * approves a PLAY once (the cohort rule, the template version, the daily cap), never each email").
 *
 * For each approved play, each run, within the day's cap (outreach_play_cap_today, migration 213001):
 *   1. FOLLOW-UPS FIRST, because they are bound to a day: step 2 from day 4 and step 3 from day 10 after step 1 went,
 *      for a contact who has not replied and may still be written to, from the template version the play approved.
 *   2. THEN FIRST MESSAGES to the play's cohort: email contacts with a whole basis, never written to before, at an
 *      organiser that runs a venue in one of the play's cities (cohort_rule.cities; none named means any city).
 * Each message is filled from verified facts and judged by every rule; one that fails is HELD with the rules named for
 * Lawal and does not count against the cap. Queued messages are spread ten minutes apart, so a day's sends do not
 * leave in one burst, and the sender only sends them inside the recipient's business hours.
 *
 * The database judges every draft again and refuses what it must; a refusal is reported in its words and the planner
 * moves on. Nothing here sends.
 */
import { AFTER_YOUR_NIGHT_STALE_DAYS, afterYourNightRefusal, afterYourNightResults, nightPartner } from './after-your-night'
import { readTheirNights } from './their-nights'
import { dayWords } from './twenty-letters'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { applyPublicEventVisibility } from '@/lib/events/public-visibility'
import { draftFromTemplate } from './drafts'
import { contextKeys } from './contact-policy'
import { draftSegmentALetter } from './segment-a-play'
import { draftLifecycleFollowUp } from './lifecycle-follow-up'
import { draftLifecycleLetter, lifecycleSlotBase } from './lifecycle-play'
import { isLifecycleKey, type LifecycleKey } from './lifecycle-letters'
import { organiserCitySlugs } from './organiser-city'
import { ACQ_GUIDE_CITIES } from './acq-target'
import { readGeneralLetterHold } from './general-first-letter'
import { readPlatformOrganiserIds } from '@/lib/growth/platform-organiser'
import { readKitIdsSentByEmail } from '@/lib/social/kit-sent'
import { ALPHA, CLAIM_WINDOW_DAYS, Z_CRITICAL, armsOf, firstMessageChoice, halfOf, judgeVariant, readyToJudge, type Half, type JudgedOutcome } from './learning'

type Admin = SupabaseClient<Database>

/**
 * Who a play writes to: organisers at a venue in these cities, and, when named, only these organisers. general: the
 * general first letter (./general-first-letter.ts; Lawal's directive of 26 November 2026, item A): the four guide cities
 * unless cities are named, never an organiser whose night is due its own event letter on law 49's clock, and the day's
 * cap counts every letter it drafted that day.
 */
export type CohortRule = { cities?: string[]; organisers?: string[]; general?: boolean }

/**
 * Which of an organiser's published addresses to write to first: the one meant for events, bookings or music, then a
 * general inbox, then anything else (a restaurant or accounts inbox last). A named person always comes first.
 */
export function addressRank(address: string, personName: string | null): number {
  if (personName && personName.trim()) return 0
  const local = address.split('@')[0].toLowerCase()
  if (/(event|booking|book|gig|music|entertain|program|band|venue|function)/.test(local)) return 1
  if (/^(info|hello|hi|contact|enquir|inquir|admin|office|team|general|mail)/.test(local)) return 2
  return 3
}

export type PlayReport = { playId: string; name: string; cap: number; usedToday: number; queued: number; held: { contactId: string; why: string[] }[]; refused: { contactId: string; why: string }[]; notDrafted?: { contactId: string; why: string }[]; pool?: number; error?: string }

/** Why a contact of a play's pool was not queued (M1, the PM's 12:18 of 27 November 2026), each in the run's words. */
export const SKIP = {
  organisationTaken: 'its organisation has its letter this run',
  platform: "the platform's own or a test organiser",
  named: 'named by another approved play',
  noCity: 'no city found (no linked venue, EventLinqs page, own night or listing, and no city its own page prints with the page and quote recorded)',
  otherCity: "outside the play's cities",
  cap: "the play's cap for today is used",
} as const

/**
 * The queue run's line: for each play with a pool, the pool, the queued, the held, the skipped by reason and the refused by
 * reason, so the line itself accounts for every contact of the pool (lessons register row 165: at 01:30 UTC on 6 December
 * 2026 it read "13 lawful in pool, 0 queued, 9 held, 3 skipped" and one refused contact had no outcome in any record kept).
 * An address in a refusal's words is never kept in the line; a pool the four counts do not add up to is said. Pure.
 */
export function queueLine(reports: readonly PlayReport[]): string {
  const parts: string[] = []
  for (const r of reports) {
    if (!r.pool) continue
    const by = new Map<string, number>()
    for (const n of r.notDrafted ?? []) {
      const key = n.why.replace(/ \(.*\)$/, '')
      by.set(key, (by.get(key) ?? 0) + 1)
    }
    const skipped = [...by.values()].reduce((a, b) => a + b, 0)
    const reasons = [...by].sort((a, b) => b[1] - a[1]).map(([why, n]) => `${n} ${why}`).join(', ')
    const refusedBy = new Map<string, number>()
    for (const x of r.refused) {
      const key = refusalWords(x.why)
      refusedBy.set(key, (refusedBy.get(key) ?? 0) + 1)
    }
    const refusals = [...refusedBy].sort((a, b) => b[1] - a[1]).map(([why, n]) => `${n} ${why}`).join(', ')
    const unaccounted = r.pool - r.queued - r.held.length - skipped - r.refused.length
    parts.push(
      `${r.name}: ${r.pool} lawful in pool, ${r.queued} queued, ${r.held.length} held, ${skipped} skipped${reasons ? ` (${reasons})` : ''}, ${r.refused.length} refused${refusals ? ` (${refusals})` : ''}${unaccounted !== 0 ? `, ${unaccounted} NOT ACCOUNTED FOR` : ''}`,
    )
  }
  return parts.join('; ')
}

/** A refusal in the run line's words: any address in it said as "an address", one clause, no list separator, at most 160 characters. Pure. */
export function refusalWords(why: string): string {
  const plain = why.replace(/[^\s@()<>,;:"']+@[^\s@()<>,;:"']+/g, 'an address').replace(/ \(.*\)$/, '').replace(/;/g, ',').replace(/[.,\s]+$/, '').trim()
  return plain.length > 160 ? `${plain.slice(0, 159).trimEnd()}...` : plain || 'no reason given'
}

/** Each play's decisions as log lines: its cap and use, then each contact queued, held, refused or not drafted, with why. Pure. */
export function playDecisionLines(reports: readonly PlayReport[]): string[] {
  const out: string[] = []
  for (const r of reports) {
    out.push(`play ${r.name} (${r.playId.slice(0, 8)}): cap ${r.cap}, used ${r.usedToday}, queued ${r.queued}, held ${r.held.length}, refused ${r.refused.length}, not drafted ${(r.notDrafted ?? []).length}${r.error ? `; error: ${r.error}` : ''}`)
    for (const h of r.held) out.push(`play ${r.playId.slice(0, 8)} held ${h.contactId}: ${h.why.join(' | ')}`)
    for (const x of r.refused) out.push(`play ${r.playId.slice(0, 8)} refused ${x.contactId}: ${x.why}`)
    for (const n of r.notDrafted ?? []) out.push(`play ${r.playId.slice(0, 8)} not drafted ${n.contactId}: ${n.why}`)
  }
  return out
}

const SPACING_MINUTES = 10
const DAY_MS = 86_400_000

function melbourneDayStart(now: Date): Date {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  // The instant Melbourne's day began: try the two offsets the zone uses and keep the one that reads as midnight.
  for (const offset of ['+11:00', '+10:00']) {
    const at = new Date(`${ymd}T00:00:00${offset}`)
    const hour = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: 'numeric', hourCycle: 'h23' }).format(at)
    if (Number(hour) === 0) return at
  }
  return new Date(`${ymd}T00:00:00+10:00`)
}

/** Days between two instants, counted on Melbourne's calendar, as the database counts the cadence. */
export function melbourneDaysBetween(from: Date, to: Date): number {
  return Math.round((melbourneDayStart(to).getTime() - melbourneDayStart(from).getTime()) / DAY_MS)
}

export type DmReport = { drafted: number; followUps: number; held: { contactId: string; why: string[] }[]; refused: { contactId: string; why: string }[] }

/**
 * DMs ARE SENT BY A PERSON BY HAND, never by the system (Meta forbids automated messaging; the engine plan). The planner
 * holds only the day 4 DM (day4_dm, "the only DM follow-up") once a pilot first message is recorded sent; he sends it
 * with one tap and marks it sent (markSent). It drafts no first DM (law 31 narrowed, below).
 */
export async function planDms(db: Admin, deps: { now: Date; origin: string; actingUser: string; organisers?: string[] }): Promise<DmReport> {
  const report: DmReport = { drafted: 0, followUps: 0, held: [], refused: [] }
  const record = (contactId: string, r: Awaited<ReturnType<typeof draftFromTemplate>>, followUp: boolean) => {
    if (r.state === 'refused') report.refused.push({ contactId, why: r.reason })
    // The one contact policy held it (./contact-policy.ts): nothing drafted, said with its reason and next eligible date.
    else if (r.state === 'held by policy') report.held.push({ contactId, why: [r.reason] })
    else {
      if (r.value.heldBecause.length) report.held.push({ contactId, why: r.value.heldBecause })
      if (followUp) report.followUps++
      else report.drafted++
    }
  }

  const firsts = await db.from('outreach_touches').select('contact_id, sent_at, context_key, organiser_contacts!inner(channel)').eq('step', 1).eq('state', 'sent').eq('organiser_contacts.channel', 'instagram')
  for (const first of firsts.data ?? []) {
    if (melbourneDaysBetween(new Date(first.sent_at as string), deps.now) < 4) continue
    const later = await db.from('outreach_touches').select('id').eq('contact_id', first.contact_id).eq('step', 2).neq('state', 'void').limit(1)
    if ((later.data ?? []).length) continue
    record(first.contact_id, await draftFromTemplate(db, { contactId: first.contact_id, templateKey: 'day4_dm', purpose: 'cadence', step: 2, contextKey: (first.context_key as string | null) ?? null, scheduledFor: deps.now, origin: deps.origin, draftedBy: deps.actingUser }), true)
  }

  // NO AUTOMATED FIRST MESSAGE (Lawal's ruling of 23:01 on 26 November 2026, law 31 narrowed; the social organiser
  // document version 2, section 4: "No automated first message"). A first DM is no longer drafted from first_dm for any
  // handle: it goes only to an organiser the PM qualified into the social pilot, written for that organiser by a person
  // and recorded as sent (./pilot.ts). The database refuses any other (outreach_touch_wants_its_pilot_place).
  return report
}

/**
 * Who a play's first letter treats as already written to. For a segment A play (./segment-a-play.ts) only a real message
 * counts, one queued, sending or sent: a held or void draft is not a letter (on 18 November 2026 every organiser of the
 * first segment A cohort held a never sent draft of the superseded twenty, and the rule as it stood would have passed
 * them all by). For every other play, as before, any message at all.
 */
export function writtenContacts(touches: readonly { contact_id: string; state: string }[], segmentA: boolean): Set<string> {
  return new Set(touches.filter((t) => !segmentA || ['queued', 'sending', 'sent'].includes(t.state)).map((t) => t.contact_id))
}

export async function planPlays(db: Admin, deps: { now: Date; origin: string; actingUser: string }): Promise<PlayReport[]> {
  const plays = await db.from('outreach_plays').select('id, name, cohort_rule, step1_template_id, step2_template_id, step3_template_id, variant_template_id, test_per_half').eq('state', 'approved')
  if (plays.error) throw new Error(`outreach_plays: ${plays.error.message}`)
  const reports: PlayReport[] = []
  // A play whose first letter is segment A's (./segment-a-play.ts) drafts in the hour it goes and queues what passes whole.
  const firstIds = (plays.data ?? []).map((p) => p.step1_template_id).filter((x): x is string => Boolean(x))
  const firstKeys = firstIds.length ? await db.from('outreach_templates').select('id, key').in('id', firstIds) : { data: [] as { id: string; key: string }[], error: null }
  if (firstKeys.error) throw new Error(`the plays' first letters: ${firstKeys.error.message}`)
  const segmentAPlays = new Set((firstKeys.data ?? []).filter((t) => t.key === 'segment_a_first').map((t) => t.id as string))
  // LAW 49 (Lawal, 21 November 2026, 09:20): a play whose first letter is lifecycle_perm or lifecycle_acq writes on each
  // event's clock (./lifecycle-play.ts): its cohort is the organisers one of whose nights has that letter due today.
  const lifecyclePlays = new Map<string, LifecycleKey>()
  for (const t of firstKeys.data ?? []) if (isLifecycleKey(t.key as string)) lifecyclePlays.set(t.id as string, t.key as LifecycleKey)

  for (const play of plays.data ?? []) {
    // ONE PLAY IN ITS OWN GUARD (Lawal's 15:14 of 22 November 2026; the PM's 15:15, F2): a play whose reads or drafts
    // throw is reported with its id and the reason, and every other play still drafts.
    try {
    const capAnswer = await db.rpc('outreach_play_cap_today', { p_play: play.id })
    const cap = capAnswer.data ?? 0
    const lifecycle = play.step1_template_id !== null ? (lifecyclePlays.get(play.step1_template_id) ?? null) : null
    // A LAW 49 PLAY'S DAY (the PM's 13:40 of 22 November 2026): it drafts in law 44's window, or the night before it for
    // the morning (lifecycleSlotBase, ./lifecycle-play.ts), and its cap counts the letters SCHEDULED on that day, so the
    // letters drafted the night before count against the morning's ten and the morning never drafts ten more.
    const base = lifecycle ? lifecycleSlotBase(deps.now) : deps.now
    const dayStart = melbourneDayStart(base ?? deps.now)
    const counted = db.from('outreach_touches').select('id', { count: 'exact', head: true }).eq('play_id', play.id).in('state', ['queued', 'sending', 'sent'])
    // THE GENERAL LETTER'S DAY: its letters are drafted held and queue themselves (./self-queue.ts), so every letter it
    // drafted today that is not set aside counts against its cap, held ones too, and a day never drafts past its cap.
    const general = ((play.cohort_rule ?? {}) as CohortRule).general === true
    const used = lifecycle
      ? await counted.gte('scheduled_for', dayStart.toISOString()).lt('scheduled_for', melbourneDayStart(new Date(dayStart.getTime() + 36 * 3_600_000)).toISOString())
      : general
        ? await db.from('outreach_touches').select('id', { count: 'exact', head: true }).eq('play_id', play.id).neq('state', 'void').gte('drafted_at', melbourneDayStart(deps.now).toISOString())
        : await counted.gte('drafted_at', melbourneDayStart(deps.now).toISOString())
    const report: PlayReport = { playId: play.id, name: play.name, cap, usedToday: used.count ?? 0, queued: 0, held: [], refused: [] }
    const judgement = play.variant_template_id ? await db.from('outreach_play_judgements').select('outcome').eq('play_id', play.id).maybeSingle() : null
    if (judgement?.error) throw new Error(`outreach_play_judgements: ${judgement.error.message}`)
    const judged = (judgement?.data?.outcome ?? null) as JudgedOutcome | null
    let room = cap - report.usedToday
    let slot = 0
    const segmentA = play.step1_template_id !== null && segmentAPlays.has(play.step1_template_id)

    const draft = async (contactId: string, step: 1 | 2 | 3, templateId: string, half: Half | null = null, first?: { id: string; subject: string | null; contextKey: string | null }) => {
      if (segmentA) {
        const a = await draftSegmentALetter(db, {
          play: { id: play.id, name: play.name },
          contactId,
          step,
          templateId,
          scheduledFor: new Date(deps.now.getTime() + slot * SPACING_MINUTES * 60_000),
          now: deps.now,
          origin: deps.origin,
          actingUser: deps.actingUser,
          first,
        })
        if (a.state === 'queued') {
          report.queued++
          room--
          slot++
        } else if (a.state === 'held') report.held.push({ contactId, why: [...a.why] })
        else if (a.state === 'refused') report.refused.push({ contactId, why: a.why })
        else (report.notDrafted ??= []).push({ contactId, why: a.why })
        return
      }
      const r = await draftFromTemplate(db, {
        contactId,
        templateKey: `play ${play.name} step ${step}`,
        templateId,
        purpose: 'cadence',
        step,
        playId: play.id,
        half,
        // A play's first letter is about its campaign; a follow up keeps its first letter's context (one sequence, one context).
        contextKey: first ? first.contextKey : contextKeys.play(play.id),
        scheduledFor: new Date(deps.now.getTime() + slot * SPACING_MINUTES * 60_000),
        origin: deps.origin,
        draftedBy: deps.actingUser,
      })
      if (r.state === 'refused') report.refused.push({ contactId, why: r.reason })
      else if (r.state === 'held by policy') report.held.push({ contactId, why: [r.reason] })
      else if (r.value.state === 'held') {
        report.held.push({ contactId, why: r.value.heldBecause })
        // A general letter drafted held is one of the day's letters (it queues itself when it clears).
        if (general) room--
      } else {
        report.queued++
        room--
        slot++
      }
    }

    // 1. Follow-ups that are due. A LAW 49 PLAY'S ONE FOLLOW UP (the PM's 12:11 of 25 November 2026, item 1; law 49's
    // 'follow ups once'): each first letter of its law 49 kind sent in the last 35 days, on its own night's clock, from
    // the play's step 2 template (./lifecycle-follow-up.ts); a play with no step 2 template drafts none. Read by the
    // letter's template key, every version, not by the play: a play's terms never change (outreach_play_terms_hold), so
    // the step 2 comes as a new version of the play, and the letters its earlier versions sent (on lifecycle_perm and
    // lifecycle_acq versions 1 and 2, since 21 November 2026) are followed up too, once each.
    if (lifecycle && play.step2_template_id && base) {
      const since = new Date(deps.now.getTime() - 35 * 86_400_000).toISOString()
      const sentFirsts = await db.from('outreach_touches').select('id, contact_id, sent_at, subject, context_key, outreach_templates!inner(key)').eq('outreach_templates.key', lifecycle).eq('step', 1).eq('state', 'sent').gte('sent_at', since).order('sent_at', { ascending: true }).limit(500)
      if (sentFirsts.error) throw new Error(`the play's first letters could not be read: ${sentFirsts.error.message}`)
      for (const first of sentFirsts.data ?? []) {
        if (room <= 0) break
        const f = await draftLifecycleFollowUp(db, {
          play: { id: play.id, name: play.name },
          key: lifecycle,
          first: { id: first.id as string, contactId: first.contact_id as string, subject: (first.subject as string | null) ?? null, contextKey: (first.context_key as string | null) ?? null, sentAt: first.sent_at as string },
          templateId: play.step2_template_id,
          // As the first letters are slotted: the night before, after the morning's letters already scheduled.
          scheduledFor: base.getTime() > deps.now.getTime()
            ? new Date(base.getTime() + (report.usedToday + slot) * SPACING_MINUTES * 60_000)
            : new Date(deps.now.getTime() + slot * SPACING_MINUTES * 60_000),
          origin: deps.origin,
          actingUser: deps.actingUser,
        })
        if (f.state === 'queued') {
          report.queued++
          room--
          slot++
        } else if (f.state === 'held') report.held.push({ contactId: first.contact_id as string, why: [...f.why] })
        else if (f.state === 'refused') report.refused.push({ contactId: first.contact_id as string, why: f.why })
      }
    }
    const firsts = lifecycle ? { data: [] } : await db.from('outreach_touches').select('id, contact_id, sent_at, subject, context_key').eq('play_id', play.id).eq('step', 1).eq('state', 'sent')
    for (const first of firsts.data ?? []) {
      if (room <= 0) break
      const days = melbourneDaysBetween(new Date(first.sent_at as string), deps.now)
      const later = await db.from('outreach_touches').select('step, state').eq('contact_id', first.contact_id).in('step', [2, 3]).neq('state', 'void')
      const has = (n: number) => (later.data ?? []).some((t) => t.step === n)
      const sent2 = (later.data ?? []).some((t) => t.step === 2 && t.state === 'sent')
      const thread = { id: first.id as string, subject: (first.subject as string | null) ?? null, contextKey: (first.context_key as string | null) ?? null }
      if (!has(2) && days >= 4 && play.step2_template_id) await draft(first.contact_id, 2, play.step2_template_id, null, thread)
      else if (sent2 && !has(3) && days >= 10 && play.step3_template_id) await draft(first.contact_id, 3, play.step3_template_id, null, thread)
    }

    // 2. First messages to the cohort.
    if (room > 0) {
      const rule = (play.cohort_rule ?? {}) as CohortRule
      const found = await db.from('organiser_contacts').select('id, organiser_id, address, person_name').eq('channel', 'email').neq('basis', 'none').order('created_at').limit(500)
      const candidates = { data: [...(found.data ?? [])].sort((a, b) => addressRank(a.address, a.person_name) - addressRank(b.address, b.person_name)) }
      const ids = candidates.data.map((c) => c.id)
      const touched = ids.length ? await db.from('outreach_touches').select('contact_id, state').in('contact_id', ids) : { data: [] as { contact_id: string; state: string }[] }
      const written = writtenContacts((touched.data ?? []) as { contact_id: string; state: string }[], segmentA)
      let allowed: Set<string> | null = null
      // M1 (the PM's 12:18 of 27 November 2026): why each organiser is outside the cohort, so no contact is passed over unsaid.
      const outside = new Map<string, string>()
      const cohortCities = rule.cities && rule.cities.length > 0 ? rule.cities : general ? [...ACQ_GUIDE_CITIES] : null
      if (cohortCities) {
        // THE CITIES COHORT (train AE, 20 November 2026; the PM's 08:37 item 4): each organiser's city by its three
        // roads (./organiser-city.ts: a linked venue, the EventLinqs page they were found on, a night under their own
        // account). Until now only a linked venue counted, so most organisers of the four guide cities were never in it.
        // The platform's own listings organisation and every test organiser are never in a cohort (readPlatformOrganiserIds,
        // the one reader of them), and an organiser another approved play names by id is left to that play.
        const organiserIds = [...new Set((candidates.data ?? []).map((c) => c.organiser_id))]
        const platform = await readPlatformOrganiserIds(db)
        const rows = organiserIds.length ? await db.from('organisers').select('id, found_on, organisation_id').in('id', organiserIds) : { data: [], error: null }
        if (rows.error) throw new Error(`the cohort's organisers could not be read: ${rows.error.message}`)
        const named = new Set(
          (plays.data ?? []).filter((p) => p.id !== play.id).flatMap((p) => ((p.cohort_rule ?? {}) as CohortRule).organisers ?? []),
        )
        const real = (rows.data ?? []).filter((o) => !platform.has(o.id) && !named.has(o.id))
        const cities = await organiserCitySlugs(db, real, deps.now)
        // A CITY NOBODY RECORDED IS NOT A REFUSAL (row 90; Lawal's 23:55 of 5 December 2026: city is optional): under the
        // general letter, an organiser no road places is written to without the city's words (./letter-fields.ts), its
        // window in Melbourne. A play that names its own cities keeps them as its definition, and a known city outside the
        // four guide cities stays outside the general letter.
        const cityOptional = general && !(rule.cities && rule.cities.length > 0)
        allowed = new Set(real.filter((o) => (cities.has(o.id) ? cohortCities.includes(cities.get(o.id) ?? '') : cityOptional)).map((o) => o.id))
        for (const o of rows.data ?? []) {
          if (platform.has(o.id)) outside.set(o.id, SKIP.platform)
          else if (named.has(o.id)) outside.set(o.id, SKIP.named)
          else if (allowed.has(o.id)) continue
          else if (!cities.has(o.id)) outside.set(o.id, SKIP.noCity)
          else outside.set(o.id, `${SKIP.otherCity} (${cities.get(o.id)})`)
        }
      }
      const seenOrganiser = new Set<string>()
      if (lifecycle) {
        // THE CLOCK'S COHORT (law 49): each organiser once, the clock deciding whether its letter is due today and on
        // which night (./lifecycle-read.ts). Being written to before does not end it: PERM and ACQ are two letters, from
        // two addresses (law 33), never mixed (law 24); a letter of the same kind already gone, or a reply, does.
        // Outside the window and the night before it, nothing is drafted (lifecycleSlotBase is null). The night before,
        // each letter is slotted from the window's opening after the ones already scheduled for that morning.
        const ahead = base !== null && base.getTime() > deps.now.getTime()
        for (const c of base === null ? [] : (candidates.data ?? [])) {
          if (room <= 0) break
          if (seenOrganiser.has(c.organiser_id)) continue
          if (allowed && !allowed.has(c.organiser_id)) continue
          if (rule.organisers && rule.organisers.length > 0 && !rule.organisers.includes(c.organiser_id)) continue
          seenOrganiser.add(c.organiser_id)
          const l = await draftLifecycleLetter(db, {
            play: { id: play.id, name: play.name },
            key: lifecycle,
            contactId: c.id,
            templateId: play.step1_template_id,
            scheduledFor: ahead
              ? new Date(base.getTime() + (report.usedToday + slot) * SPACING_MINUTES * 60_000)
              : new Date(deps.now.getTime() + slot * SPACING_MINUTES * 60_000),
            now: deps.now,
            origin: deps.origin,
            actingUser: deps.actingUser,
          })
          if (l.state === 'queued') {
            report.queued++
            room--
            slot++
          } else if (l.state === 'held') report.held.push({ contactId: c.id, why: [...l.why] })
          else if (l.state === 'refused') report.refused.push({ contactId: c.id, why: l.why })
          else (report.notDrafted ??= []).push({ contactId: c.id, why: l.why })
        }
      }
      // M1: every contact of the pool not queued is said with its reason (report.notDrafted); a named play's pool is its own
      // organisers only, so the others are never listed as skipped by it.
      const skip = (contactId: string, why: string) => (report.notDrafted ??= []).push({ contactId, why })
      for (const c of lifecycle ? [] : (candidates.data ?? [])) {
        if (rule.organisers && rule.organisers.length > 0 && !rule.organisers.includes(c.organiser_id)) continue
        // The pool is the lawful contacts never written to; one already written is not in it.
        if (written.has(c.id)) continue
        report.pool = (report.pool ?? 0) + 1
        if (seenOrganiser.has(c.organiser_id)) { skip(c.id, SKIP.organisationTaken); continue }
        if (allowed && !allowed.has(c.organiser_id)) { skip(c.id, outside.get(c.organiser_id) ?? SKIP.noCity); continue }
        if (room <= 0) { skip(c.id, SKIP.cap); continue }
        seenOrganiser.add(c.organiser_id)
        // THE GENERAL LETTER NEVER TAKES THE EVENT LETTER'S PLACE (Lawal's directive of 26 November 2026, item A): an
        // organiser whose night is due its own letter on law 49's clock, or inside its final week, is passed over, with why.
        if (general) {
          const hold = await readGeneralLetterHold(db, c.organiser_id, deps.now)
          if (hold) {
            ;(report.notDrafted ??= []).push({ contactId: c.id, why: hold })
            continue
          }
        }
        // The learning loop: while the play's test is open, the contact's half and its text (src/lib/outreach/learning.ts).
        const half = halfOf(c.id)
        const inHalf = play.variant_template_id && judged === null
          ? ((await db.from('outreach_touches').select('id', { count: 'exact', head: true }).eq('play_id', play.id).eq('step', 1).eq('half', half).neq('state', 'void')).count ?? 0)
          : 0
        const choice = firstMessageChoice({ step1TemplateId: play.step1_template_id, variantTemplateId: play.variant_template_id, testPerHalf: play.test_per_half }, judged, half, inHalf)
        await draft(c.id, 1, choice.templateId, choice.half)
      }
    }
    reports.push(report)
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err)
      console.error(`[outreach/planner] play ${play.id} (${play.name}) not planned:`, error)
      reports.push({ playId: play.id, name: play.name, cap: 0, usedToday: 0, queued: 0, held: [], refused: [], error })
    }
  }
  return reports
}

/* ------------------------------------------------------------------ partner messages on their triggers */

/**
 * MESSAGE 9, ANYTHING COMING UP, ON ITS TRIGGER (window 6, 29 October 2026; the PM's messages file: "partner, nothing
 * listed in the next 30 days"; the engine plan's FULL AUTOMATION: it sends without Lawal).
 *
 * A partner is an organiser one of whose email contacts said yes (outreach_replies yes or interested) or gave their own
 * words of consent. Each run, a partner who runs a venue, has no published public night at any of its venues in the
 * next 30 days, and was not asked in the last 30 days, gets message 9 drafted to the contact who said yes. It is filled
 * and judged like every message (draftFromTemplate) and the database lets it go only after their yes; nothing here
 * sends, and nothing sends while the sender is on hold.
 */
export const ANYTHING_COMING_UP_DAYS = 30

export type PartnerState = { organiserId: string; contactId: string; venueIds: string[]; upcomingNights: number; lastAskedAt: Date | null }

/** Why message 9 is not due for this partner now, or null when it is. */
export function anythingComingUpRefusal(p: PartnerState, now: Date): string | null {
  if (p.venueIds.length === 0) return 'no venue is linked to this organiser, and the message names one'
  if (p.upcomingNights > 0) return `${p.upcomingNights} night${p.upcomingNights === 1 ? '' : 's'} listed in the next ${ANYTHING_COMING_UP_DAYS} days`
  if (p.lastAskedAt && now.getTime() - p.lastAskedAt.getTime() < ANYTHING_COMING_UP_DAYS * 86_400_000) {
    return `asked on ${p.lastAskedAt.toISOString().slice(0, 10)}, under ${ANYTHING_COMING_UP_DAYS} days ago`
  }
  return null
}

type DraftTally = { queued: number; held: { contactId: string; why: string[] }[]; refused: { contactId: string; why: string }[]; notDue: { organiserId: string; why: string }[] }
/** Message 9's tally at the top level; message 8's in afterNight; message 7's in featured. */
export type RelationshipReport = DraftTally & { partners: number; afterNight: DraftTally; featured: DraftTally; withdrawal: DraftTally }

/** organisers, when named, limits the run to them (the TEST drive's own), as planDms does. */
export async function planRelationship(db: Admin, deps: { now: Date; origin: string; actingUser: string; organisers?: string[] }): Promise<RelationshipReport> {
  const report: RelationshipReport = { partners: 0, queued: 0, held: [], refused: [], notDue: [], afterNight: { queued: 0, held: [], refused: [], notDue: [] }, featured: { queued: 0, held: [], refused: [], notDue: [] }, withdrawal: { queued: 0, held: [], refused: [], notDue: [] } }
  const yes = await db.from('outreach_replies').select('contact_id, received_at').in('outcome', ['yes', 'interested']).order('received_at', { ascending: false })
  if (yes.error) throw new Error(`outreach_replies: ${yes.error.message}`)
  const consent = await db.from('organiser_contacts').select('id').eq('basis', 'express_consent').eq('channel', 'email')
  if (consent.error) throw new Error(`organiser_contacts: ${consent.error.message}`)
  const ids = [...new Set([...(yes.data ?? []).map((r) => r.contact_id), ...(consent.data ?? []).map((c) => c.id)])]
  if (ids.length === 0) return report
  const contacts = await db.from('organiser_contacts').select('id, organiser_id').in('id', ids).eq('channel', 'email')
  if (contacts.error) throw new Error(`organiser_contacts: ${contacts.error.message}`)
  // One contact per partner: the most recent yes first, in the order the replies were read.
  const order = new Map(ids.map((id, i) => [id, i]))
  const byOrganiser = new Map<string, string>()
  for (const c of [...(contacts.data ?? [])].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))) {
    if (!byOrganiser.has(c.organiser_id)) byOrganiser.set(c.organiser_id, c.id)
  }
  report.partners = byOrganiser.size

  const template = await db.from('outreach_templates').select('id').eq('key', 'anything_coming_up')
  if (template.error) throw new Error(`outreach_templates: ${template.error.message}`)
  const templateIds = (template.data ?? []).map((t) => t.id)
  const until = new Date(deps.now.getTime() + ANYTHING_COMING_UP_DAYS * 86_400_000)

  for (const [organiserId, contactId] of byOrganiser) {
    if (deps.organisers && !deps.organisers.includes(organiserId)) continue
    const links = await db.from('organiser_venues').select('venue_id').eq('organiser_id', organiserId)
    if (links.error) throw new Error(`organiser_venues: ${links.error.message}`)
    const venueIds = (links.data ?? []).map((l) => l.venue_id)
    let upcomingNights = 0
    if (venueIds.length > 0) {
      // What the guide lists (the shared rule: published, public, until it has ENDED, fresh; outside tickets included,
      // since the guide lists them too), starting before the month is out.
      const nights = await applyPublicEventVisibility(
        db.from('events').select('id', { count: 'exact', head: true }).in('venue_id', venueIds),
        { now: deps.now, includeExternal: true },
      ).lt('start_date', until.toISOString())
      if (nights.error) throw new Error(`events: ${nights.error.message}`)
      upcomingNights = nights.count ?? 0
    }
    let lastAskedAt: Date | null = null
    if (templateIds.length > 0) {
      const partnerContacts = await db.from('organiser_contacts').select('id').eq('organiser_id', organiserId)
      if (partnerContacts.error) throw new Error(`organiser_contacts: ${partnerContacts.error.message}`)
      const asked = await db
        .from('outreach_touches')
        .select('drafted_at')
        .in('contact_id', (partnerContacts.data ?? []).map((c) => c.id))
        .in('template_id', templateIds)
        .neq('state', 'void')
        .order('drafted_at', { ascending: false })
        .limit(1)
      if (asked.error) throw new Error(`outreach_touches: ${asked.error.message}`)
      lastAskedAt = asked.data?.[0] ? new Date(asked.data[0].drafted_at as string) : null
    }
    const why = anythingComingUpRefusal({ organiserId, contactId, venueIds, upcomingNights, lastAskedAt }, deps.now)
    if (why) {
      report.notDue.push({ organiserId, why })
      continue
    }
    const r = await draftFromTemplate(db, { contactId, templateKey: 'anything_coming_up', purpose: 'relationship', scheduledFor: deps.now, origin: deps.origin, draftedBy: deps.actingUser })
    if (r.state === 'refused') report.refused.push({ contactId, why: r.reason })
    else if (r.state === 'held by policy') report.held.push({ contactId, why: [r.reason] })
    else if (r.value.state === 'held') report.held.push({ contactId, why: r.value.heldBecause })
    else report.queued++
  }

  // MESSAGE 8, THE RESULTS NOTE (law 49: T+1 to T+3, "a results note (views, clicks, tickets sold through EventLinqs) and
  // the invite to list their next event natively"; after_your_night version 2, the PM's 12:11 of 25 November 2026, item
  // 1): each night report of a night that ended in the last four days, not sent by hand, to the PARTNER whose night it
  // was, found by the three roads ./their-nights.ts reads (a venue they run, their own organisation, a booking page on
  // their own website's host), never by the venue alone. Its figures only when read and above zero; nothing counted,
  // no note.
  const partnerRows = byOrganiser.size > 0 ? await db.from('organisers').select('id, name, organisation_id, website_url').in('id', [...byOrganiser.keys()]) : { data: [], error: null }
  if (partnerRows.error) throw new Error(`organisers: ${partnerRows.error.message}`)
  const partnersById = new Map((partnerRows.data ?? []).map((o) => [o.id as string, o]))
  const reports = await db
    .from('organiser_night_reports')
    .select('id, event_id, figures, night_ended_at')
    .is('sent_at', null)
    .lte('night_ended_at', deps.now.toISOString())
    .gt('night_ended_at', new Date(deps.now.getTime() - AFTER_YOUR_NIGHT_STALE_DAYS * 86_400_000).toISOString())
    .order('night_ended_at')
    .limit(300)
  if (reports.error) throw new Error(`organiser_night_reports: ${reports.error.message}`)
  for (const night of reports.data ?? []) {
    const already = await db.from('outreach_touches').select('id').eq('night_report_id', night.id).neq('state', 'void').limit(1)
    if (already.error) throw new Error(`outreach_touches: ${already.error.message}`)
    if ((already.data ?? []).length > 0) continue
    const event = await db.from('events').select('title, start_date, timezone, venue_id, organisation_id, external_ticket_url').eq('id', night.event_id).maybeSingle()
    if (event.error) throw new Error(`events: ${event.error.message}`)
    if (!event.data) continue
    const links = await db.from('event_booking_links').select('url').eq('event_id', night.event_id)
    if (links.error) throw new Error(`event_booking_links: ${links.error.message}`)
    const owners = event.data.venue_id ? await db.from('organiser_venues').select('organiser_id').eq('venue_id', event.data.venue_id) : { data: [], error: null }
    if (owners.error) throw new Error(`organiser_venues: ${owners.error.message}`)
    const pages = [(event.data.external_ticket_url as string | null) ?? null, ...(links.data ?? []).map((l) => l.url as string)].filter((u): u is string => Boolean(u))
    const organiserId = nightPartner(
      { venueOwners: (owners.data ?? []).map((o) => o.organiser_id as string), organisationId: (event.data.organisation_id as string | null) ?? null, bookingPages: pages },
      [...partnersById.values()].map((o) => ({ id: o.id as string, organisationId: (o.organisation_id as string | null) ?? null, websiteUrl: (o.website_url as string | null) ?? null })),
    )
    if (!organiserId || (deps.organisers && !deps.organisers.includes(organiserId))) continue
    const zone = ((event.data.timezone as string | null) ?? '').trim() || 'Australia/Melbourne'
    const why = afterYourNightRefusal(new Date(night.night_ended_at), deps.now, zone)
    if (why) {
      report.afterNight.notDue.push({ organiserId, why })
      continue
    }
    const org = partnersById.get(organiserId)!
    const ahead = await readTheirNights(db, { id: organiserId, organisation_id: (org.organisation_id as string | null) ?? null, website_url: (org.website_url as string | null) ?? null }, deps.now, 1)
    const next = ahead[0] ? { title: ahead[0].title, day: dayWords(ahead[0].startDate, ahead[0].timezone), link: `${deps.origin.replace(/\/+$/, '')}/events/${ahead[0].slug}` } : null
    const results = afterYourNightResults(night.figures, next)
    if (!results) {
      report.afterNight.notDue.push({ organiserId, why: 'nothing above zero was counted for that night, so there is no results note to send' })
      continue
    }
    const contactId = byOrganiser.get(organiserId)!
    const r = await draftFromTemplate(db, {
      contactId,
      templateKey: 'after_your_night',
      purpose: 'relationship',
      extraFields: {
        night: event.data.title as string,
        'night day': dayWords(event.data.start_date as string, zone),
        results,
        // Where they add their next night: the public page that answers 200 (/submit-event), never a guessed one.
        link: `${deps.origin.replace(/\/+$/, '')}/submit-event`,
      },
      nightReportId: night.id,
      contextKey: contextKeys.report(night.id),
      scheduledFor: deps.now,
      origin: deps.origin,
      draftedBy: deps.actingUser,
    })
    if (r.state === 'refused') report.afterNight.refused.push({ contactId, why: r.reason })
    else if (r.state === 'held by policy') report.afterNight.held.push({ contactId, why: [r.reason] })
    else if (r.value.state === 'held') report.afterNight.held.push({ contactId, why: r.value.heldBecause })
    else report.afterNight.queued++
  }

  // Message 7: each approved partner kit of the last fortnight, once a post naming its night has gone out.
  const kits = await db
    .from('social_pieces')
    .select('id, city, link')
    .eq('kind', 'partner_kit')
    .gte('planned_at', new Date(deps.now.getTime() - FEATURED_LOOKBACK_DAYS * 86_400_000).toISOString())
    .order('planned_at')
    .limit(200)
  if (kits.error) throw new Error(`social_pieces: ${kits.error.message}`)
  for (const kit of kits.data ?? []) {
    const already = await db.from('outreach_touches').select('id').eq('tracked_link', kit.link).neq('state', 'void').limit(1)
    if (already.error) throw new Error(`outreach_touches: ${already.error.message}`)
    if ((already.data ?? []).length > 0) continue
    const approval = await db.from('social_piece_approvals').select('revision').eq('piece_id', kit.id).order('approved_at', { ascending: false }).limit(1)
    if (approval.error) throw new Error(`social_piece_approvals: ${approval.error.message}`)
    if (!approval.data?.[0]) continue
    const rev = await db.from('social_piece_revisions').select('event_ids, caption').eq('piece_id', kit.id).eq('version', approval.data[0].revision).maybeSingle()
    if (rev.error) throw new Error(`social_piece_revisions: ${rev.error.message}`)
    const eventId = rev.data?.event_ids?.[0]
    if (!eventId) continue
    const event = await db.from('events').select('title, venue_id').eq('id', eventId).maybeSingle()
    if (event.error) throw new Error(`events: ${event.error.message}`)
    if (!event.data?.venue_id) continue
    const owners = await db.from('organiser_venues').select('organiser_id').eq('venue_id', event.data.venue_id)
    if (owners.error) throw new Error(`organiser_venues: ${owners.error.message}`)
    const organiserId = (owners.data ?? []).map((o) => o.organiser_id).find((o) => byOrganiser.has(o) && (!deps.organisers || deps.organisers.includes(o)))
    if (!organiserId) continue
    const wentOutAt = await postNamingNightWentOut(db, eventId, kit.id)
    if (!wentOutAt) {
      report.featured.notDue.push({ organiserId, why: 'no post naming the night has gone out yet' })
      continue
    }
    const city = await db.from('cities').select('name').eq('slug', kit.city).maybeSingle()
    if (city.error) throw new Error(`cities: ${city.error.message}`)
    const contactId = byOrganiser.get(organiserId)!
    const r = await draftFromTemplate(db, {
      contactId,
      templateKey: 'featured',
      purpose: 'relationship',
      extraFields: featuredFields({ title: event.data.title, cityName: city.data?.name ?? null, wentOutAt, caption: rev.data?.caption ?? null, link: kit.link, images: kitImages(deps.origin, kit.id) }),
      trackedLink: kit.link,
      contextKey: contextKeys.kit(kit.id),
      scheduledFor: deps.now,
      origin: deps.origin,
      draftedBy: deps.actingUser,
    })
    if (r.state === 'refused') report.featured.refused.push({ contactId, why: r.reason })
    else if (r.state === 'held by policy') report.featured.held.push({ contactId, why: [r.reason] })
    else if (r.value.state === 'held') report.featured.held.push({ contactId, why: r.value.heldBecause })
    else report.featured.queued++
  }
  // Message 10: each withdrawal of the last fortnight, once its two promises are true, to the partner who said yes.
  const withdrawals = await db
    .from('organiser_permissions')
    .select('id, organisation_id, withdrawn_at')
    .not('withdrawn_at', 'is', null)
    .not('organisation_id', 'is', null)
    .gte('withdrawn_at', new Date(deps.now.getTime() - WITHDRAWAL_LOOKBACK_DAYS * 86_400_000).toISOString())
    .order('withdrawn_at')
    .limit(200)
  if (withdrawals.error) throw new Error(`organiser_permissions: ${withdrawals.error.message}`)
  const templateTen = await db.from('outreach_templates').select('id').eq('key', 'withdrawal_confirmed')
  if (templateTen.error) throw new Error(`outreach_templates: ${templateTen.error.message}`)
  const tenIds = (templateTen.data ?? []).map((x) => x.id)
  for (const w of withdrawals.data ?? []) {
    const nights = await db.from('events').select('venue_id').eq('organisation_id', w.organisation_id as string).not('venue_id', 'is', null).limit(500)
    if (nights.error) throw new Error(`events: ${nights.error.message}`)
    const venueIds = [...new Set((nights.data ?? []).map((e) => e.venue_id as string))]
    if (venueIds.length === 0) continue
    const owners = await db.from('organiser_venues').select('organiser_id').in('venue_id', venueIds)
    if (owners.error) throw new Error(`organiser_venues: ${owners.error.message}`)
    const organiserId = (owners.data ?? []).map((o) => o.organiser_id).find((o) => byOrganiser.has(o) && (!deps.organisers || deps.organisers.includes(o)))
    if (!organiserId) continue
    const contactId = byOrganiser.get(organiserId)!
    const partnerContacts = await db.from('organiser_contacts').select('id').eq('organiser_id', organiserId)
    if (partnerContacts.error) throw new Error(`organiser_contacts: ${partnerContacts.error.message}`)
    const contactIds = (partnerContacts.data ?? []).map((c) => c.id)
    if (tenIds.length > 0) {
      const told = await db.from('outreach_touches').select('id').in('contact_id', contactIds).in('template_id', tenIds).neq('state', 'void').gte('drafted_at', w.withdrawn_at as string).limit(1)
      if (told.error) throw new Error(`outreach_touches: ${told.error.message}`)
      if ((told.data ?? []).length > 0) continue
    }
    const assets = await db.from('social_assets').select('asset_url').eq('permission_id', w.id)
    if (assets.error) throw new Error(`social_assets: ${assets.error.message}`)
    const urls = (assets.data ?? []).map((a) => a.asset_url as string).filter(Boolean)
    const why = withdrawalConfirmationRefusal({ unpostedShowing: await unpostedPiecesShowing(db, urls), coversShowing: await coversShowing(db, urls) })
    if (why) {
      report.withdrawal.notDue.push({ organiserId, why })
      continue
    }
    const thread = await db.from('outreach_touches').select('subject').eq('contact_id', contactId).not('subject', 'is', null).order('drafted_at', { ascending: false }).limit(1)
    if (thread.error) throw new Error(`outreach_touches: ${thread.error.message}`)
    const subject = thread.data?.[0]?.subject ? String(thread.data[0].subject).replace(/^(re|fw|fwd):\s*/i, '') : null
    const r = await draftFromTemplate(db, { contactId, templateKey: 'withdrawal_confirmed', purpose: 'relationship', extraFields: { 'thread subject': subject }, contextKey: contextKeys.withdrawal(w.id), scheduledFor: deps.now, origin: deps.origin, draftedBy: deps.actingUser })
    if (r.state === 'refused') report.withdrawal.refused.push({ contactId, why: r.reason })
    else if (r.state === 'held by policy') report.withdrawal.held.push({ contactId, why: [r.reason] })
    else if (r.value.state === 'held') report.withdrawal.held.push({ contactId, why: r.value.heldBecause })
    else report.withdrawal.queued++
  }
  return report
}

/**
 * MESSAGE 10, WITHDRAWAL CONFIRMED (the PM's messages file; the project manager's 21:42, 29 October 2026). Its words
 * promise two facts: "Your images are off every post that hasn't gone out yet" and "your listing now uses our standard
 * design". So it is drafted only when no unposted piece's newest version and no listing cover still shows any image the
 * withdrawal covered (window 2's withdraw marks them, window 3's hourly sweep regenerates the pieces); until then the
 * next run asks again. It goes to the partner who said yes, in their own thread (no earlier message: held for Lawal, a
 * missing field); an organisation with no such contact gets no message 10 from here, said plainly.
 */
export const WITHDRAWAL_LOOKBACK_DAYS = 14

export function withdrawalConfirmationRefusal(s: { unpostedShowing: number; coversShowing: number }): string | null {
  if (s.unpostedShowing > 0) return `${s.unpostedShowing} unposted piece${s.unpostedShowing === 1 ? '' : 's'} still show a withdrawn image`
  if (s.coversShowing > 0) return `${s.coversShowing} listing cover${s.coversShowing === 1 ? '' : 's'} still show a withdrawn image`
  return null
}

/** How many pieces not yet posted still show one of these images in their newest version. */
async function unpostedPiecesShowing(db: Admin, urls: readonly string[]): Promise<number> {
  if (urls.length === 0) return 0
  const posted = await db.from('social_piece_postings').select('piece_id').limit(5000)
  if (posted.error) throw new Error(`social_piece_postings: ${posted.error.message}`)
  // A partner kit Lawal sent by email has gone as surely as one marked sent (src/lib/social/kit-sent.ts).
  const gone = new Set([...(posted.data ?? []).map((g) => g.piece_id), ...(await readKitIdsSentByEmail(db))])
  const revs = await db.from('social_piece_revisions').select('piece_id, version, slides').order('version', { ascending: false }).limit(5000)
  if (revs.error) throw new Error(`social_piece_revisions: ${revs.error.message}`)
  const seen = new Set<string>()
  let showing = 0
  for (const r of revs.data ?? []) {
    if (gone.has(r.piece_id) || seen.has(r.piece_id)) continue
    seen.add(r.piece_id)
    const slides = JSON.stringify(r.slides ?? [])
    if (urls.some((u) => slides.includes(u))) showing++
  }
  return showing
}

/** How many listings still use one of these images as their cover. */
async function coversShowing(db: Admin, urls: readonly string[]): Promise<number> {
  if (urls.length === 0) return 0
  const covers = await db.from('events').select('id', { count: 'exact', head: true }).in('cover_image_url', [...urls])
  if (covers.error) throw new Error(`events: ${covers.error.message}`)
  return covers.count ?? 0
}


/** When a post naming the night, other than the partner's own kit, first went out: recorded posted, or published. */
async function postNamingNightWentOut(db: Admin, eventId: string, kitId: string): Promise<Date | null> {
  const revisions = await db.from('social_piece_revisions').select('piece_id').contains('event_ids', [eventId]).neq('piece_id', kitId).limit(200)
  if (revisions.error) throw new Error(`social_piece_revisions: ${revisions.error.message}`)
  const pieceIds = [...new Set((revisions.data ?? []).map((r) => r.piece_id))]
  if (pieceIds.length === 0) return null
  const posted = await db.from('social_piece_postings').select('posted_at').in('piece_id', pieceIds).neq('post_url', 'sent').order('posted_at').limit(1)
  if (posted.error) throw new Error(`social_piece_postings: ${posted.error.message}`)
  const published = await db.from('social_piece_schedules').select('published_at').in('piece_id', pieceIds).eq('state', 'published').order('published_at').limit(1)
  if (published.error) throw new Error(`social_piece_schedules: ${published.error.message}`)
  const times = [posted.data?.[0]?.posted_at, published.data?.[0]?.published_at].filter((t): t is string => typeof t === 'string').map((t) => new Date(t))
  return times.length === 0 ? null : new Date(Math.min(...times.map((t) => t.getTime())))
}

/**
 * MESSAGE 7, YOU'RE FEATURED (the PM's messages file; the engine plan's part G: "kit sent to the organiser when their
 * post goes out"; the PM's ruling of 29 October, 16:28). The kit is window 3's partner_kit piece: its approved caption and
 * its own tracked link. Its story is window 3's public /kit/<piece>/<n> (approved kits only). A partner kit is made as a
 * story alone, so the feed image stays empty; message 7's version 2 (the PM's ruling of 29 October, 17:31,
 * scripts/ops/data/outreach-templates-29oct-v2.json) names the story card only, so it goes by itself once every field is
 * filled. Under version 1, which names a feed image, it is held for Lawal on that field.
 */
export const FEATURED_LOOKBACK_DAYS = 14

/** A partner kit's public images (window 3's /kit route): its first slide as the story; no feed version is made. */
export function kitImages(origin: string, pieceId: string): { feed: string | null; story: string | null } {
  return { feed: null, story: `${origin.replace(/\/+$/, '')}/kit/${pieceId}/1` }
}

export function featuredFields(k: { title: string; cityName: string | null; wentOutAt: Date; caption: string | null; link: string; images: { feed: string | null; story: string | null } | null }): Record<string, string | null> {
  return {
    night: k.title,
    city: k.cityName,
    day: new Intl.DateTimeFormat('en-AU', { weekday: 'long', timeZone: 'Australia/Melbourne' }).format(k.wentOutAt),
    caption: k.caption,
    'tracked link': k.link,
    'feed image': k.images?.feed ?? null,
    'story version': k.images?.story ?? null,
  }
}

/**
 * MESSAGE 8, AFTER YOUR NIGHT (the PM's messages file: "2 days after; counted figures only ... clicks never called
 * sales"; the PM's ruling of 29 October, 16:28; window 5's 16:33: the send is recorded once, on this message's row).
 * Its figures are window 5's organiser_night_reports, read as they were counted; a field the report does not hold stays
 * empty, so the message is held for Lawal rather than saying a number nobody counted.
 */
// Message 8's own window lives in after-your-night.ts, read by the planner here and by the sender at send time.
export { AFTER_YOUR_NIGHT_DUE_DAYS, AFTER_YOUR_NIGHT_STALE_DAYS, afterYourNightRefusal, nightPartner } from './after-your-night'


const countOf = (v: unknown): string | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? String(v) : null)

/** The message's fields from a report's figures (window 5's NightFigures), each a counted number or empty. */
export function afterYourNightFields(figures: unknown, title: string): Record<string, string | null> {
  const f = (figures && typeof figures === 'object' ? figures : {}) as { viewers?: unknown; pressesOut?: { people?: unknown }; ownLink?: { arrivals?: unknown } | null }
  return {
    night: title,
    gig: 'night',
    views: countOf(f.viewers),
    clicks: countOf(f.pressesOut?.people),
    'share clicks': f.ownLink ? countOf(f.ownLink.arrivals) : null,
  }
}

/* ------------------------------------------------------------------ the learning loop's judgement */

export type JudgeReport = { judged: { playId: string; outcome: JudgedOutcome; z: number | null; a: { sent: number; claims: number }; b: { sent: number; claims: number } }[]; waiting: { playId: string; why: string }[] }

/**
 * THE ONE JUDGEMENT OF EACH PLAY's TEST (src/lib/outreach/learning.ts; the engine plan's FULL AUTOMATION). For each
 * approved play with a variant and no judgement yet: once both halves have sent their size and the claim window has
 * passed, each first message counts as a claim when its organiser's venue (or a night at it) was claimed and verified
 * after that message went; the halves are compared by judgeVariant and the judgement is written once with its figures.
 * Nothing is judged on opens, and nothing before the window has passed.
 */
export async function judgePlays(db: Admin, now: Date): Promise<JudgeReport> {
  const report: JudgeReport = { judged: [], waiting: [] }
  const plays = await db.from('outreach_plays').select('id, test_per_half').eq('state', 'approved').not('variant_template_id', 'is', null)
  if (plays.error) throw new Error(`outreach_plays: ${plays.error.message}`)
  for (const play of plays.data ?? []) {
    const done = await db.from('outreach_play_judgements').select('id').eq('play_id', play.id).maybeSingle()
    if (done.error) throw new Error(`outreach_play_judgements: ${done.error.message}`)
    if (done.data) continue
    const sent = await db.from('outreach_touches').select('contact_id, half, sent_at').eq('play_id', play.id).eq('step', 1).eq('state', 'sent').not('half', 'is', null).limit(5000)
    if (sent.error) throw new Error(`outreach_touches: ${sent.error.message}`)
    const rows = (sent.data ?? []).filter((r) => r.sent_at && (r.half === 'a' || r.half === 'b'))
    const sentA = rows.filter((r) => r.half === 'a').length
    const sentB = rows.length - sentA
    const lastSentAt = new Date(Math.max(0, ...rows.map((r) => new Date(r.sent_at as string).getTime())))
    if (!readyToJudge({ sentA, sentB, testPerHalf: play.test_per_half ?? Number.POSITIVE_INFINITY, lastSentAt, now })) {
      report.waiting.push({ playId: play.id, why: `a ${sentA}, b ${sentB} of ${play.test_per_half} sent; judged ${CLAIM_WINDOW_DAYS} days after the last` })
      continue
    }
    const tally: { half: Half; claimedAfter: boolean }[] = []
    for (const r of rows) tally.push({ half: r.half as Half, claimedAfter: await claimedAfter(db, r.contact_id, new Date(r.sent_at as string)) })
    const arms = armsOf(tally)
    const j = judgeVariant(arms.a, arms.b)
    const written = await db.from('outreach_play_judgements').insert({
      play_id: play.id, sent_a: arms.a.sent, claims_a: arms.a.claims, sent_b: arms.b.sent, claims_b: arms.b.claims,
      z: j.z, outcome: j.outcome, why: j.why.slice(0, 500), alpha: ALPHA, critical: Z_CRITICAL,
    })
    if (written.error) throw new Error(`outreach_play_judgements: ${written.error.message}`)
    report.judged.push({ playId: play.id, outcome: j.outcome, z: j.z, a: arms.a, b: arms.b })
  }
  return report
}


/** Whether the organiser behind a contact claimed one of its venues, or a night at one, verified after the given moment. */
async function claimedAfter(db: Admin, contactId: string, after: Date): Promise<boolean> {
  const contact = await db.from('organiser_contacts').select('organiser_id').eq('id', contactId).maybeSingle()
  if (contact.error) throw new Error(`organiser_contacts: ${contact.error.message}`)
  if (!contact.data) return false
  const links = await db.from('organiser_venues').select('venue_id').eq('organiser_id', contact.data.organiser_id)
  if (links.error) throw new Error(`organiser_venues: ${links.error.message}`)
  const venueIds = (links.data ?? []).map((l) => l.venue_id)
  if (venueIds.length === 0) return false
  const byVenue = await db.from('listing_claims').select('id', { count: 'exact', head: true }).in('venue_id', venueIds).in('status', ['verified', 'manual_approved']).gt('verified_at', after.toISOString())
  if (byVenue.error) throw new Error(`listing_claims: ${byVenue.error.message}`)
  if ((byVenue.count ?? 0) > 0) return true
  const nights = await db.from('events').select('id').in('venue_id', venueIds).limit(1000)
  if (nights.error) throw new Error(`events: ${nights.error.message}`)
  const eventIds = (nights.data ?? []).map((e) => e.id)
  if (eventIds.length === 0) return false
  const byNight = await db.from('listing_claims').select('id', { count: 'exact', head: true }).in('event_id', eventIds).in('status', ['verified', 'manual_approved']).gt('verified_at', after.toISOString())
  if (byNight.error) throw new Error(`listing_claims: ${byNight.error.message}`)
  return (byNight.count ?? 0) > 0
}
