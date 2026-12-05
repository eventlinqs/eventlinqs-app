import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PLATFORM_NOTIFY_MAX_EMAIL_ATTEMPTS } from '@/lib/notifications/platform-policy'
import { QUEUES, checkQueuesDraining, queueCutoff, queuesVerdict, type QueueRule } from '@/lib/health/queues-draining-check'

/*
 * A QUEUE THAT GROWS WITHOUT ITS OUTCOMES (automation architecture of 5 December 2026, section 28: "If a queue grows
 * without corresponding successful outcomes, investigate processing capacity and failure patterns"; section 26: "Queue
 * depth" and "Oldest relevant queued item"). A cron can answer ok every minute while the rows it exists to move do not
 * move; jobs_overdue cannot see that. Each queue a minute cron drains is judged by its own rule from the code that
 * drains it: rows still waiting past the time the drain would have taken them, counted, with the oldest.
 */

const at = (iso: string) => new Date(iso)
const NOW = at('2026-12-05T06:00:00.000Z')

describe('the queues are the ones the minute crons drain, each with the rule its drain uses', () => {
  it('notifications wait at most their attempts, one a minute, then the grace; holds and admissions the grace past expiry', () => {
    const byName = Object.fromEntries(QUEUES.map((q) => [q.name, q]))
    expect(byName['platform notifications']).toMatchObject({
      table: 'platform_notifications', stateColumn: 'delivery_state', states: ['pending', 'held_for_digest'], ageColumn: 'occurred_at',
      graceMinutes: PLATFORM_NOTIFY_MAX_EMAIL_ATTEMPTS + 10, drainedBy: 'platform-notify',
    })
    expect(byName['ticket holds']).toMatchObject({ table: 'reservations', stateColumn: 'status', states: ['active'], ageColumn: 'expires_at', graceMinutes: 10, drainedBy: 'reservation-expire' })
    expect(byName['queue admissions']).toMatchObject({ table: 'virtual_queue', stateColumn: 'status', states: ['admitted'], ageColumn: 'expires_at', graceMinutes: 10, drainedBy: 'queue-admit' })
  })

  it('every queue is drained by a job vercel.json schedules', () => {
    const vercel = JSON.parse(readFileSync(join(process.cwd(), 'vercel.json'), 'utf8')) as { crons: { path: string }[] }
    const jobs = new Set(vercel.crons.map((c) => c.path.split('/').filter(Boolean).pop()))
    for (const q of QUEUES) expect(jobs.has(q.drainedBy), q.drainedBy).toBe(true)
  })

  it('the cutoff is the grace before now', () => {
    const q = QUEUES.find((x) => x.name === 'ticket holds') as QueueRule
    expect(queueCutoff(q, NOW).toISOString()).toBe('2026-12-05T05:50:00.000Z')
  })
})

describe('queuesVerdict names a stalled queue with its count and its oldest, and never passes a failed read', () => {
  const holds = QUEUES.find((x) => x.name === 'ticket holds') as QueueRule
  const notes = QUEUES.find((x) => x.name === 'platform notifications') as QueueRule

  it('nothing waiting past its rule: ok, with how many queues were read', () => {
    const r = queuesVerdict([{ queue: holds, stalled: 0, oldest: null }, { queue: notes, stalled: 0, oldest: null }], NOW)
    expect(r).toMatchObject({ id: 'queues_draining', severity: 'warning', ok: true })
    expect(r.detail).toContain('2 queues')
  })

  it('a queue with rows past its rule fails, named with the count, the oldest age and the job that drains it', () => {
    const r = queuesVerdict([{ queue: holds, stalled: 4, oldest: at('2026-12-05T05:18:00.000Z') }, { queue: notes, stalled: 0, oldest: null }], NOW)
    expect(r.ok).toBe(false)
    expect(r.detail).toContain('ticket holds: 4 waiting')
    expect(r.detail).toContain('42 minutes')
    expect(r.detail).toContain('reservation-expire')
    expect(r.detail).not.toContain('platform notifications')
  })

  it('a read that failed fails the check and says which', () => {
    const r = queuesVerdict([{ queue: notes, error: 'timeout' }], NOW)
    expect(r.ok).toBe(false)
    expect(r.detail).toContain('could not be read')
    expect(r.detail).toContain('platform notifications')
  })
})

/** A client answering each queue's read: rows past the cutoff in the waiting states, counted, the oldest first. */
function fakeAdmin(rows: Record<string, { state: string; at: string }[]>, failTable?: string) {
  const asked: string[] = []
  const admin = {
    from(table: string) {
      const f: { states?: string[]; lt?: string; col?: string } = {}
      const q = {
        select() { return q },
        in(_col: string, states: string[]) { f.states = states; return q },
        lt(col: string, v: string) { f.col = col; f.lt = v; return q },
        order() { return q },
        limit() {
          asked.push(`${table} ${f.states?.join('|')} ${f.col}<${f.lt}`)
          if (table === failTable) return Promise.resolve({ data: null, count: null, error: { message: 'canceling statement due to statement timeout' } })
          const hit = (rows[table] ?? []).filter((r) => f.states?.includes(r.state) && r.at < (f.lt as string)).sort((a, b) => a.at.localeCompare(b.at))
          return Promise.resolve({ data: hit.slice(0, 1).map((r) => ({ [f.col as string]: r.at })), count: hit.length, error: null })
        },
      }
      return q
    },
  }
  return { admin, asked }
}

describe('checkQueuesDraining reads each queue once, through its waiting states and its age column', () => {
  it('a stalled hold fails the check; a notification inside its attempts and an expired hold already swept do not', async () => {
    const { admin, asked } = fakeAdmin({
      reservations: [{ state: 'active', at: '2026-12-05T05:30:00.000Z' }, { state: 'expired', at: '2026-12-05T04:00:00.000Z' }],
      platform_notifications: [{ state: 'pending', at: '2026-12-05T05:55:00.000Z' }],
    })
    const r = await checkQueuesDraining(admin as never, NOW)
    expect(r.ok).toBe(false)
    expect(r.detail).toContain('ticket holds: 1 waiting')
    expect(r.detail).not.toContain('platform notifications')
    expect(asked).toEqual([
      `platform_notifications pending|held_for_digest occurred_at<${new Date(NOW.getTime() - (PLATFORM_NOTIFY_MAX_EMAIL_ATTEMPTS + 10) * 60_000).toISOString()}`,
      'reservations active expires_at<2026-12-05T05:50:00.000Z',
      'virtual_queue admitted expires_at<2026-12-05T05:50:00.000Z',
    ])
  })

  it('one queue that cannot be read fails the check, and the others are still judged', async () => {
    const { admin } = fakeAdmin({ reservations: [] }, 'virtual_queue')
    const r = await checkQueuesDraining(admin as never, NOW)
    expect(r.ok).toBe(false)
    expect(r.detail).toContain('could not be read: queue admissions')
    expect(r.detail).not.toContain('waiting')
  })

  it('the five minute battery runs it', () => {
    const src = readFileSync(join(process.cwd(), 'src/lib/health/checks.ts'), 'utf8')
    const body = src.slice(src.indexOf('export async function runAllChecks('))
    expect(body).toContain("timed('queues_draining', () => checkQueuesDraining(createAdminClient()))")
  })
})
