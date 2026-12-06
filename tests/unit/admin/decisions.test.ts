import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { causeOf, CLASS_ORDER, opensByDefault, sortDecisions } from '@/lib/admin/decisions'
import type { QueueItem, Section } from '@/lib/admin/today-math'

/*
 * DECISIONS, NOT A QUEUE (Lawal, 5 December 2026, 20:53, section 8). Every item the queue reads is in exactly one of the
 * six classes, grouped by its cause, kept with its own record; only genuine owner decisions wait for Lawal; an item of a
 * kind the table does not know is shown to him, never hidden.
 */
const item = (id: string, since = '2026-12-01T00:00:00Z'): QueueItem => ({ id, what: id, why: 'why', since, href: null })
const section = (key: Section['key'], items: QueueItem[], unread: string[] = []): Section => ({ key, title: key, items, unread, failed: [] })

describe('the decisions sort', () => {
  it('places every source the queue reads (src/lib/admin/today.ts and today-math.ts) in a class', () => {
    const expected: Record<string, string> = {
      'claim:1': 'owner', 'removal:1': 'owner', 'photo:1': 'owner', 'letter:1': 'owner', 'play:1': 'owner', 'reply:1': 'owner',
      'held-unpayable:1': 'external', 'held:1': 'hold', 'paused:1': 'hold',
      'submission:1': 'recovering', 'source:1': 'recovering', 'swept:1:2': 'recovering',
      'piece:1': 'engine', 'report:1': 'engine', 'collected:waiting': 'engine',
      'collected:rule-published:2026-12-06': 'done', 'discovery:day-line:2026-12-06': 'done', 'outreach:pool-found': 'done',
    }
    for (const [id, klass] of Object.entries(expected)) expect(causeOf({ id }).klass, id).toBe(klass)
  })

  it('an unknown kind is an owner decision, never hidden', () => {
    expect(causeOf({ id: 'something-new:1' })).toMatchObject({ klass: 'owner', key: 'unplaced' })
  })

  it('every item once, the classes adding up to the whole, only owner decisions waiting for Lawal', () => {
    const d = sortDecisions({
      sections: [
        section('exceptions', [item('source:a'), item('source:b'), item('collected:waiting'), item('claim:x')], ['A source: could not be read just now (x).']),
        section('pieces', [item('piece:1'), item('piece:2')]),
        section('letters', [item('letter:1')]),
        // The same item read twice is counted once.
        section('plays', [item('claim:x')]),
      ],
    })
    expect(d.total).toBe(7)
    expect(d.classes.map((c) => c.klass)).toEqual([...CLASS_ORDER])
    expect(d.classes.reduce((n, c) => n + c.count, 0)).toBe(d.total)
    expect(d.waitingForOwner).toBe(2)
    expect(d.classes.find((c) => c.klass === 'recovering')?.groups[0]).toMatchObject({ cause: { key: 'sources' } })
    expect(d.classes.find((c) => c.klass === 'recovering')?.groups[0].items.map((i) => i.id)).toEqual(['source:a', 'source:b'])
    expect(d.unread).toEqual(['A source: could not be read just now (x).'])
  })

  it('oldest first inside a cause', () => {
    const d = sortDecisions({ sections: [section('exceptions', [item('source:new', '2026-12-05T00:00:00Z'), item('source:old', '2026-11-01T00:00:00Z')])] })
    expect(d.classes.find((c) => c.klass === 'recovering')?.groups[0].items.map((i) => i.id)).toEqual(['source:old', 'source:new'])
  })

  it('a source never kept as a record is said plainly, never as a read that failed (section 11 (d))', () => {
    const never = { ...section('exceptions', [], ['Posts failing their checks: not on this database yet (no row is kept).']) }
    const broken = { ...section('pieces', [], ['Pieces: could not be read just now (timeout).']), failed: ['Pieces: could not be read just now (timeout).'] }
    const d = sortDecisions({ sections: [never, broken] })
    expect(d.failed).toEqual(['Pieces: could not be read just now (timeout).'])
    expect(d.neverKept).toEqual(['Posts failing their checks: not on this database yet (no row is kept).'])
  })

  it("Today warns only when a source failed, and Decisions keeps the two apart", () => {
    const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
    const today = read('src/app/admin/(authed)/today/page.tsx')
    expect(today).toContain('d.failed.length > 0')
    expect(today).not.toContain('d.unread.length > 0')
    const page = read('src/app/admin/(authed)/decisions/page.tsx')
    expect(page).toContain('decisions.failed.map(')
    expect(page).toContain('decisions.neverKept.map(')
  })

  it("only what waits on a person opens by default; the engine's own classes fold (6,059 px at 390 on production, 20:44)", () => {
    expect(CLASS_ORDER.filter((k) => opensByDefault(k))).toEqual(['owner', 'external'])
    const page = readFileSync(join(process.cwd(), 'src/app/admin/(authed)/decisions/page.tsx'), 'utf8')
    expect(page).toContain('opensByDefault(c.klass)')
    expect(page).toContain('<details')
  })
})
