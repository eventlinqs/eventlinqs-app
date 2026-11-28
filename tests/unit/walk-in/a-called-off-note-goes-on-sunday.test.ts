import { describe, expect, it } from 'vitest'
import { runReminderPasses, type DueRow, type ReminderKind, type ReminderSendDeps } from '@/lib/walk-in/reminder-sends'

/*
 * LAW 55 (f), AN URGENT EVENT NOTICE IS NEVER DELAYED (Lawal, 28 November 2026, 22:32, amended 22:55; the PM's 22:55,
 * point 1). No official communication goes out at the weekend, but a notice to the people who asked about a night that
 * is called off goes at once, any day: a Sunday cancellation note is sent in the same run, never held for Monday's window.
 * The note a called off night owes is the Remind me "called off" note (src/lib/walk-in/reminder-sends.ts, kind
 * called_off); this holds that its run carries no day of the week, so a weekend hold added to it later goes red here.
 */
const row: DueRow = { reminderId: 'r1', email: 'p1@example.com', token: '7f3a2c1e-0b4d-4e5f-9a6b-1c2d3e4f5a6b', eventId: 'e1', firstDay: '2026-11-29', timezone: 'Australia/Melbourne' }

function world() {
  const sent: { to: string; kind: ReminderKind; at: Date }[] = []
  const claims = new Set<string>()
  let now = new Date(0)
  const deps: ReminderSendDeps = {
    async due(kind) {
      return kind === 'called_off' && !claims.has(`${row.reminderId}:${kind}`) ? [row] : []
    },
    async claim(id, kind) {
      const key = `${id}:${kind}`
      if (claims.has(key)) return false
      claims.add(key)
      return true
    },
    async send(r, kind) {
      sent.push({ to: r.email, kind, at: now })
      return { id: `msg-${sent.length}` }
    },
    async record() {},
    async purge() {
      return 0
    },
  }
  return { deps, sent, at: (d: Date) => (now = d) }
}

describe('a called off night on a Sunday', () => {
  it.each([
    ['Sunday 29 November, 08:10 in Melbourne', new Date('2026-11-28T21:10:00.000Z')],
    ['Sunday 29 November, 23:50 in Melbourne', new Date('2026-11-29T12:50:00.000Z')],
    ['Saturday 28 November, 22:05 in Melbourne', new Date('2026-11-28T11:05:00.000Z')],
  ])('sends its note at once, %s', async (_label, at) => {
    const w = world()
    w.at(at)
    const out = await runReminderPasses(w.deps, at, null)
    expect(out.calledOff.sent).toBe(1)
    expect(w.sent).toEqual([{ to: 'p1@example.com', kind: 'called_off', at }])
  })
})
