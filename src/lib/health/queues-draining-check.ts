import type { HealthResult } from '@/lib/health/result'
import type { createAdminClient } from '@/lib/supabase/admin'
import { PLATFORM_NOTIFY_MAX_EMAIL_ATTEMPTS } from '@/lib/notifications/platform-policy'

/**
 * A QUEUE THAT GROWS WITHOUT ITS OUTCOMES (automation architecture of 5 December 2026, section 28: "If a queue grows
 * without corresponding successful outcomes, investigate processing capacity and failure patterns"; section 26: "Queue
 * depth" and "Oldest relevant queued item"; master order item 6).
 *
 * A cron can answer ok every minute while the rows it exists to move do not move, and jobs_overdue (./overdue-jobs-check)
 * sees only whether it ran. So each queue a minute cron drains is judged here by the rule of the code that drains it:
 * rows still in a waiting state past the time that drain would have taken them are STALLED, counted, with the oldest,
 * and the queue is named with the job that drains it. A warning, read by the day view's Exceptions within minutes and
 * by the heartbeat; no email to Lawal (LAW 54). A failed read fails the check, never a pass.
 *
 *   platform notifications  platform-notify, every minute (src/lib/notifications/platform-send.ts): a pending row is
 *                           tried once a tick up to PLATFORM_NOTIFY_MAX_EMAIL_ATTEMPTS, then escalated or failed; the
 *                           held digest goes in the same tick. Waiting longer than those attempts plus the grace, from
 *                           occurred_at, is a queue that is not moving.
 *   ticket holds            reservation-expire, every minute: expire_stale_reservations() releases every reservation
 *                           with status 'active' and expires_at < now() (20260712000001). One still active past the
 *                           grace holds inventory nobody is buying: an oversell or lockout risk at an on-sale.
 *   queue admissions        queue-admit, every minute: expire_stale_queue_admissions() expires every virtual_queue row
 *                           'admitted' with expires_at < now() (baseline schema). One still admitted past the grace keeps
 *                           the next buyer in the queue waiting.
 *
 * Each read uses its table's own partial index: platform_notifications_pending_idx (delivery_state, occurred_at),
 * idx_reservations_expires and idx_virtual_queue_expires, both on expires_at where the state is the waiting one.
 * THE GRACE, ten minutes, covers a missed tick, a run at its 60 second limit and a row locked by a checkout when the
 * sweeper passed (FOR UPDATE SKIP LOCKED); anything older is a drain that is not working.
 */
const GRACE_MINUTES = 10

export type QueueRule = {
  readonly name: string
  readonly table: string
  readonly stateColumn: string
  readonly states: readonly string[]
  readonly ageColumn: string
  /** Minutes after ageColumn a waiting row may still legitimately be waiting. */
  readonly graceMinutes: number
  /** The vercel.json job (the cron route's folder) that drains it. */
  readonly drainedBy: string
}

export const QUEUES: readonly QueueRule[] = [
  { name: 'platform notifications', table: 'platform_notifications', stateColumn: 'delivery_state', states: ['pending', 'held_for_digest'], ageColumn: 'occurred_at', graceMinutes: PLATFORM_NOTIFY_MAX_EMAIL_ATTEMPTS + GRACE_MINUTES, drainedBy: 'platform-notify' },
  { name: 'ticket holds', table: 'reservations', stateColumn: 'status', states: ['active'], ageColumn: 'expires_at', graceMinutes: GRACE_MINUTES, drainedBy: 'reservation-expire' },
  { name: 'queue admissions', table: 'virtual_queue', stateColumn: 'status', states: ['admitted'], ageColumn: 'expires_at', graceMinutes: GRACE_MINUTES, drainedBy: 'queue-admit' },
]

const BASE = { id: 'queues_draining', label: 'Queues the minute jobs drain are moving', severity: 'warning' as const }

export type QueueRead = { readonly queue: QueueRule; readonly stalled: number; readonly oldest: Date | null } | { readonly queue: QueueRule; readonly error: string }

/** The instant before which a waiting row has waited too long. Pure. */
export function queueCutoff(queue: QueueRule, now: Date): Date {
  return new Date(now.getTime() - queue.graceMinutes * 60_000)
}

/** The verdict from each queue's read. A stalled or unreadable queue fails it, each named; nothing stalled passes. Pure. */
export function queuesVerdict(reads: readonly QueueRead[], now: Date): HealthResult {
  const failed = reads.filter((r): r is Extract<QueueRead, { error: string }> => 'error' in r)
  const stalled = reads.filter((r): r is Extract<QueueRead, { stalled: number }> => 'stalled' in r && r.stalled > 0)
  if (failed.length === 0 && stalled.length === 0) {
    return { ...BASE, ok: true, detail: `${reads.length} queue${reads.length === 1 ? '' : 's'} read; none has a row waiting past the time its drain takes it.` }
  }
  const minutes = (d: Date | null) => (d ? `${Math.max(0, Math.round((now.getTime() - d.getTime()) / 60_000))} minutes` : 'an unknown time')
  const parts: string[] = []
  if (stalled.length > 0) {
    parts.push(stalled.map((r) => `${r.queue.name}: ${r.stalled} waiting past ${r.queue.graceMinutes} minutes, the oldest ${minutes(r.oldest)} past its ${r.queue.ageColumn} (drained every minute by ${r.queue.drainedBy})`).join('; '))
  }
  if (failed.length > 0) parts.push(`could not be read: ${failed.map((r) => `${r.queue.name} (${r.error.slice(0, 120)})`).join('; ')}`)
  return {
    ...BASE,
    ok: false,
    detail: `${parts.join('. ')}.`,
    probableCause: stalled.length > 0
      ? 'The job that drains the queue is not running, or it runs and answers while its sweep fails or skips the rows.'
      : 'A queue read failed, so a stalled queue could not be told apart from a moving one.',
    action: 'Read the named job in cron_runs, newest first, and its route\'s function log; then the oldest waiting row itself, and run the job\'s sweep once by its route with the cron secret and watch the row leave its waiting state.',
  }
}

type Admin = ReturnType<typeof createAdminClient>
type Read = PromiseLike<{ data: Record<string, string>[] | null; count: number | null; error: { message: string } | null }>

/** Every queue read once: its waiting rows past the cutoff, counted, the oldest first. Never a pass on a failed read. */
export async function checkQueuesDraining(admin: Admin, now: Date = new Date(), queues: readonly QueueRule[] = QUEUES): Promise<HealthResult> {
  const reads = await Promise.all(
    queues.map(async (queue): Promise<QueueRead> => {
      try {
        const { data, count, error } = await (admin
          .from(queue.table as never)
          .select(queue.ageColumn, { count: 'exact' })
          .in(queue.stateColumn, queue.states as string[])
          .lt(queue.ageColumn, queueCutoff(queue, now).toISOString())
          .order(queue.ageColumn, { ascending: true })
          .limit(1) as unknown as Read)
        if (error) return { queue, error: error.message }
        if (count == null) return { queue, error: 'the read returned no count' }
        const first = data?.[0]?.[queue.ageColumn]
        return { queue, stalled: count, oldest: first ? new Date(first) : null }
      } catch (fault) {
        return { queue, error: fault instanceof Error ? fault.message : String(fault) }
      }
    }),
  )
  return queuesVerdict(reads, now)
}
