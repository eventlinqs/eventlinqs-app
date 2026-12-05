import { describe, expect, it, vi } from 'vitest'
import { fakeOutreachDb, type Tables } from '../../helpers/outreach-db-fake'

/*
 * ROW 90, A CITY NOBODY RECORDED IS NOT A REFUSAL (Lawal, 5 December 2026, 23:55, through the PM's 00:00 of 6 December (1):
 * "an optional field missing changes the letter or its timing (the send window falls back to Melbourne, sender.ts) and
 * never refuses it"; city named optional).
 *
 * THE INCIDENT, on production at 23:35 on 5 December 2026 (OUR DATA, EVIDENCE/EL-5DEC/acquisition/monday-queue-2336.txt
 * and nocity-roads-out.txt): Monday's queue held nothing, because the eight organisers with addresses on their own
 * sites were each placed in no city by any road, and the general letter's planner skipped every one "no city found".
 *
 * These drive the real planner and the real acq_first template text against the in-memory fake: under the general play an
 * organiser no road places is drafted the letter without its city's words, held for nothing; a play that names its own
 * cities keeps them as its definition; a known city outside the four guide cities stays outside the general letter.
 */
vi.mock('@/lib/outreach/facts', () => ({
  factsForContact: vi.fn(async (_db: unknown, contactId: string) =>
    contactId === 'c-hall'
      ? { organiser: 'Geelong Town Hall Events', 'what they run, or events': 'events', city: 'Geelong', 'city slug': 'geelong' }
      : contactId === 'c-perth'
        ? { organiser: 'Perth Arts Nights', 'what they run, or events': 'events', city: 'Perth', 'city slug': 'perth' }
        : { organiser: 'Bayside Arts Collective', 'what they run, or events': 'events' },
  ),
}))
vi.mock('@/lib/outreach/their-nights', async (original) => ({ ...(await original<Record<string, unknown>>()), readTheirNights: async () => [] }))
// The five roads' answer (held by organiser-city's own tests; road 4 reads listings with an .or() the fake does not hold):
// the hall by its linked venue in Geelong, the Perth organiser by its venue in Perth, and Bayside by none.
const ROADS: Record<string, string> = { 'o-hall': 'geelong', 'o-perth': 'perth' }
vi.mock('@/lib/outreach/organiser-city', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  organiserCitySlugs: async (_db: unknown, organisers: { id: string }[]) => new Map(organisers.filter((o) => ROADS[o.id]).map((o) => [o.id, ROADS[o.id]])),
}))

const { standingApprovals } = await import('@/lib/outreach/self-queue')
const { standingVersionOf } = await import('@/lib/outreach/standing-play')
const { planPlays, SKIP } = await import('@/lib/outreach/planner')
const { readAcqPool } = await import('@/lib/outreach/acq-pool')

const FOUNDER = '3b753251-0000-4000-8000-000000000001'
const ORIGIN = 'https://www.eventlinqs.com.au'
const RUN = new Date('2026-12-06T12:00:00Z')
const VERSION = standingVersionOf(standingApprovals()) ?? 0
const APPROVED = standingApprovals().find((a) => a.key === 'acq_first' && a.version === VERSION)!

const play = (cohort_rule: Record<string, unknown>) => ({
  id: 'p-standing', name: 'ACQ-FIRST: standing acquisition', state: 'approved', created_at: '2026-12-05T11:45:15Z', cohort_rule,
  step1_template_id: 'tpl-acq', step2_template_id: null, step3_template_id: null, variant_template_id: null, test_per_half: null,
  cap_start: 20, cap_step: 20, cap_max: 200, approved_by: FOUNDER, approved_at: '2026-12-05T08:35:00Z', created_by: FOUNDER,
})
const contact = (id: string, organiser: string, address: string) => ({
  id, organiser_id: organiser, address, channel: 'email', basis: 'conspicuous_publication', no_marketing_statement_checked: true,
  unsubscribe_token: `00000000-0000-4000-8000-0000000001${id.length}${id.charCodeAt(2) % 10}`, person_name: null, created_at: '2026-12-05T00:00:00Z',
})

function world(cohort_rule: Record<string, unknown>): Tables {
  return {
    outreach_plays: [play(cohort_rule)],
    outreach_templates: [{ id: 'tpl-acq', key: 'acq_first', version: VERSION, channel: 'email', purpose: 'cadence', step: 1, subject: APPROVED.subject, body: APPROVED.body }],
    organisers: [
      { id: 'o-bayside', name: 'Bayside Arts Collective', organisation_id: null, is_test: false, found_on: 'https://beat.com.au/gig-guide/bayside-arts-collective', website_url: 'https://www.baysidearts.org.au', city_slug: null },
      { id: 'o-hall', name: 'Geelong Town Hall Events', organisation_id: null, is_test: false, found_on: null, website_url: 'https://www.geelongtownhall.com.au', city_slug: null },
      { id: 'o-perth', name: 'Perth Arts Nights', organisation_id: null, is_test: false, found_on: null, website_url: 'https://www.perthartsnights.com.au', city_slug: null },
    ],
    organiser_contacts: [
      contact('c-bayside', 'o-bayside', 'hello@baysidearts.org.au'),
      contact('c-hall', 'o-hall', 'events@geelongtownhall.com.au'),
      contact('c-perth', 'o-perth', 'hello@perthartsnights.com.au'),
    ],
    organiser_venues: [
      { organiser_id: 'o-hall', venue_id: 'v-hall' },
      { organiser_id: 'o-perth', venue_id: 'v-perth' },
    ],
    venues: [
      { id: 'v-hall', slug: 'geelong-town-hall', city_slug: 'geelong', removed_at: null },
      { id: 'v-perth', slug: 'perth-arts-hall', city_slug: 'perth', removed_at: null },
    ],
    events: [],
    organisations: [],
    outreach_touches: [],
    outreach_replies: [],
    outreach_unsubscribes: [],
    outreach_delivery_events: [],
  }
}
const lettersTo = (tables: Tables, contactId: string) => tables.outreach_touches.filter((t) => t.contact_id === contactId && t.state !== 'void')

describe('the general letter to an organiser no road places in a city', () => {
  it('is drafted without its city words, held for nothing; the guide city organiser gets the whole letter; a known city outside the four is skipped', async () => {
    const { db, tables } = fakeOutreachDb(world({ general: true }), { outreach_play_cap_today: () => 20 })
    const [report] = await planPlays(db, { now: RUN, origin: ORIGIN, actingUser: FOUNDER })

    const bayside = lettersTo(tables, 'c-bayside')
    expect(bayside).toHaveLength(1)
    expect(bayside[0].held_because).toEqual([])
    expect(String(bayside[0].body)).toContain('our events guide')
    expect(String(bayside[0].body)).not.toMatch(/\[city\]|\/city\//i)

    const hall = lettersTo(tables, 'c-hall')
    expect(hall).toHaveLength(1)
    expect(String(hall[0].body)).toContain('our Geelong events guide')
    expect(String(hall[0].body)).toContain('eventlinqs.com.au/city/geelong')

    expect(lettersTo(tables, 'c-perth')).toEqual([])
    expect(report.notDrafted).toContainEqual({ contactId: 'c-perth', why: `${SKIP.otherCity} (perth)` })
    expect((report.notDrafted ?? []).map((n) => n.contactId)).not.toContain('c-bayside')
  })

  it('a play that names its own cities keeps them as its definition: the organiser with no city is not in it, and says why', async () => {
    const { db, tables } = fakeOutreachDb(world({ general: true, cities: ['geelong'] }), { outreach_play_cap_today: () => 20 })
    const [report] = await planPlays(db, { now: RUN, origin: ORIGIN, actingUser: FOUNDER })
    expect(lettersTo(tables, 'c-bayside')).toEqual([])
    expect(report.notDrafted).toContainEqual({ contactId: 'c-bayside', why: SKIP.noCity })
    expect(lettersTo(tables, 'c-hall')).toHaveLength(1)
  })

  it("the pool the 08:00 report counts holds the organiser with no city and the guide city one, never the known other city", async () => {
    const { db } = fakeOutreachDb(world({ general: true }))
    expect(await readAcqPool(db, RUN)).toBe(2)
  })
})
