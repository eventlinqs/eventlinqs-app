import { describe, expect, it } from 'vitest'
import { approvalProblems, normaliseNonmaterial, readVoicePolicy, voiceContentHash, voiceProblems, type VoiceMessage } from '@/lib/outreach/voice-gate'

/*
 * NONMATERIAL CORRECTIONS ARE MADE, NEVER ASKED (Lawal, 12:21 of 30 November 2026, through the PM's 12:22: "I am
 * explicitly authorizing you to normalize standard signatures and correct harmless formatting inconsistencies
 * automatically in future approved communications ... This authorization does not extend to changing recipients,
 * substantive wording, financial commitments, legal terms, or other material elements."). The ATDW reply of 28 November
 * was refused for "Founder | EventLinqs": the signature check compared each line character for character. The gateway
 * (C:\dev\comms-gateway\gateway.py normalise_nonmaterial, tests 59 to 64) and this port are corrected together (law 4).
 */
const POLICY = readVoicePolicy()

const GORDON_SIGNATURE = '<p>Kind regards,<br />Lawal Adams<br />Founder | EventLinqs<br />Discover. Experience. Connect.<br />eventlinqs.com.au</p>'
const GORDON: VoiceMessage = {
  channel: 'email',
  category: 'reply',
  from: 'hello@eventlinqs.com',
  to: ['gordon.price@atdw.com.au'],
  subject: 'RE: Distributor enquiry: EventLinqs (Victorian events website)',
  greetingName: 'Gordon',
  threadRef: 'conv-atdw',
  body:
    '<p>Hi Gordon,</p><p>Thank you for taking the time to put together the event figures for Melbourne, Geelong, Ballarat and Bendigo.</p>' +
    "<p>If this is something ATDW would be open to exploring, I'd be happy to arrange a call at a convenient time.</p>" +
    GORDON_SIGNATURE,
}
const approvedAsWritten = { contentHash: voiceContentHash(GORDON), policyVersion: POLICY.version, byFounder: true }

describe('the standard signature is normalised, never asked about', () => {
  it('the Gordon signature line is put in its approved form, with one note', () => {
    const { msg, notes } = normaliseNonmaterial(GORDON, POLICY)
    expect(msg.body).toContain('Founder, EventLinqs')
    expect(msg.body).not.toContain('Founder | EventLinqs')
    expect(notes).toHaveLength(1)
    expect(notes[0]).toContain('Founder | EventLinqs')
    expect(voiceProblems(GORDON, POLICY)).toEqual([])
  })

  it('the approval of the words as written clears the corrected draft', () => {
    const corrected = { ...GORDON, body: GORDON.body.replace('Founder | EventLinqs', 'Founder, EventLinqs') }
    expect(approvalProblems(approvedAsWritten, corrected, POLICY)).toEqual([])
  })

  it('a different word in the signature is still refused', () => {
    for (const line of ['CEO', 'Founder | EventLinqs Pty Ltd', 'Co-founder, EventLinqs', 'Founder | Bookedproof']) {
      const r = voiceProblems({ ...GORDON, body: GORDON.body.replace('Founder | EventLinqs', line) }, POLICY)
      expect(r.some((x) => x.includes('signature')), line).toBe(true)
    }
  })

  it('a changed recipient or a changed sentence still blocks the approval', () => {
    expect(approvalProblems(approvedAsWritten, { ...GORDON, to: ['someone.else@atdw.com.au'] }, POLICY)).toContain('changed after approval: approve the new wording')
    expect(approvalProblems(approvedAsWritten, { ...GORDON, body: GORDON.body.replace('arrange a call', 'sign the Lite plan') }, POLICY)).toContain('changed after approval: approve the new wording')
  })

  it('nothing else is touched', () => {
    const plain = { ...GORDON, body: GORDON.body.replace('Founder | EventLinqs', 'Founder, EventLinqs').replace('arrange a call', 'arrange a call | soon') }
    const { msg, notes } = normaliseNonmaterial(plain, POLICY)
    expect(msg).toBe(plain)
    expect(notes).toEqual([])
  })
})
