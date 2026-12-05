import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { allWell, areaOfPlay, BUSINESS_AREAS, dollars, medianDays, morningRows, queueEmptyWhileEligible, rampWords, standingPlayWords, type MorningFacts } from '@/lib/admin/morning-report-math'
import { readActivation, readRampsAtStart, windowsAt } from '@/lib/admin/morning-report'
import { businessAreasSection, ENGINE_PAGE, renderStateReport } from '../../../scripts/lib/state-report.mjs'

/*
 * THE 08:00 REPORT'S SEVEN PARTS (car D, part 2; the operating model, section 10; law 25, Lawal's 11:31 of 18 November
 * 2026). The rows, their order and their words are held here; every figure is production's, read that morning.
 */
const QUIET: MorningFacts = {
  marketing: { firstLettersSent: 0, positiveReplies: 0, readyToday: 0 },
  permissions: { requestsSent: 0, photosReceived: 0, photosApproved: 0, requestsDueToday: 0 },
  social: { published: [], scheduledToday: 0, held: 0 },
  listings: { published: 0, ended: 0, onToday: 0 },
  relationships: { repliesReceived: 0, waitingForLawal: 0 },
  ticketing: { ordersConfirmed: 0, feeRevenueCents: 0, activations: 0 },
  system: { failures: [], unreadable: [] },
}
/** The morning of 19 November 2026, as production read it at 10:57 (q-report-shapes.sql). */
const NINETEENTH: MorningFacts = {
  marketing: { firstLettersSent: 17, positiveReplies: 0, readyToday: 0 },
  permissions: { requestsSent: 15, photosReceived: 3, photosApproved: 3, requestsDueToday: 0 },
  social: { published: [{ platform: 'instagram', ref: 'x' }, { platform: 'facebook', ref: 'y' }, { platform: 'facebook', ref: 'z' }], scheduledToday: 1, held: 8 },
  listings: { published: 40, ended: 12, onToday: 61 },
  relationships: { repliesReceived: 1, waitingForLawal: 1 },
  ticketing: { ordersConfirmed: 0, feeRevenueCents: 0, activations: 0 },
  system: { failures: [{ title: 'Social publishing', recovered: true }], unreadable: [] },
}

describe('the seven parts', () => {
  it("are law 25's business names, in law 25's order, one row each", () => {
    expect(morningRows(NINETEENTH).map((r) => r.area)).toEqual([...BUSINESS_AREAS])
    expect(BUSINESS_AREAS).toEqual(['Organiser Marketing', 'Event Photo Permissions', 'Social Media Marketing', 'Event Listings', 'Organiser Relationships', 'Ticketing & Revenue', 'System Operations'])
  })
  it('carry no code name, no dash, no "(s)", and every count agrees with its noun', () => {
    const words = morningRows(NINETEENTH).flatMap((r) => [r.yesterday, r.today]).join('\n')
    expect(words).not.toMatch(/\b(ACQ|PERM|SOC|LIST|RET|TKT|SYS)\b/)
    expect(words).not.toMatch(/[–—]| - |\(s\)/)
    expect(words).toContain('1 reply from organisers.')
    expect(words).toContain('3 posts published (2 on Facebook, 1 on Instagram).')
    expect(words).toContain('1 post scheduled. 8 posts held back with their reasons.')
    expect(words).toContain('1 reply waiting for you.')
    expect(words).toContain('Failed and recovered by itself: Social publishing.')
  })
  it('a quiet day says so in words, and asks nothing', () => {
    const rows = morningRows(QUIET)
    expect(rows.find((r) => r.area === 'Social Media Marketing')).toMatchObject({ yesterday: 'No posts published.', today: 'No posts scheduled.' })
    expect(rows.find((r) => r.area === 'System Operations')).toMatchObject({ yesterday: 'No failures.', today: 'Nothing needs you.' })
    expect(allWell(QUIET)).toBe(true)
  })
  it('DRILL: an area whose read failed is "not known", never a calm zero, and the morning is not all well', () => {
    const rows = morningRows({ ...QUIET, ticketing: null })
    expect(rows.find((r) => r.area === 'Ticketing & Revenue')?.yesterday).toBe('Not known: its records could not be read this morning.')
    expect(allWell({ ...QUIET, ticketing: null })).toBe(false)
  })
  it('a reply waiting for Lawal, or a failure not recovered, is never all well', () => {
    expect(allWell({ ...QUIET, relationships: { repliesReceived: 1, waitingForLawal: 1 } })).toBe(false)
    expect(allWell({ ...QUIET, system: { failures: [{ title: 'The outreach run', recovered: false }], unreadable: [] } })).toBe(false)
    expect(morningRows({ ...QUIET, system: { failures: [{ title: 'The outreach run', recovered: false }], unreadable: [] } }).at(-1)?.today).toBe('1 automation to look at; the engine page names each one.')
  })
  it("revenue is EventLinqs' own fee, in dollars, never the gross", () => {
    expect(dollars(0)).toBe('$0')
    expect(dollars(1250)).toBe('$12.50')
    const words = morningRows({ ...QUIET, ticketing: { ordersConfirmed: 2, feeRevenueCents: 1250, activations: 1 } }).find((r) => r.area === 'Ticketing & Revenue')?.yesterday
    expect(words).toBe('2 orders on EventLinqs ticketing; $12.50 in EventLinqs fees; 1 organiser sold a first ticket.')
  })
  it("a letter's area comes from its play, as production names them; anything else is counted nowhere", () => {
    expect(areaOfPlay('ACQ-FIRST: the 17 organisers of 18 November')).toBe('Organiser Marketing')
    expect(areaOfPlay('Segment A: the 14 permission letters of 18 November')).toBe('Event Photo Permissions')
    expect(areaOfPlay('A test play')).toBeNull()
  })
})

describe("Melbourne's own days", () => {
  it('yesterday and today begin at Melbourne midnight, in daylight time', () => {
    const w = windowsAt(new Date('2026-11-18T21:00:00Z')) // 08:00 on 19 November in Melbourne
    expect(w.yesterday).toEqual({ from: '2026-11-17T13:00:00.000Z', to: '2026-11-18T13:00:00.000Z' })
    expect(w.today).toEqual({ from: '2026-11-18T13:00:00.000Z', to: '2026-11-19T13:00:00.000Z' })
  })
  it('the day daylight saving begins is 23 hours long', () => {
    const w = windowsAt(new Date('2026-10-04T21:00:00Z')) // 08:00 on 5 October, the day after the change
    expect(Date.parse(w.yesterday.to) - Date.parse(w.yesterday.from)).toBe(23 * 3_600_000)
  })
})

describe('the daily email', () => {
  it('draws the seven parts first, with the engine page, and nothing on a run that did not ask for them', () => {
    const areas = { rows: morningRows(NINETEENTH), allWell: false, unreadable: [], engine: '/admin/engine' }
    const drawn = businessAreasSection(areas)
    expect(drawn).not.toBeNull()
    const section = drawn!
    expect(section.title).toBe('Your business, yesterday and today')
    expect(section.lines[0]).toBe('Organiser Marketing. Yesterday: 17 first letters sent to organisers; 0 positive replies. Today: No first letters queued, 10 short of ten; the pool could not be read; discovery goes on.')
    expect(section.lines.at(-1)).toBe(`Every automation, run by run: ${ENGINE_PAGE}`)
    expect(businessAreasSection(null)).toBeNull()
    expect(businessAreasSection({ error: 'the platform was not reached' })?.lines).toEqual(['Not known: the platform was not reached.'])
    const rendered = renderStateReport({ generatedAt: '2026-11-18T21:00:00Z', business: { areas }, main: { conclusion: 'success', shortSha: 'd570e3cb' } })
    const titles = rendered.sections.map((s: { title: string }) => s.title)
    expect(titles.indexOf('Your business, yesterday and today')).toBeLessThan(titles.indexOf('Main'))
  })
  it('a quiet morning says it once, plainly', () => {
    const section = businessAreasSection({ rows: morningRows(QUIET), allWell: true, unreadable: [], engine: '/admin/engine' })
    expect(section?.lines[0]).toBe('Everything ran, and nothing needs you.')
  })
  it('the morning run asks for them and the hourly stall check never does; the platform reads them only when asked', () => {
    const ops = readFileSync(join(process.cwd(), 'scripts/ops/state-report.mjs'), 'utf8')
    expect(ops).toContain("morning ? 'business=1' : null")
    expect(ops).toContain('morning: !args.stall,')
    const route = readFileSync(join(process.cwd(), 'src/app/api/ops/state/route.ts'), 'utf8')
    expect(route).toContain("request.nextUrl.searchParams.get('business') === '1'")
    const wf = readFileSync(join(process.cwd(), '.github/workflows/state-report.yml'), 'utf8')
    expect(wf).toContain("- cron: '50 20 * * *'")
    expect(wf).toContain("github.event.schedule == '50 20 * * *'")
  })
})

// A6, THE MEASURE (the organiser acquisition order of 5 December 2026, on Lawal's 17:59 of that day): the Organiser
// Marketing row leads with activated organisers (the CRM's active or recurring: their own event published, claimed or
// approved), then the days from first letter, the letters, the replies, and what came back against us. Organisers, never
// events. A failed read says so, never a calm zero.
describe('A6: activated organisers lead the Organiser Marketing row', () => {
  const ACT = { activeNow: 3, activatedYesterday: 1, medianDaysFromFirstLetter: 6, repliesReceived: 4, unsubscribes: 1, hardBounces: 0, softBounces: 2, complaints: 0 }
  const row = (activation: unknown) => morningRows({ ...QUIET, marketing: { firstLettersSent: 20, positiveReplies: 2, readyToday: 20, activation } as never }).find((r) => r.area === 'Organiser Marketing')

  it('leads with the organisers activated, then the letters, the replies, unsubscribes, bounces and complaints', () => {
    expect(row(ACT)?.yesterday).toBe(
      '3 organisers activated (their own event published, claimed or approved), 1 of them yesterday, 6 days from first letter at the median. 20 first letters sent to organisers; 4 replies, 2 positive replies; 1 unsubscribe, 0 hard bounces, 2 soft bounces, 0 complaints.',
    )
  })
  it('no first letter behind yesterday\'s activations: no pace is claimed', () => {
    expect(row({ ...ACT, medianDaysFromFirstLetter: null })?.yesterday).toContain('1 of them yesterday. 20 first letters')
  })
  it('a failed read says it is not known, never a zero', () => {
    expect(row(null)?.yesterday).toBe('Activated organisers not known: their records could not be read. 20 first letters sent to organisers; 2 positive replies.')
  })
  it('the median is a day that happened: the lower middle of an even count', () => {
    expect(medianDays([])).toBeNull()
    expect(medianDays([9])).toBe(9)
    expect(medianDays([12, 2, 5])).toBe(5)
    expect(medianDays([1, 8, 3, 20])).toBe(3)
  })
})

describe('A6: readActivation reads organisers, never events', () => {
  type Q = { table: string; filters: [string, unknown][] }
  const fake = () => {
    const asked: Q[] = []
    const answer = (q: Q) => {
      const has = (k: string, v?: unknown) => q.filters.some(([fk, fv]) => fk === k && (v === undefined || JSON.stringify(fv) === JSON.stringify(v)))
      // A paged read (src/lib/supabase/read-every-row.ts) reads until a page comes back empty: every page after the first is.
      const from = q.filters.find(([k]) => k === 'range')?.[1]
      if (typeof from === 'number' && from > 0) return { data: [], error: null }
      // The one rule's reads (src/lib/growth/platform-organiser.ts): the listings organisation's organiser and a test one.
      if (q.table === 'organisations') return { data: [{ id: 'org-listings' }], error: null }
      if (q.table === 'organisers' && has('in:organisation_id')) return { data: [{ id: 'o-platform' }], error: null }
      if (q.table === 'organisers' && has('eq:is_test', true)) return { data: [{ id: 'o-test' }], error: null }
      if (q.table === 'organisers') return { data: [{ id: 'o1' }, { id: 'o2' }, { id: 'o-platform' }, { id: 'o-test' }], error: null }
      if (q.table === 'organiser_acquisition_transitions')
        return {
          data: [
            // Never an activated organiser: the platform's own listings organisation, and a test organiser.
            { organiser_id: 'o-platform', from_state: 'verified', at: '2026-12-04T02:00:00Z' },
            { organiser_id: 'o-test', from_state: 'verified', at: '2026-12-04T02:30:00Z' },
            { organiser_id: 'o1', from_state: 'verified', at: '2026-12-04T03:00:00Z' },
            { organiser_id: 'o1', from_state: 'active', at: '2026-12-04T05:00:00Z' },
            { organiser_id: 'o2', from_state: 'active', at: '2026-12-04T04:00:00Z' },
          ],
          error: null,
        }
      if (q.table === 'organiser_contacts') return { data: has('eq:organiser_id', 'o1') ? [{ id: 'c1' }] : [], error: null }
      if (q.table === 'outreach_touches') return { data: [{ sent_at: '2026-11-28T01:00:00Z' }], error: null }
      if (q.table === 'outreach_delivery_events') return { count: has('eq:kind', 'complaint') ? 0 : has('eq:kind', 'bounce_soft') ? 3 : 1, error: null, data: null }
      return { count: 5, error: null, data: null }
    }
    const from = (table: string) => {
      const q: Q = { table, filters: [] }
      asked.push(q)
      const b: Record<string, unknown> = {}
      for (const m of ['select', 'order', 'limit']) b[m] = () => b
      b.range = (f: number) => (q.filters.push(['range', f]), b)
      for (const m of ['eq', 'in', 'gte', 'lt']) b[m] = (k: string, v: unknown) => (q.filters.push([`${m}:${k}`, v]), b)
      b.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(answer(q)).then(ok, no)
      return b
    }
    return { db: { from } as never, asked }
  }
  it('counts active or recurring organisers; an organiser that was already active is not activated again; the platform and test organisers never count', async () => {
    const { db, asked } = fake()
    const got = await readActivation(db, { yesterday: { from: '2026-12-03T13:00:00Z', to: '2026-12-04T13:00:00Z' } })
    expect(got).toEqual({ activeNow: 2, activatedYesterday: 1, medianDaysFromFirstLetter: 6, repliesReceived: 5, unsubscribes: 5, hardBounces: 1, softBounces: 3, complaints: 0 })
    expect(asked.some((q) => q.table === 'organisers' && q.filters.some(([k, v]) => k === 'in:acquisition_state' && JSON.stringify(v) === '["active","recurring"]'))).toBe(true)
    expect(asked.some((q) => q.table === 'events')).toBe(false)
  })
})

// A5'S REVERSAL CONDITION (the organiser acquisition order of 5 December 2026): two sending days in a row over the bounce
// or complaint line return a play's ramp to its start, and the 08:00 report raises it to Lawal by the play's name.
describe('A5: a ramp back at its start is raised in the 08:00 report', () => {
  const today = (rampsAtStart: unknown) => morningRows({ ...QUIET, marketing: { firstLettersSent: 0, positiveReplies: 0, readyToday: 0, businessDay: true, rampsAtStart } as never }).find((r) => r.area === 'Organiser Marketing')?.today ?? ''

  it('names the play, its cap and how many days in a row it was over', () => {
    expect(rampWords([{ play: 'ACQ-FIRST: found events', overInARow: 2, capToday: 20 }])).toBe(
      ' The sending ramp of ACQ-FIRST: found events is back at 20 a day: 2 sending days in a row over the bounce or complaint line.',
    )
    expect(today([{ play: 'ACQ-FIRST: found events', overInARow: 3, capToday: 20 }])).toContain('is back at 20 a day: 3 sending days in a row')
  })
  it('says nothing when no ramp is back at its start, and says so when the ramps could not be read', () => {
    expect(rampWords([])).toBe('')
    expect(rampWords(undefined)).toBe('')
    expect(rampWords(null)).toBe(' The sending ramps could not be read.')
  })
  it('a ramp back at its start, or ramps not read, is never all well', () => {
    const well = (rampsAtStart: unknown) => allWell({ ...QUIET, marketing: { ...QUIET.marketing!, rampsAtStart } as never })
    expect(well([])).toBe(true)
    expect(well([{ play: 'x', overInARow: 2, capToday: 20 }])).toBe(false)
    expect(well(null)).toBe(false)
  })

  it('reads every approved play\'s ramp and keeps those two or more days over', async () => {
    const asked: unknown[] = []
    const ramps: Record<string, { cap_today: number; over_in_a_row: number }> = { p1: { cap_today: 60, over_in_a_row: 0 }, p2: { cap_today: 20, over_in_a_row: 2 }, p3: { cap_today: 40, over_in_a_row: 1 } }
    const b: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'order']) b[m] = (...a: unknown[]) => (asked.push([m, ...a]), b)
    b.limit = async () => ({ data: [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }, { id: 'p3', name: 'Three' }], error: null })
    const db = { from: () => b, rpc: async (_: string, args: { p_play: string }) => ({ data: [ramps[args.p_play]], error: null }) } as never
    expect(await readRampsAtStart(db)).toEqual([{ play: 'Two', overInARow: 2, capToday: 20 }])
    expect(asked).toContainEqual(['eq', 'state', 'approved'])
  })
  it('a ramp that cannot be read throws, so the row says so', async () => {
    const b: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'order']) b[m] = () => b
    b.limit = async () => ({ data: [{ id: 'p1', name: 'One' }], error: null })
    const db = { from: () => b, rpc: async () => ({ data: null, error: { message: 'function public.outreach_play_ramp(uuid) does not exist' } }) } as never
    await expect(readRampsAtStart(db)).rejects.toThrow('the ramp of One: function public.outreach_play_ramp(uuid) does not exist')
  })
})

// LESSONS ROW 87 (Lawal's 19:35 of 5 December 2026, condition 7): an empty queue while eligible organisers wait is a fault
// the 08:00 report names and never calls all well; the standing acquisition play's stop is said every morning.
describe('row 87: an empty queue while eligible organisers wait is a fault, never a quiet day', () => {
  const m = (over: Record<string, unknown>) => ({ ...QUIET, marketing: { firstLettersSent: 0, positiveReplies: 0, readyToday: 0, businessDay: true, ...over } as never })
  const today = (f: MorningFacts) => morningRows(f).find((r) => r.area === 'Organiser Marketing')?.today ?? ''

  it('a business day, nothing going, 16 eligible organisers in the pool: named a fault, and not all well', () => {
    const f = m({ poolToday: 16, goingToday: 0 })
    expect(queueEmptyWhileEligible(f)).toBe(16)
    expect(today(f)).toContain('A fault, not a quiet day: the queue is empty while 16 eligible organisers wait.')
    expect(allWell(f)).toBe(false)
  })
  it('letters that already left this morning are not an empty queue; nor is a weekend, nor an empty pool', () => {
    expect(queueEmptyWhileEligible(m({ poolToday: 16, goingToday: 12, readyToday: 0 }))).toBe(0)
    expect(queueEmptyWhileEligible(m({ poolToday: 16, goingToday: 0, businessDay: false }))).toBe(0)
    expect(queueEmptyWhileEligible(m({ poolToday: 0, goingToday: 0 }))).toBe(0)
    expect(allWell(m({ poolToday: 0, goingToday: 0 }))).toBe(true)
  })
  it("the standing play's state: nothing while it runs; stopped with its reason, never made, or not made with why", () => {
    expect(standingPlayWords({ state: 'running', playId: 'p' })).toBe('')
    expect(standingPlayWords({ state: 'stopped', playId: 'p', how: 'ended', reason: 'Lawal closed it' })).toBe(
      ' The standing acquisition play is ended (Lawal closed it): no first letters draft until a new standing yes.',
    )
    expect(standingPlayWords(null)).toBe(' The standing acquisition play has not been made yet: no first letters draft.')
    expect(standingPlayWords({ state: 'not made', why: 'no founder account' })).toBe(' The standing acquisition play is not made: no founder account.')
    expect(allWell(m({ standing: { state: 'stopped', playId: 'p', how: 'paused', reason: 'x' } }))).toBe(false)
    expect(allWell(m({ standing: { state: 'running', playId: 'p' } }))).toBe(true)
  })
})
