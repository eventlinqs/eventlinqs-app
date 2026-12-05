import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { approvedForms, LETTER_FIELDS, templateForFields, withoutField } from '@/lib/outreach/letter-fields'
import { renderTemplate } from '@/lib/outreach/rules'
import { standingApprovals, standingClear, type StandingApproval } from '@/lib/outreach/self-queue'

/*
 * ROW 90, EVERY FIELD A LETTER USES HAS ITS CLASS (Lawal, 5 December 2026, 23:55, through the PM's 00:00 of 6 December (1):
 * "an optional field missing changes the letter or its timing ... and never refuses it"; city named optional). The
 * standing letter acq_first goes to an organiser no road placed in a city WITHOUT the city's own words, and the standing
 * approval check accepts exactly that, whole, never half, never another change.
 */
const V2 = standingApprovals().find((a) => a.key === 'acq_first' && a.version === 2) as StandingApproval
const POLICY = V2.policy_version
const UNSUBSCRIBE = 'https://www.eventlinqs.com.au/unsubscribe/outreach?t=00000000-0000-4000-8000-000000000001'
const TEMPLATE = { channel: 'email' as const, purpose: 'cadence' as const, step: 1, subject: V2.subject, body: V2.body }
const NO_CITY = { organiser: 'Bayside Arts Collective', 'what they run, or events': 'events' }
const WITH_CITY = { ...NO_CITY, city: 'Geelong', 'city slug': 'geelong' }

describe('THE CLASS: every field an approved template names has its class', () => {
  it('each [field] of every standing template (a city inside a guide path is its slug) is essential or optional', () => {
    const fields = new Set<string>()
    for (const a of standingApprovals()) {
      for (const text of [a.subject ?? '', a.body ?? '']) {
        for (const m of text.matchAll(/\[([^\]\n]{1,40})\]/g)) {
          const start = m.index ?? 0
          const name = m[1].trim().toLowerCase()
          fields.add(text.slice(Math.max(0, start - 6), start) === '/city/' && name === 'city' ? 'city slug' : name)
        }
      }
    }
    expect(fields.size).toBeGreaterThanOrEqual(4)
    expect([...fields].filter((f) => !LETTER_FIELDS[f])).toEqual([])
  })
  it('the letter is never sent without its essentials: the organiser and the unsubscribe link are essential, the city optional', () => {
    expect(LETTER_FIELDS.organiser.class).toBe('essential')
    expect(LETTER_FIELDS['unsubscribe link'].class).toBe('essential')
    expect(LETTER_FIELDS.city.class).toBe('optional')
    expect(LETTER_FIELDS.city.without).toEqual(['/city/[city]', '[city] '])
  })
})

describe('acq_first v2 without a city', () => {
  it("is the approved text with exactly the city's words taken out", () => {
    expect(V2.body).toContain('our [city] events guide')
    expect(V2.body).toContain('eventlinqs.com.au/city/[city]')
    const body = withoutField(V2.body, 'city')
    expect(body).toContain('a great addition to our events guide.')
    expect(body).toContain('You can see the guide here: eventlinqs.com.au\n')
    expect(body).not.toMatch(/\[city\]/i)
    expect(body.replace('our events guide', 'our [city] events guide').replace('eventlinqs.com.au\n', 'eventlinqs.com.au/city/[city]\n')).toBe(V2.body)
  })
  it('renders for an organiser with no city, held for nothing, and the standing approval clears it, saying so', () => {
    const r = renderTemplate(TEMPLATE, NO_CITY, UNSUBSCRIBE)
    expect(r.heldBecause).toEqual([])
    expect(r.body).toContain('our events guide')
    expect(r.body).not.toContain('[city]')
    expect(r.body).not.toContain('/city/')
    const c = standingClear({ template: 'acq_first v2', subject: r.subject ?? '', body: r.body }, POLICY)
    expect(c).toEqual({ cleared: true, reason: expect.stringContaining('without its city') })
  })
  it('with a city it renders whole, and clears as the whole approved text', () => {
    const r = renderTemplate(TEMPLATE, WITH_CITY, UNSUBSCRIBE)
    expect(r.body).toContain('our Geelong events guide')
    expect(r.body).toContain('eventlinqs.com.au/city/geelong')
    const c = standingClear({ template: 'acq_first v2', subject: r.subject ?? '', body: r.body }, POLICY)
    expect(c.cleared).toBe(true)
    expect(c.reason).not.toContain('without')
  })
  it('never half: the city gone from one place and not the other, or any other sentence changed, is refused', () => {
    const whole = renderTemplate(TEMPLATE, WITH_CITY, UNSUBSCRIBE)
    const none = renderTemplate(TEMPLATE, NO_CITY, UNSUBSCRIBE)
    const halfSentence = whole.body.replace('our Geelong events guide', 'our events guide')
    const halfLink = whole.body.replace('eventlinqs.com.au/city/geelong', 'eventlinqs.com.au')
    const changed = none.body.replace('a great addition to our events guide', 'a great fit for our events guide')
    for (const body of [halfSentence, halfLink, changed]) {
      expect(standingClear({ template: 'acq_first v2', subject: whole.subject ?? '', body }, POLICY).cleared).toBe(false)
    }
  })
  it('a city with no slug read is not missing: the link stays unfilled and the letter is held (fail closed)', () => {
    const r = renderTemplate(TEMPLATE, { ...NO_CITY, city: 'Geelong' }, UNSUBSCRIBE)
    expect(r.body).toContain('eventlinqs.com.au/city/[city]')
    expect(r.heldBecause.length).toBeGreaterThan(0)
  })
})

describe('the forms of a template', () => {
  it('a template that names its city somewhere the city has no words for has no form without it', () => {
    expect(approvedForms('A night in [city]', 'our [city] events guide: eventlinqs.com.au/city/[city]').map((f) => f.without)).toEqual([null])
    expect(approvedForms('Listing for [organiser]', 'our [city] events guide: eventlinqs.com.au/city/[city]').map((f) => f.without)).toEqual([null, 'city'])
    expect(approvedForms('Listing for [organiser]', 'Hi [organiser] team').map((f) => f.without)).toEqual([null])
  })
  it('templateForFields takes out only a missing optional field, and never an essential one', () => {
    expect(templateForFields('our [city] events guide', { city: 'Geelong' })).toEqual({ text: 'our [city] events guide', without: [] })
    expect(templateForFields('our [city] events guide', { city: '  ' })).toEqual({ text: 'our events guide', without: ['city'] })
    expect(templateForFields('Hi [organiser] team', {})).toEqual({ text: 'Hi [organiser] team', without: [] })
  })
})

describe('the gateway holds the same words (gateway.py OPTIONAL_WITHOUT), where the gateway is on this machine', () => {
  it("names the city's words exactly as letter-fields.ts does", () => {
    const gateway = 'C:\\dev\\comms-gateway\\gateway.py'
    if (!existsSync(gateway)) return
    const text = readFileSync(gateway, 'utf8')
    expect(text).toContain("'city': ('/city/[city]', '[city] '),")
  })
})
