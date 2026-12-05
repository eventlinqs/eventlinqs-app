import { describe, expect, it } from 'vitest'
import { failingNotStopped, failuresInARow, queueOf, reportsOverdue, REPORT_GRACE_HOURS, SOURCE_FAILING_AFTER, type QueueItem, type Source } from '@/lib/admin/today-math'

/**
 * /admin/today, Lawal's one queue (the engine plan of 28 October 2026, part H; the project manager's 20:17): only what
 * waits for a person, and never an empty queue that was not read.
 */

const item = (id: string, since: string): QueueItem => ({ id, what: `item ${id}`, why: 'waits for a person', since, href: '/admin/collected' })

describe('queueOf', () => {
  it('puts each item in its section, oldest first, and counts them', () => {
    const q = queueOf([
      { key: 'a', section: 'exceptions', name: 'A', read: { state: 'read', items: [item('2', '2026-10-28T02:00:00Z'), item('1', '2026-10-27T02:00:00Z')] } },
      { key: 'b', section: 'plays', name: 'B', read: { state: 'read', items: [item('3', '2026-10-28T00:00:00Z')] } },
    ])
    // 'letters' since ADMIN 2 (16 November 2026): the first letters waiting for approval are things waiting for you.
    // 'deadlines' since section 9 (5 December 2026): business mail with a deadline is waiting for a person.
    expect(q.sections.map((s) => s.key)).toEqual(['submissions', 'pieces', 'deadlines', 'letters', 'photos', 'plays', 'paused_sends', 'unclear_replies', 'exceptions'])
    expect(q.sections.find((s) => s.key === 'exceptions')!.items.map((i) => i.id)).toEqual(['1', '2'])
    expect(q.waiting).toBe(3)
    expect(q.allClear).toBe(false)
  })

  it('never calls the queue clear while a source has not landed or failed to read', () => {
    const sources: Source[] = [
      { key: 'a', section: 'exceptions', name: 'Collected events', read: { state: 'read', items: [] } },
      { key: 'b', section: 'plays', name: 'Plays', read: { state: 'not_landed', owner: 'window 6' } },
      { key: 'c', section: 'exceptions', name: 'Claims', read: { state: 'failed', reason: 'timeout' } },
    ]
    const q = queueOf(sources)
    const at = (key: string) => q.sections.find((s) => s.key === key)!
    expect(q.waiting).toBe(0)
    expect(q.allClear).toBe(false)
    expect(at('plays').unread).toEqual(['Plays: not on this database yet (window 6).'])
    expect(at('exceptions').unread).toEqual(['Claims: could not be read just now (timeout).'])
    // Only a source that failed to read now is a failure (the Growth OS's failed tasks); one not built yet is not.
    expect(at('plays').failed).toEqual([])
    expect(at('exceptions').failed).toEqual(['Claims: could not be read just now (timeout).'])
  })

  it('is clear only when every source was read and none has an item', () => {
    const q = queueOf([{ key: 'a', section: 'exceptions', name: 'A', read: { state: 'read', items: [] } }])
    expect(q.allClear).toBe(true)
  })
})

describe('reportsOverdue', () => {
  const NOW = new Date('2026-11-03T00:00:00Z')
  const HOUR = 60 * 60 * 1000
  const ended = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * HOUR).toISOString()

  it('raises a night only once the sweep has had its hour and two more runs', () => {
    const items = reportsOverdue(
      [
        { id: 'late', endDate: ended(48 + REPORT_GRACE_HOURS), title: 'Late night' },
        { id: 'fresh', endDate: ended(48 + REPORT_GRACE_HOURS - 0.5), title: 'Fresh night' },
      ],
      48,
      NOW,
    )
    expect(items.map((i) => i.id)).toEqual(['report:late'])
    expect(items[0].what).toBe('The after-the-night report for Late night')
    expect(items[0].since).toBe(ended(REPORT_GRACE_HOURS))
  })
})

describe('failuresInARow', () => {
  it('counts only the newest unbroken run of failures', () => {
    const f = { succeeded: false }
    const ok = { succeeded: true }
    expect(failuresInARow([f, f, f, ok, f])).toBe(SOURCE_FAILING_AFTER)
    expect(failuresInARow([f, ok, f, f, f])).toBe(1)
    expect(failuresInARow([ok, f, f, f])).toBe(0)
    expect(failuresInARow([])).toBe(0)
  })
})

describe('failingNotStopped', () => {
  // 16 November 2026: Forum Melbourne, stopped on 12 November at its first 403 (law 14 (k)) with its reason written, stayed
  // a past due task 'has failed 16 runs in a row' for ten days. A source a person or the law stopped is not failing: its
  // stop and reason are on /admin/collected; only a running source that keeps failing is named.
  it('names a source failing three runs in a row, never one that is stopped', () => {
    const f = { succeeded: false }
    const runs = new Map([['forum', [f, f, f, f]], ['gac', [f, f, f]], ['fed', [f, f]]])
    expect(failingNotStopped(runs, new Set(['forum']))).toEqual(['gac'])
    expect(failingNotStopped(runs, new Set())).toEqual(['forum', 'gac'])
  })
})
