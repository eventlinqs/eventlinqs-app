import { describe, expect, it, vi } from 'vitest'
import { fakeOutreachDb, type Tables } from '../../helpers/outreach-db-fake'

/*
 * THE STANDING ACQUISITION PLAY (lessons register row 87; Lawal's 19:35 of 5 December 2026, condition 1).
 *
 * THE INCIDENT. The one drafter of an acquisition first letter reads only approved plays (planner.ts planPlays), and every
 * play was a person's one off production write. When Lawal closed the previous campaign on 30 November 2026 every play
 * ended, and from then a live sender with his standing approval of acq_first and cleared addresses drafted nothing.
 *
 * These drive the real ensureStandingPlay and the real planner against the in-memory fake (tests/helpers/outreach-db-fake.ts).
 * The last case reproduces the incident (no approved play: nothing drafted) and then the cure (the run makes the standing
 * play: the cleared organiser's first letter is drafted).
 */
vi.mock('@/lib/outreach/facts', () => ({ factsForContact: vi.fn(async () => ({})) }))
// The organiser has no night listed (the general letter's night rule is held by general-first-letter.test.ts; the fake has
// no .or(), and a night read that fails holds the letter, never writes it on a guess).
vi.mock('@/lib/outreach/their-nights', async (original) => ({ ...(await original<Record<string, unknown>>()), readTheirNights: async () => [] }))

const { ensureStandingPlay, readStandingPlay, standingVersionOf, ENGINE_REPLACED, STANDING_AUTHORITY, STANDING_PLAY_NAME, STANDING_PREFIX, STANDING_RAMP } = await import('@/lib/outreach/standing-play')
const { standingApprovals } = await import('@/lib/outreach/self-queue')
const { planPlays } = await import('@/lib/outreach/planner')

const FOUNDER = '3b753251-0000-4000-8000-000000000001'
const ORIGIN = 'https://www.eventlinqs.com.au'
// 23:00 in Melbourne on Sunday 6 December 2026: the night before Monday's first window.
const RUN = new Date('2026-12-06T12:00:00Z')
const VERSION = standingVersionOf(standingApprovals())

const ACQ = (version: number, id = `tpl-acq-${version}`) => ({
  id, key: 'acq_first', version, channel: 'email', purpose: 'cadence', step: 1, subject: 'Complimentary EventLinqs listing for [organiser]', body: 'Hi [organiser] team,',
})
const ENDED_GENERAL = {
  id: 'p-general', name: 'General first letters, to organisers with no night due its event letter', state: 'ended', created_at: '2026-11-25T16:29:57Z',
  cohort_rule: { general: true }, step1_template_id: `tpl-acq-${VERSION}`, step2_template_id: null, step3_template_id: null, variant_template_id: null, test_per_half: null,
  paused_reason: 'Lawal 30 Nov 21:49: the previous acquisition campaign is closed. Ended, never resumed: a new campaign is a new play with its own approval.',
}

function world(extra: Partial<Tables> = {}): Tables {
  return {
    outreach_plays: [ENDED_GENERAL],
    outreach_templates: [ACQ(VERSION ?? 0)],
    organisers: [{ id: 'o-hall', name: 'Geelong Town Hall Events', organisation_id: null, is_test: false, found_on: null, website_url: 'https://www.geelongtownhall.com.au', city_slug: null }],
    organiser_contacts: [{
      id: 'c-hall', organiser_id: 'o-hall', address: 'events@geelongtownhall.com.au', channel: 'email', basis: 'conspicuous_publication', no_marketing_statement_checked: true,
      unsubscribe_token: '00000000-0000-4000-8000-000000000101', person_name: null, created_at: '2026-10-29T00:00:00Z',
    }],
    organiser_venues: [{ organiser_id: 'o-hall', venue_id: 'v-hall' }],
    venues: [{ id: 'v-hall', slug: 'geelong-town-hall', city_slug: 'geelong', removed_at: null }],
    events: [],
    organisations: [],
    outreach_touches: [],
    outreach_replies: [],
    outreach_unsubscribes: [],
    outreach_delivery_events: [],
    ...extra,
  }
}

describe('the standing approval the play runs under', () => {
  it('is the newest acq_first version Lawal holds on, and one is on today', () => {
    expect(standingVersionOf([{ key: 'acq_first', version: 1, on: true }, { key: 'acq_first', version: 2, on: true }, { key: 'acq_first', version: 3, on: false }])).toBe(2)
    expect(standingVersionOf([{ key: 'acq_first', version: 1, on: false }, { key: 'source_ask', version: 2, on: true }])).toBeNull()
    expect(VERSION).not.toBeNull()
  })
})

describe('ensureStandingPlay', () => {
  it('no play of its name: made with exactly the standing terms, under Lawal\'s recorded yes', async () => {
    const { db, tables } = fakeOutreachDb(world())
    const got = await ensureStandingPlay(db, { founderId: FOUNDER })
    expect(got.state).toBe('made')
    const made = tables.outreach_plays.filter((p) => p.name === STANDING_PLAY_NAME)
    expect(made).toHaveLength(1)
    expect(made[0]).toMatchObject({
      cohort_rule: { general: true },
      step1_template_id: `tpl-acq-${VERSION}`,
      cap_start: STANDING_RAMP.start,
      cap_step: STANDING_RAMP.step,
      cap_max: STANDING_RAMP.max,
      state: 'approved',
      approved_by: FOUNDER,
      approved_at: STANDING_AUTHORITY.at,
      created_by: FOUNDER,
    })
    expect(STANDING_RAMP).toEqual({ start: 20, step: 20, max: 200 })
    expect(STANDING_PLAY_NAME.length).toBeLessThanOrEqual(120)
    // The ended play a person closed is left exactly as it was.
    expect(tables.outreach_plays.find((p) => p.id === 'p-general')?.state).toBe('ended')
  })

  it('running already: nothing written', async () => {
    const running = { ...ENDED_GENERAL, id: 'p-standing', name: STANDING_PLAY_NAME, state: 'approved', created_at: '2026-12-05T09:00:00Z', paused_reason: null }
    const { db, tables } = fakeOutreachDb(world({ outreach_plays: [ENDED_GENERAL, running] }))
    expect(await ensureStandingPlay(db, { founderId: FOUNDER })).toEqual({ state: 'running', playId: 'p-standing' })
    expect(tables.outreach_plays).toHaveLength(2)
  })

  it("a person's stop stands: a paused or ended standing play is never replaced or resumed, and is said with its reason", async () => {
    for (const how of ['paused', 'ended'] as const) {
      const stopped = { ...ENDED_GENERAL, id: 'p-standing', name: STANDING_PLAY_NAME, state: how, created_at: '2026-12-05T09:00:00Z', paused_reason: 'Lawal stopped it' }
      const { db, tables } = fakeOutreachDb(world({ outreach_plays: [stopped] }))
      expect(await ensureStandingPlay(db, { founderId: FOUNDER })).toEqual({ state: 'stopped', playId: 'p-standing', how, reason: 'Lawal stopped it' })
      expect(tables.outreach_plays).toHaveLength(1)
      expect(tables.outreach_plays[0].state).toBe(how)
    }
  })

  it('never made on a guess: no founder account, or the approved letter not stored exactly once', async () => {
    const none = fakeOutreachDb(world())
    expect(await ensureStandingPlay(none.db, { founderId: null, founderWhy: 'there are 2 enabled founder accounts, not one' })).toEqual({
      state: 'not made',
      why: "no founder account to carry Lawal's approval: there are 2 enabled founder accounts, not one",
    })
    const twice = fakeOutreachDb(world({ outreach_templates: [ACQ(VERSION ?? 0, 'a'), ACQ(VERSION ?? 0, 'b')] }))
    expect(await ensureStandingPlay(twice.db, { founderId: FOUNDER })).toEqual({ state: 'not made', why: `acq_first version ${VERSION} is stored 2 times, not once` })
    const missing = fakeOutreachDb(world({ outreach_templates: [] }))
    expect((await ensureStandingPlay(missing.db, { founderId: FOUNDER })).state).toBe('not made')
    for (const t of [none.tables, twice.tables, missing.tables]) expect(t.outreach_plays.filter((p) => p.name === STANDING_PLAY_NAME)).toEqual([])
  })

  it('readStandingPlay reads only: null before it is made', async () => {
    const { db, tables } = fakeOutreachDb(world())
    expect(await readStandingPlay(db)).toBeNull()
    expect(tables.outreach_plays).toHaveLength(1)
  })
})

describe('THE PATHWAY (lessons row 87): no person needed between a cleared organiser and its first letter', () => {
  it('reproduced: with every play ended, a cleared organiser never written to gets nothing; cured: the run makes the standing play and the letter is drafted', async () => {
    const { db, tables } = fakeOutreachDb(world(), { outreach_play_cap_today: () => STANDING_RAMP.start })
    const before = await planPlays(db, { now: RUN, origin: ORIGIN, actingUser: FOUNDER })
    expect(before).toEqual([])
    expect(tables.outreach_touches).toEqual([])

    expect((await ensureStandingPlay(db, { founderId: FOUNDER })).state).toBe('made')
    const after = await planPlays(db, { now: RUN, origin: ORIGIN, actingUser: FOUNDER })
    expect(after.map((r) => r.name)).toEqual([STANDING_PLAY_NAME])
    const letters = tables.outreach_touches.filter((t) => t.contact_id === 'c-hall' && t.state !== 'void')
    expect(letters).toHaveLength(1)
    expect(letters[0]).toMatchObject({ step: 1, template_id: `tpl-acq-${VERSION}` })
    // A second run the same night drafts no second letter to them.
    await planPlays(db, { now: RUN, origin: ORIGIN, actingUser: FOUNDER })
    expect(tables.outreach_touches.filter((t) => t.contact_id === 'c-hall' && t.state !== 'void')).toHaveLength(1)
  })
})

/*
 * THE PM'S 21:42 OF 5 DECEMBER 2026 (Lawal's 21:37, section 11: "A missed schedule must not permanently lose the underlying
 * responsibility"): the standing play's creation survives a missed run and a deployment mid sequence. Nothing about it
 * lives in a running function: the run that made it may stop before it plans, the next quarter hour's run may never start,
 * and the run after a new deployment, a fresh module graph over the same database, finds the play and drafts the letter,
 * with one play and one letter, never two.
 */
describe("the PM's 21:42: the standing play survives a missed run and a redeploy mid sequence", () => {
  it('made, then stopped before planning; the next run missed; the run on a new deployment finds it and drafts once', async () => {
    const { db, tables } = fakeOutreachDb(world(), { outreach_play_cap_today: () => STANDING_RAMP.start })
    // 22:45 Sunday: the run makes the play, and the deployment replaces its function before it plans.
    const first = await ensureStandingPlay(db, { founderId: FOUNDER })
    expect(first.state).toBe('made')
    const playId = (first as { playId: string }).playId
    expect(tables.outreach_touches).toEqual([])
    // 23:00: that quarter hour's run never starts. Nothing runs, and nothing waits in memory for it.
    // 23:15: the run on the new deployment, every module loaded afresh over the same database.
    vi.resetModules()
    const fresh = await import('@/lib/outreach/standing-play')
    const freshPlanner = await import('@/lib/outreach/planner')
    expect(fresh.ensureStandingPlay).not.toBe(ensureStandingPlay)
    expect(await fresh.ensureStandingPlay(db, { founderId: FOUNDER })).toEqual({ state: 'running', playId })
    expect(tables.outreach_plays.filter((p) => p.name === STANDING_PLAY_NAME)).toHaveLength(1)
    const planned = await freshPlanner.planPlays(db, { now: RUN, origin: ORIGIN, actingUser: FOUNDER })
    expect(planned.map((r) => r.name)).toEqual([STANDING_PLAY_NAME])
    const letters = tables.outreach_touches.filter((t) => t.contact_id === 'c-hall' && t.state !== 'void')
    expect(letters).toHaveLength(1)
    expect(letters[0]).toMatchObject({ step: 1, template_id: `tpl-acq-${VERSION}` })
  })
})

/*
 * THE ACQUISITION RESPONSIBILITY OUTLIVES ANY ONE PLAY (Lawal, 5 December 2026, 22:36, through the PM's 22:44 (1): "the
 * standing play must never be the one thing that, if lost, stops acquisition"; each failure drilled by planting it). The
 * organisers stay owed whatever happens to the play: the pool the 08:00 report reads (acq-pool.ts) never reads a play, so
 * a lost play is an empty queue while eligible organisers wait, a fault every business morning; and the engine renews or
 * replaces the play on its own. A person's stop is the one exception, and stands (revoked authority prevents execution).
 */
describe("Lawal's 22:36: the acquisition responsibility outlives any one play", () => {
  const V = VERSION ?? 0
  const NEXT = V + 1
  // A fresh row each time: the fake writes its updates into the very objects it was given (outreach-db-fake.ts, the
  // update's Object.assign), so a shared row ended by one case would arrive ended in the next.
  const running = () => ({ ...ENDED_GENERAL, id: 'p-standing', name: STANDING_PLAY_NAME, state: 'approved', created_at: '2026-12-05T11:45:15Z', paused_reason: null })
  const approvalsOf = (...versions: number[]) => versions.map((version) => ({ key: 'acq_first', version, on: true }))
  const lettersTo = (tables: Tables, contact: string) => tables.outreach_touches.filter((t) => t.contact_id === contact && t.state !== 'void')
  const standing = (tables: Tables) => tables.outreach_plays.filter((p) => String(p.name).startsWith(STANDING_PREFIX))
  // A refusal planted at one table and operation: the provider refusing that write, everything else as it was.
  const refusing = (db: ReturnType<typeof fakeOutreachDb>['db'], table: string, op: 'insert' | 'update', message: string) =>
    new Proxy(db, {
      get(target, key, receiver) {
        if (key !== 'from') return Reflect.get(target, key, receiver)
        return (t: string) => {
          const b = target.from(t as never) as unknown as Record<string, unknown>
          if (t !== table) return b
          return new Proxy(b, {
            get(bt, bk, br) {
              if (bk !== op) return Reflect.get(bt, bk, br)
              const chain: Record<string, unknown> = {}
              const refused = async () => ({ data: null, error: { message } })
              for (const k of ['select', 'single', 'maybeSingle', 'eq', 'then']) chain[k] = k === 'then' ? (ok: (v: unknown) => unknown) => refused().then(ok) : k === 'single' || k === 'maybeSingle' ? refused : () => chain
              return () => chain
            },
          })
        }
      },
    }) as typeof db

  it('needing replacement: a newer approved letter gets its own play, made first, and only then the older ends with the engine\'s reason; letters draft from the newer', async () => {
    const { db, tables } = fakeOutreachDb(world({ outreach_plays: [ENDED_GENERAL, running()], outreach_templates: [ACQ(V), ACQ(NEXT, 'tpl-acq-next')] }), {
      outreach_play_cap_today: () => STANDING_RAMP.start,
    })
    const got = await ensureStandingPlay(db, { founderId: FOUNDER, approvals: approvalsOf(V, NEXT) })
    expect(got.state).toBe('made')
    const plays = standing(tables)
    expect(plays).toHaveLength(2)
    const newer = plays.find((p) => p.id !== 'p-standing')
    expect(newer).toMatchObject({ name: `${STANDING_PLAY_NAME}, acq_first v${NEXT}`, step1_template_id: 'tpl-acq-next', state: 'approved', approved_by: FOUNDER })
    expect(String(newer?.name).length).toBeLessThanOrEqual(120)
    const older = plays.find((p) => p.id === 'p-standing')
    expect(older?.state).toBe('ended')
    expect(String(older?.paused_reason)).toBe(`${ENGINE_REPLACED}: the standing play on acq_first version ${NEXT} took its place`)
    expect(await readStandingPlay(db)).toEqual({ state: 'running', playId: newer?.id })
    await planPlays(db, { now: RUN, origin: ORIGIN, actingUser: FOUNDER })
    expect(lettersTo(tables, 'c-hall').map((t) => t.template_id)).toEqual(['tpl-acq-next'])
    // The next run finds it as it is: nothing written.
    expect(await ensureStandingPlay(db, { founderId: FOUNDER, approvals: approvalsOf(V, NEXT) })).toEqual({ state: 'running', playId: newer?.id })
    expect(standing(tables)).toHaveLength(2)
  })

  it('refused: a replacement the database refuses leaves the older play running and drafting, and says why; the next run makes it', async () => {
    const world0 = world({ outreach_plays: [ENDED_GENERAL, running()], outreach_templates: [ACQ(V), ACQ(NEXT, 'tpl-acq-next')] })
    const { db, tables } = fakeOutreachDb(world0, { outreach_play_cap_today: () => STANDING_RAMP.start })
    const got = await ensureStandingPlay(refusing(db, 'outreach_plays', 'insert', 'the database was not reachable (planted)'), { founderId: FOUNDER, approvals: approvalsOf(V, NEXT) })
    expect(got).toEqual({
      state: 'not made',
      why: `the standing play on acq_first version ${NEXT} could not be written: the database was not reachable (planted) (the play on acq_first version ${V} keeps running)`,
    })
    expect(standing(tables).map((p) => [p.id, p.state])).toEqual([['p-standing', 'approved']])
    await planPlays(db, { now: RUN, origin: ORIGIN, actingUser: FOUNDER })
    expect(lettersTo(tables, 'c-hall')).toHaveLength(1)
    // The refusal passes: the next run replaces it, and the organiser already written to is never written to again.
    expect((await ensureStandingPlay(db, { founderId: FOUNDER, approvals: approvalsOf(V, NEXT) })).state).toBe('made')
    await planPlays(db, { now: RUN, origin: ORIGIN, actingUser: FOUNDER })
    expect(lettersTo(tables, 'c-hall')).toHaveLength(1)
  })

  it('refused before it was ever made: the organisers stay owed, untouched, and the run after the cause clears makes it and drafts once', async () => {
    const twice = world({ outreach_templates: [ACQ(V, 'a'), ACQ(V, 'b')] })
    const { db, tables } = fakeOutreachDb(twice, { outreach_play_cap_today: () => STANDING_RAMP.start })
    expect((await ensureStandingPlay(db, { founderId: FOUNDER })).state).toBe('not made')
    expect(await planPlays(db, { now: RUN, origin: ORIGIN, actingUser: FOUNDER })).toEqual([])
    expect(tables.outreach_touches).toEqual([])
    tables.outreach_templates.splice(1, 1)
    expect((await ensureStandingPlay(db, { founderId: FOUNDER })).state).toBe('made')
    await planPlays(db, { now: RUN, origin: ORIGIN, actingUser: FOUNDER })
    expect(lettersTo(tables, 'c-hall')).toHaveLength(1)
  })

  it("expired or replaced by the engine is never a person's stop: a standing play the engine ended is made again", async () => {
    const engineEnded = { ...running(), state: 'ended', paused_reason: `${ENGINE_REPLACED}: the standing play on acq_first version ${V} took its place` }
    const { db, tables } = fakeOutreachDb(world({ outreach_plays: [ENDED_GENERAL, engineEnded] }))
    expect((await ensureStandingPlay(db, { founderId: FOUNDER })).state).toBe('made')
    expect(standing(tables).filter((p) => p.state === 'approved')).toHaveLength(1)
  })

  it('two left running (a run stopped between making the newer and ending the older): the next run ends the older and keeps one', async () => {
    const newer = { ...running(), id: 'p-next', name: `${STANDING_PLAY_NAME}, acq_first v${NEXT}`, step1_template_id: 'tpl-acq-next' }
    const { db, tables } = fakeOutreachDb(world({ outreach_plays: [ENDED_GENERAL, running(), newer], outreach_templates: [ACQ(V), ACQ(NEXT, 'tpl-acq-next')] }))
    expect(await ensureStandingPlay(db, { founderId: FOUNDER, approvals: approvalsOf(V, NEXT) })).toEqual({ state: 'running', playId: 'p-next' })
    expect(standing(tables).map((p) => [p.id, p.state])).toEqual([['p-standing', 'ended'], ['p-next', 'approved']])
  })

  it('an interrupted run: the organisers it did not reach are drafted by the next run, each once', async () => {
    const two = world({
      outreach_plays: [ENDED_GENERAL, running()],
      organisers: [
        ...world().organisers,
        { id: 'o-arts', name: 'Bayside Arts Collective', organisation_id: null, is_test: false, found_on: null, website_url: 'https://www.baysidearts.org.au', city_slug: null },
      ],
      organiser_contacts: [
        ...world().organiser_contacts,
        {
          id: 'c-arts', organiser_id: 'o-arts', address: 'hello@baysidearts.org.au', channel: 'email', basis: 'conspicuous_publication', no_marketing_statement_checked: true,
          unsubscribe_token: '00000000-0000-4000-8000-000000000102', person_name: null, created_at: '2026-10-29T00:00:00Z',
        },
      ],
      organiser_venues: [...world().organiser_venues, { organiser_id: 'o-arts', venue_id: 'v-hall' }],
    })
    const { db, tables } = fakeOutreachDb(two, { outreach_play_cap_today: () => STANDING_RAMP.start })
    // The run is stopped as it writes its first letter (a deployment, a timeout): planted at the letters' table.
    await planPlays(refusing(db, 'outreach_touches', 'insert', 'the function was stopped (planted)'), { now: RUN, origin: ORIGIN, actingUser: FOUNDER }).catch(() => [])
    expect(tables.outreach_touches).toEqual([])
    await planPlays(db, { now: RUN, origin: ORIGIN, actingUser: FOUNDER })
    expect(lettersTo(tables, 'c-hall')).toHaveLength(1)
    expect(lettersTo(tables, 'c-arts')).toHaveLength(1)
    await planPlays(db, { now: RUN, origin: ORIGIN, actingUser: FOUNDER })
    expect(tables.outreach_touches.filter((t) => t.state !== 'void')).toHaveLength(2)
  })
})
