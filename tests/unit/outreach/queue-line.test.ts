import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { queueLine, refusalWords, SKIP, type PlayReport } from '@/lib/outreach/planner'

/*
 * M1 (the PM's 12:18 of 27 November 2026: "The general play queued 0 at 05:45, and its run line gives no reason why").
 * Red on main, where a contact outside the play's cities, of an organisation already taken, or past the day's cap was
 * passed over with no word: every contact of a play's pool not queued is said with its reason, and the queue run's own
 * row reads "X lawful in pool, Y queued, Z skipped, by reason".
 */
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
const report = (over: Partial<PlayReport>): PlayReport => ({ playId: 'p1', name: 'General first letter', cap: 10, usedToday: 0, queued: 0, held: [], refused: [], ...over })

describe('the queue line', () => {
  it('reads the pool, the queued, the held and the skipped by reason, the most common first', () => {
    const r = report({
      pool: 6,
      queued: 1,
      notDrafted: [
        { contactId: 'a', why: SKIP.noCity },
        { contactId: 'b', why: SKIP.noCity },
        { contactId: 'c', why: `${SKIP.otherCity} (warrnambool)` },
        { contactId: 'd', why: `${SKIP.otherCity} (bendigo)` },
        { contactId: 'e', why: `${SKIP.otherCity} (horsham)` },
      ],
    })
    expect(queueLine([r])).toBe(
      "General first letter: 6 lawful in pool, 1 queued, 0 held, 5 skipped (3 outside the play's cities, 2 no city found), 0 refused",
    )
  })
  it('leaves out a play with no pool, and says a pool with nothing skipped plainly', () => {
    expect(queueLine([report({}), report({ name: 'Law 49 photo', pool: 2, queued: 2 })])).toBe('Law 49 photo: 2 lawful in pool, 2 queued, 0 held, 0 skipped, 0 refused')
  })
})

/*
 * ROW 165 (lessons register; Lawal's 12:26 of 6 December 2026, item 5: "An empty sending queue is not evidence of correct
 * operation unless all eligible opportunities have been accounted for"). At 01:30 UTC that day the standing play's line
 * read "13 lawful in pool, 0 queued, 9 held, 3 skipped": the thirteenth contact was refused by the database, and its
 * reason went only to the function log, which nothing keeps. The pins above were rewritten for the refused count.
 */
describe('the queue line accounts for every contact of the pool', () => {
  const thirteen = report({
    name: 'ACQ-FIRST: standing acquisition',
    pool: 13,
    queued: 0,
    held: Array.from({ length: 9 }, (_, i) => ({ contactId: `h${i}`, why: ['its page no longer publishes the address'] })),
    notDrafted: [
      { contactId: 's1', why: SKIP.organisationTaken },
      { contactId: 's2', why: SKIP.organisationTaken },
      { contactId: 's3', why: SKIP.noCity },
    ],
    refused: [{ contactId: 'f5e8e548', why: 'refused: this organiser is already being contacted through info@seanchai.example.' }],
  })

  it('names each refused with its reason, as it names the skipped, and keeps no address', () => {
    const line = queueLine([thirteen])
    expect(line).toBe(
      'ACQ-FIRST: standing acquisition: 13 lawful in pool, 0 queued, 9 held, 3 skipped (2 its organisation has its letter this run, 1 no city found), 1 refused (1 refused: this organiser is already being contacted through an address)',
    )
    expect(line).not.toMatch(/@/)
  })

  it('its four counts add up to the pool, read from the line itself', () => {
    const line = queueLine([thirteen])
    const n = (word: string) => Number((line.match(new RegExp(`(\\d+) ${word}`)) ?? [])[1])
    expect(n('queued') + n('held') + n('skipped') + n('refused')).toBe(n('lawful in pool'))
    expect(line).not.toMatch(/NOT ACCOUNTED FOR/)
  })

  it('a pool the counts do not add up to is said in the line, never left to the log', () => {
    expect(queueLine([report({ name: 'General first letter', pool: 5, queued: 1 })])).toBe('General first letter: 5 lawful in pool, 1 queued, 0 held, 0 skipped, 0 refused, 4 NOT ACCOUNTED FOR')
  })

  it("a refusal's words: an address said as an address, one clause, never a list separator, at most 160 characters", () => {
    expect(refusalWords('already written at events@hall.example on 18 Nov 2026; one first letter per organiser')).toBe('already written at an address on 18 Nov 2026, one first letter per organiser')
    expect(refusalWords('x'.repeat(400))).toHaveLength(162)
    expect(refusalWords('')).toBe('no reason given')
  })
})

describe('the planner and the run', () => {
  const planner = read('src/lib/outreach/planner.ts')
  it('says every contact of the pool not queued, never a silent continue', () => {
    expect(planner).toContain("if (seenOrganiser.has(c.organiser_id)) { skip(c.id, SKIP.organisationTaken); continue }")
    expect(planner).toContain('if (allowed && !allowed.has(c.organiser_id)) { skip(c.id, outside.get(c.organiser_id) ?? SKIP.noCity); continue }')
    expect(planner).toContain('if (room <= 0) { skip(c.id, SKIP.cap); continue }')
    expect(planner).toMatch(/else if \(!cities\.has\(o\.id\)\) outside\.set\(o\.id, SKIP\.noCity\)/)
    expect(planner).not.toMatch(/for \(const c of lifecycle \? \[\] : \(candidates\.data \?\? \[\]\)\) \{\n\s+if \(room <= 0\) break/)
  })
  it("the queue run's row carries the line", () => {
    expect(read('src/app/api/cron/outreach-run/route.ts')).toContain('`; queue: ${queueLine(plays as PlayReport[])}`')
  })
})
