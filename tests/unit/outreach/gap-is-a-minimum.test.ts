import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CONTACT_GAP_DAYS, CONTACT_GAP_DAYS_RAISED, contactDecision, type PolicyCandidate, type PolicyHistory } from '@/lib/outreach/contact-policy'
import { firstLetterBlocked } from '@/lib/outreach/one-first-letter'

/*
 * THE GAP IS A MINIMUM, NEVER AN AUTHORISATION (Lawal's 23:55 of 5 December 2026, through the PM's 00:00 of 6 December,
 * item 2; the ruling and both its sources are quoted in src/lib/outreach/contact-policy.ts beside CONTACT_GAP_SOURCE).
 * Both ways: inside the gap a second unsolicited first letter of any purpose, to any of the organiser's addresses, is held
 * (the minimum); after it, the frequency hold alone lifted and every other refusal still stood, however many days had
 * passed (never an authorisation). Since Lawal's 15:37 of 6 December 2026 ("The 30-day interval is not automatic permission to contact an organiser again") nothing lifts for a first letter: an organiser already written to is held by the one
 * contact rule, never by waiting (one-contact-never-re-lettered.test.ts).
 */

const NOW = new Date('2026-12-07T19:00:00Z') // Tuesday 8 December 2026, 06:00 in Melbourne
const DAY = 86_400_000
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString()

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
// The candidate: an unsolicited first letter of another purpose (the general acquisition letter) to info@.
const acq = (over: Partial<PolicyCandidate> = {}): PolicyCandidate => ({ contactId: 'c1', purpose: 'cadence', step: 1, templateKey: 'acq_general_first', moment: 'draft', ...over })
// The earlier unsolicited letter: a permission request to events@, never answered.
const perm = (sentAt: string) => ({ id: `perm-${sentAt}`, contactId: 'c2', purpose: 'cadence', step: 1, category: 'PERM', state: 'sent', sentAt, scheduledFor: sentAt })

describe('the gap is a minimum: a second unsolicited first letter is held inside it, and after it', () => {
  it('any purpose, any of their addresses, at draft and again at send, inside the gap and after it', () => {
    for (const days of [CONTACT_GAP_DAYS - 0.01, CONTACT_GAP_DAYS + 0.01]) {
      const h = history({ touches: [perm(ago(days))] })
      expect(contactDecision(acq(), h, NOW)).toMatchObject({ state: 'held', rule: 'contacted', nextEligibleAt: null })
      expect(contactDecision(acq({ moment: 'send' }), h, NOW)).toMatchObject({ state: 'held', rule: 'contacted', nextEligibleAt: null })
      // The same address, the same purpose as the first: still one letter.
      expect(contactDecision(acq({ contactId: 'c2' }), h, NOW)).toMatchObject({ state: 'held', rule: 'contacted' })
    }
  })

  it('the gap in force, 30 or 45, changes nothing for a first letter: day 31 and day 46 are held alike', () => {
    for (const days of [31, CONTACT_GAP_DAYS_RAISED + 1]) {
      const h = history({ touches: [perm(ago(days))], gapDays: CONTACT_GAP_DAYS_RAISED })
      expect(contactDecision(acq(), h, NOW)).toMatchObject({ state: 'held', rule: 'contacted', nextEligibleAt: null })
    }
  })

  // SUPERSEDED: the 23 November order's "after the gap allowed" answered allowed here until Lawal's 15:37 of 6 December
  // 2026: "The 30-day interval is not automatic permission to contact an organiser again".
  it('after the gap nothing lifts: thirty days passing is never permission (Lawal, 15:37 of 6 December 2026)', () => {
    expect(contactDecision(acq(), history({ touches: [perm(ago(CONTACT_GAP_DAYS + 0.01))] }), NOW)).toMatchObject({ state: 'held', rule: 'contacted', nextEligibleAt: null })
    // An organiser never written to is the open way: the discovery of new organisers goes on.
    expect(contactDecision(acq(), history(), NOW)).toEqual({ state: 'allowed' })
  })
})

describe('the gap is never an authorisation: after it every other refusal stands, however long ago the last letter went', () => {
  for (const days of [CONTACT_GAP_DAYS + 5, 400]) {
    const last = [perm(ago(days))]
    it(`${days} days after the last unanswered letter: a stop, an opt out, a bounce, a reply and an own flow each still hold`, () => {
      expect(contactDecision(acq(), history({ touches: last, suppressed: [{ address: 'events@hall.example', at: ago(days - 1) }] }), NOW)).toMatchObject({ state: 'held', rule: 'suppressed', nextEligibleAt: null })
      expect(contactDecision(acq(), history({ touches: last, replies: [{ contactId: 'c2', outcome: 'stop', receivedAt: ago(days - 1) }] }), NOW)).toMatchObject({ state: 'held', rule: 'opted out', nextEligibleAt: null })
      expect(contactDecision(acq(), history({ touches: last, bounced: [{ contactId: 'c1', at: ago(days - 1) }] }), NOW)).toMatchObject({ state: 'held', rule: 'bounced', nextEligibleAt: null })
      expect(contactDecision(acq(), history({ touches: last, replies: [{ contactId: 'c2', outcome: 'not_now', receivedAt: ago(days - 1) }] }), NOW)).toMatchObject({ state: 'held', rule: 'replied', nextEligibleAt: null })
      expect(contactDecision(acq(), history({ touches: last, claimed: true }), NOW)).toMatchObject({ state: 'held', rule: 'own flow' })
      const partner = history({ touches: last, contacts: [{ id: 'c1', address: 'info@hall.example', basis: 'express_consent' }, { id: 'c2', address: 'events@hall.example', basis: 'conspicuous_publication' }] })
      expect(contactDecision(acq(), partner, NOW)).toMatchObject({ state: 'held', rule: 'own flow' })
    })

    it(`${days} days after: one first letter per organiser still refuses a first letter to another of its addresses, and to an organiser who replied`, () => {
      const candidate = { contactId: 'c1', organiserId: 'o1', address: 'info@hall.example' }
      const sent = [{ contactId: 'c2', organiserId: 'o1', address: 'events@hall.example', sentAt: ago(days) }]
      expect(firstLetterBlocked({ candidate, sent, replies: [] })).toMatch(/^already written at events@hall\.example/)
      // The same organisation by its domain, recorded under another organiser row.
      expect(firstLetterBlocked({ candidate, sent: [{ ...sent[0], organiserId: 'o9' }], replies: [] })).toMatch(/one first letter per organiser/)
      const replies = [{ contactId: 'c2', organiserId: 'o1', address: 'events@hall.example', receivedAt: ago(days) }]
      expect(firstLetterBlocked({ candidate, sent: [], replies })).toMatch(/^they have replied/)
    })
  }

  it("a first letter's hold names no moment to wait for; a stop that comes meanwhile holds by its own rule, first", () => {
    const sentAt = ago(10)
    const held = contactDecision(acq(), history({ touches: [perm(sentAt)] }), NOW)
    expect(held).toMatchObject({ state: 'held', rule: 'contacted', nextEligibleAt: null })
    const later = new Date(Date.parse(sentAt) + CONTACT_GAP_DAYS * DAY)
    const meanwhile = history({ touches: [perm(sentAt)], replies: [{ contactId: 'c2', outcome: 'stop', receivedAt: ago(5) }] })
    expect(contactDecision(acq({ moment: 'send' }), meanwhile, later)).toMatchObject({ state: 'held', rule: 'opted out' })
  })

  it('no workflow sends on nextEligibleAt: each one that reads a policy hold records it, and the sender voids the letter it holds', () => {
    // Every reader of the drafter's hold records it as held or skipped and drafts nothing; the sender voids at send.
    for (const f of ['follow-ups.ts', 'lifecycle-follow-up.ts', 'lifecycle-play.ts', 'planner.ts', 'replies.ts']) {
      const src = readFileSync(`src/lib/outreach/${f}`, 'utf8')
      expect(src, f).toContain("'held by policy'")
      expect(src, f).not.toMatch(/nextEligibleAt/)
    }
    const sender = readFileSync('src/lib/outreach/sender.ts', 'utf8')
    const uses = sender.split('\n').filter((l) => l.includes('nextEligibleAt'))
    expect(uses.length).toBeGreaterThan(0)
    for (const l of uses) expect(l).toMatch(/policyHeld|nextEligibleAt: string \| null/)
    expect(sender).toMatch(/if \(policy\.state === 'held'\) \{\s*const why = decisionWords\(policy\)[^\n]*\n\s*await db\.from\('outreach_touches'\)\.update\(\{ state: 'void'/)
  })

  it('the ruling is written into the policy itself, with both sources quoted', () => {
    const src = readFileSync('src/lib/outreach/contact-policy.ts', 'utf8')
    expect(src).toContain('THE GAP IS A MINIMUM, NEVER AN AUTHORISATION')
    expect(src).toContain('different message types must not become a loophole for repeatedly')
    expect(src).toContain('"Preserve the existing one-contact rule, suppression controls,')
    expect(src).toMatch(/"A published email address\s+\*\s+alone must not be treated as sufficient authority for commercial outreach\."/)
  })
})
