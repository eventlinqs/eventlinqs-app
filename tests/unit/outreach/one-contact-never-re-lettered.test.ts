import { describe, expect, it } from 'vitest'
import { CONTACT_GAP_DAYS, CONTACT_GAP_DAYS_RAISED, contactDecision, type PolicyCandidate, type PolicyHistory } from '@/lib/outreach/contact-policy'

/*
 * A CONTACTED ORGANISER IS NEVER SENT A SECOND COLD LETTER (Lawal, 15:37 of 6 December 2026,
 * START-16OCT/FOUNDER-INTEGRATION-QUALIFICATION-6DEC-1537.md, item 5: "The 30-day interval is not automatic permission to
 * contact an organiser again. Preserve the established one-contact rule, suppression requirements and lawful
 * communication authority"; the PM's 15:38: "a contacted organiser is never sent a second cold letter; a reply, a
 * requested follow up or a new lawful basis the organiser gives is the only way on; suppression always wins").
 *
 * THE DEFECT, on the parent (src/lib/outreach/contact-policy.ts, contactDecision step 4): once the last unanswered
 * unsolicited letter was older than the gap, the step answered `return { state: 'allowed' }`, and one first letter per
 * organiser (src/lib/outreach/one-first-letter.ts) leaves the same address to the policy (`s.contactId !== c.contactId`).
 * Production, read at 16:44 on 6 December 2026 (C:\dev\EVIDENCE\EL-5DEC\acquisition\the-nine-read2-out.txt): 57
 * organisers were sent 58 unsolicited first letters from 18 to 28 November 2026, their 30-day gaps ending from 18 to
 * 28 December; only a play's own pool stood between them and a second cold letter, and a lifecycle play has none.
 */

const DAY = 86_400_000
/** 06:00 in Melbourne (UTC+11 in December) on the given day of December 2026. */
const sixAm = (day: number) => new Date(Date.UTC(2026, 11, day - 1, 19, 0, 0))

const history = (over: Partial<PolicyHistory> = {}): PolicyHistory => ({
  organiserId: 'o1',
  contacts: [
    { id: 'c1', address: 'info@hall.example', basis: 'conspicuous_publication' },
    { id: 'c2', address: 'events@hall.example', basis: 'conspicuous_publication' },
  ],
  touches: [],
  replies: [],
  suppressed: [],
  bounced: [],
  claimed: false,
  ...over,
})
const firstLetter = (over: Partial<PolicyCandidate> = {}): PolicyCandidate => ({ contactId: 'c1', purpose: 'cadence', step: 1, templateKey: 'acq_first', moment: 'draft', ...over })
const sentLetter = (sentAt: string, category = 'ACQ', contactId = 'c1') => ({ id: `t-${category}-${sentAt}`, contactId, purpose: 'cadence', step: 1, category, state: 'sent', sentAt, scheduledFor: sentAt })

// The first and the last of November's first letters as production holds them: 18 and 28 November 2026, 06:30 in Melbourne.
const NOVEMBER = ['2026-11-17T19:30:00Z', '2026-11-27T19:30:00Z']

describe('a contacted organiser is never sent a second cold letter', () => {
  it('on every morning from 18 to 28 December 2026, to the same address and to their other, at draft and at send, whatever first letter the engine would write', () => {
    for (const sentAt of NOVEMBER) {
      for (const category of ['ACQ', 'PERM']) {
        const h = history({ touches: [sentLetter(sentAt, category)] })
        for (let day = 18; day <= 28; day += 1) {
          for (const templateKey of ['acq_first', 'lifecycle_acq', 'lifecycle_perm']) {
            for (const contactId of ['c1', 'c2']) {
              for (const moment of ['draft', 'send'] as const) {
                const d = contactDecision(firstLetter({ templateKey, contactId, moment }), h, sixAm(day))
                expect(d, `${category} of ${sentAt}, ${day} December, ${templateKey} to ${contactId} at ${moment}`).toMatchObject({ state: 'held', rule: 'contacted', nextEligibleAt: null })
              }
            }
          }
        }
      }
    }
  })

  it('a year on, and whatever the gap in force, still held: the gap is a minimum and never permission', () => {
    const sentAt = NOVEMBER[0]
    const h = history({ touches: [sentLetter(sentAt)] })
    expect(contactDecision(firstLetter(), h, new Date(Date.parse(sentAt) + 365 * DAY))).toMatchObject({ state: 'held', rule: 'contacted', nextEligibleAt: null })
    for (const days of [CONTACT_GAP_DAYS + 1, CONTACT_GAP_DAYS_RAISED + 1]) {
      expect(contactDecision(firstLetter(), { ...h, gapDays: CONTACT_GAP_DAYS_RAISED }, new Date(Date.parse(sentAt) + days * DAY))).toMatchObject({ state: 'held', rule: 'contacted' })
    }
  })

  it('its reason names the first letter written to them, and no date to wait for', () => {
    const d = contactDecision(firstLetter(), history({ touches: [sentLetter(NOVEMBER[0], 'PERM', 'c2')] }), sixAm(19))
    expect(d.state === 'held' ? d.reason : '').toBe(
      'first written unsolicited on 18 Nov 2026 (PERM, to events@hall.example) and not answered: under the one contact rule an organiser already written to is never sent another unsolicited first letter, however long ago; only their reply, a follow up they ask for, or their own account or consent opens the way',
    )
  })
})

describe("the ways on are the organiser's own, and a stop wins over every one", () => {
  const h = (over: Partial<PolicyHistory> = {}) => history({ touches: [sentLetter(NOVEMBER[0])], ...over })
  const at = sixAm(19)

  it('they replied: no cold letter, and the answer to them, or the follow up they asked for, goes', () => {
    const replied = h({ replies: [{ contactId: 'c1', outcome: 'later', receivedAt: '2026-11-20T00:00:00Z' }] })
    expect(contactDecision(firstLetter(), replied, at)).toMatchObject({ state: 'held', rule: 'replied' })
    expect(contactDecision(firstLetter({ purpose: 'reply', step: null, templateKey: 'reply_not_now' }), replied, at)).toEqual({ state: 'allowed' })
    expect(contactDecision(firstLetter({ purpose: 'relationship', step: null, templateKey: 'anything_coming_up' }), replied, at)).toEqual({ state: 'allowed' })
  })

  it("an account of theirs, or a contact's own consent: their own flow, never a cold one; the partner's message goes", () => {
    expect(contactDecision(firstLetter(), h({ claimed: true }), at)).toMatchObject({ state: 'held', rule: 'own flow' })
    const partner = h({ contacts: [{ id: 'c1', address: 'info@hall.example', basis: 'conspicuous_publication' }, { id: 'c2', address: 'events@hall.example', basis: 'express_consent' }] })
    expect(contactDecision(firstLetter(), partner, at)).toMatchObject({ state: 'held', rule: 'own flow' })
    expect(contactDecision(firstLetter({ contactId: 'c2', purpose: 'relationship', step: null, templateKey: 'anything_coming_up' }), partner, at)).toEqual({ state: 'allowed' })
  })

  it('a stop wins over each: a reply, an account, a consent and the suppression list', () => {
    const stop = { contactId: 'c1', outcome: 'stop', receivedAt: '2026-11-21T00:00:00Z' }
    expect(contactDecision(firstLetter(), h({ replies: [stop] }), at)).toMatchObject({ state: 'held', rule: 'opted out', nextEligibleAt: null })
    expect(contactDecision(firstLetter({ purpose: 'relationship', step: null, templateKey: 'anything_coming_up' }), h({ replies: [stop], claimed: true }), at)).toMatchObject({ state: 'held', rule: 'opted out' })
    const suppressed = h({ suppressed: [{ address: 'events@hall.example', at: '2026-11-22T00:00:00Z' }], contacts: [{ id: 'c1', address: 'info@hall.example', basis: 'conspicuous_publication' }, { id: 'c2', address: 'events@hall.example', basis: 'express_consent' }] })
    expect(contactDecision(firstLetter({ contactId: 'c2', purpose: 'relationship', step: null, templateKey: 'anything_coming_up' }), suppressed, at)).toMatchObject({ state: 'held', rule: 'suppressed' })
  })
})

describe('the open way is unchanged: new organisers, and a sequence of its own', () => {
  it('an organiser never written to may be sent its first letter: the continuous discovery of new organisers goes on', () => {
    expect(contactDecision(firstLetter(), history(), sixAm(19))).toEqual({ state: 'allowed' })
  })

  it("our answer to them, or a partner's message, is not a cold letter and never closes the way", () => {
    const warm = history({ touches: [{ ...sentLetter(NOVEMBER[0]), purpose: 'reply', step: null }, { ...sentLetter(NOVEMBER[1]), purpose: 'relationship', step: null }] })
    expect(contactDecision(firstLetter(), warm, sixAm(19))).toEqual({ state: 'allowed' })
  })

  it("a sequence's own scheduled follow up is not a first letter and is judged as before", () => {
    expect(contactDecision(firstLetter({ step: 2, templateKey: 'segment_a_day4' }), history({ touches: [sentLetter(NOVEMBER[0])] }), sixAm(19))).toEqual({ state: 'allowed' })
  })
})
