import { NextRequest, NextResponse } from 'next/server'
import { requireCronAuth } from '@/lib/cron/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { COLLECT_READERS, runCollection } from '@/lib/listings/collect-run'
import { collectionStore } from '@/lib/listings/collect-store'
import { isScoutTurn, runScout, type ScoutOutcome } from '@/lib/listings/scout-engine'
import { scoutStore } from '@/lib/listings/scout-store'
import { attachOrganisers, type AttachOutcome } from '@/lib/listings/discovery-organisers'
import { discoveryDayStore } from '@/lib/listings/discovery-day-store'
import { walkHolds, type WalkOutcome } from '@/lib/listings/hold-walk-run'
import { closeFalseChanges } from '@/lib/listings/false-changes'
import { collectionDeadline, scoutMayStart, scoutSkippedLine } from '@/lib/listings/collect-budget'
import { recordPhaseRun } from '@/lib/ops/phase-runs'
import { withinLimit } from '@/lib/ops/within-limit'

export const dynamic = 'force-dynamic'

// Declared, as listing-occurrences does: Vercel ends a function at its maximum duration, 300 s by default with fluid
// compute (https://vercel.com/docs/functions/configuring-functions/duration). No source is started in the last minute.
export const maxDuration = 300
const RUN_BUDGET_MS = (maxDuration - 60) * 1000
/** The engine's own steps after the reads (its organisers, its day line) start only with this much of the function left. */
const ENGINE_MIN_LEFT_MS = 25_000
/** The turn's own limit, 8 s before the platform's: its one row is written by then, whatever still runs (row 172). */
const RECORD_BY_MS = (maxDuration - 8) * 1000

/**
 * THE COLLECTION RUN (item 19; the engine plan of 28 October 2026, part A; src/lib/listings/collect.ts,
 * docs/walk-in/COLLECTION-RUN.md). Every hour at 25 past (Lawal, 1 November 2026, 16:13: this week first, changes
 * within the hour): a source holding nights in the next seven days is read each hour; every other source still only on
 * its own pace (daily, weekly, monthly or rarely).
 *
 * Reads only the register's sources whose own terms allow it, where robots.txt allows the page, and only the page's own
 * Event data. A high confidence find from a partner's own verified feed is accepted by the partner rule; everything
 * else waits on /admin/collected. Every source's run is logged (listing_source_runs).
 */
export async function GET(request: NextRequest) {
  const denied = requireCronAuth(request)
  if (denied) return denied
  // THE TIMETABLE'S COLLECT PHASE, MEASURED ON ITS OWN READ (the PM's 04:51 of 20 November 2026: the 03:25 run read its
  // sources and wrote no row, because only the listings run recorded 'collect'). Each run records itself, the sources it
  // read as its units, a failed run too, so no phase is silent.
  const runStarted = new Date()
  // EXACTLY ONE ROW A RUN (lessons register row 172): written by whichever comes first, the turn's own end or its limit.
  let recorded = false
  const record = async (units: number, result: string, failed: boolean): Promise<void> => {
    if (recorded) return
    recorded = true
    await recordPhaseRun(createAdminClient(), { phase: 'collect', ride: 'collection', startedAt: runStarted, endedAt: new Date(), units, result, failed })
  }

  const turn = (async (): Promise<NextResponse> => {
  try {
    const started = runStarted.getTime()
    // On the scout's turn the collection stops early enough to leave the scout its time (collect-budget.ts; gap 1).
    // The scout's own rule for its turn (scout-engine.ts isScoutTurn: the evening turn the schedule has; row 151).
    const scoutTurn = isScoutTurn(new Date(started))
    const result = await runCollection(collectionStore(createAdminClient()), fetch, new Date(started), collectionDeadline(started, RUN_BUDGET_MS, scoutTurn), { readers: COLLECT_READERS })
    console.log(
      `[cron/collection-run] ${result.read} source(s) read, ${result.skipped} not read, ${result.landed} event(s) new: ` +
        `${result.acceptedByRule} accepted by the partner rule, ${result.queued} for review; ${result.expired} passed night(s) taken out of the queue` +
        (result.notReached > 0 ? `; ${result.notReached} source(s) not reached inside the budget, still due` : ''),
    )
    for (const s of result.sources) console.log(`[cron/collection-run] ${s.name}: ${s.outcome}`)
    /* THE SCOUT RUNS ITSELF (src/lib/listings/scout-engine.ts; Lawal's 10:42 of 13 November 2026): once a night, in the
       evening turn (21:25, 20:25 in winter) and only with the budget the collection run left; no schedule is added. A
       failure never fails the run. */
    let scout: ScoutOutcome[] | string = scoutTurn ? scoutSkippedLine(started, RUN_BUDGET_MS, Date.now()) : 'not this turn: the scout runs in the evening turn (21:25, 20:25 in winter)'
    if (scoutMayStart(started, RUN_BUDGET_MS, Date.now(), scoutTurn)) {
      try {
        const db = createAdminClient()
        scout = await runScout(scoutStore(db), fetch, new Date(), started + RUN_BUDGET_MS)
        for (const o of scout) console.log(`[cron/collection-run] scout ${o.site}: ${o.outcome}`)
      } catch (err) {
        scout = `the scout failed: ${err instanceof Error ? err.message : String(err)}`
        console.error('[cron/collection-run] scout failed:', err)
      }
    }
    /* THE EVENT DISCOVERY ENGINE'S OWN STEPS (Lawal's 18:28 and 18:31 of 13 November 2026), after the reads and inside the
       same function's time, each failure said and never failing the run: (d) every upcoming listing's venue gets its CRM
       organiser (src/lib/listings/discovery-organisers.ts); (e) the open holds are walked (src/lib/listings/hold-walk-run.ts);
       (f) the first turn of a day judges the day before from the
       engine's own records, and every turn adds its numbers to its own day's line (src/lib/listings/discovery-day.ts). */
    const end = started + maxDuration * 1000
    let organisers: AttachOutcome | string = 'not this turn: too little of the function left'
    let line: string = 'not this turn: too little of the function left'
    let holds: WalkOutcome | string = 'not this turn: too little of the function left'
    let changes = 'not this turn: too little of the function left'
    if (end - Date.now() >= ENGINE_MIN_LEFT_MS) {
      const db = createAdminClient()
      try {
        /* Stops 40 s before the function's end, so the walk and the day line keep their time. */
        organisers = await attachOrganisers(db, new Date(), undefined, end - 40_000)
        console.log(`[cron/collection-run] organisers: ${organisers.attached} attached, ${organisers.entered} entered, ${organisers.left} left` +
          (organisers.failed.length > 0 ? `; ${organisers.failed.join('; ')}` : ''))
      } catch (err) {
        organisers = `the organisers step failed: ${err instanceof Error ? err.message : String(err)}`
        console.error('[cron/collection-run] organisers failed:', err)
      }
      /* (e) the hold walk, run by the engine itself (src/lib/listings/hold-walk-run.ts), before the day line reads the holds. */
      try {
        holds = await walkHolds(db, fetch, new Date(), end - 15_000)
        console.log(`[cron/collection-run] holds: ${holds.due} due, ${holds.walked} walked: ${holds.released} released, ${holds.cancelled} cancelled, ${holds.next} to their next source` +
          (holds.failed.length > 0 ? `; ${holds.failed.join('; ')}` : ''))
        for (const w of holds.said) console.log(`[cron/collection-run] hold ${w}`)
      } catch (err) {
        holds = `the hold walk failed: ${err instanceof Error ? err.message : String(err)}`
        console.error('[cron/collection-run] hold walk failed:', err)
      }
      /* (e) a 'changed venue' that is the same night at the same place written another way is closed (false-changes.ts). */
      try {
        const c = await closeFalseChanges(db, new Date())
        changes = `${c.closed} of ${c.read} waiting change(s) closed as no change`
        console.log(`[cron/collection-run] changes: ${changes}`)
      } catch (err) {
        changes = `closing the false changes failed: ${err instanceof Error ? err.message : String(err)}`
        console.error('[cron/collection-run] false changes failed:', err)
      }
      try {
        const days = discoveryDayStore(db)
        const judged = await days.judgeYesterday(new Date())
        const scoutRan = Array.isArray(scout) ? { examined: scout.length, registered: scout.filter((o) => o.registered).length, errors: 0 }
          : scout.startsWith('the scout failed') ? { examined: 0, registered: 0, errors: 1 } : null
        await days.recordTurn(
          {
            at: new Date(started).toISOString(),
            read: result.read,
            landed: result.landed,
            acceptedByRule: result.acceptedByRule,
            queued: result.queued,
            failed: result.sources.filter((s) => s.outcome.startsWith('failed')).length,
            organisersAttached: typeof organisers === 'string' ? 0 : organisers.attached,
            scout: scoutRan,
          },
          new Date(started),
        )
        line = judged ? `judged ${judged.day}: ${judged.allPassed ? 'all PASS' : 'not all PASS'}, day ${judged.consecutiveDays} of 7; this turn recorded` : 'this turn recorded'
        console.log(`[cron/collection-run] the engine's day line: ${line}`)
      } catch (err) {
        line = `the day line failed: ${err instanceof Error ? err.message : String(err)}`
        console.error('[cron/collection-run] day line failed:', err)
      }
    }
    const sourcesFailed = result.sources.filter((s) => s.outcome.startsWith('failed')).length
    await record(
      result.read,
      `${result.read} source(s) read, ${result.skipped} not read, ${result.landed} event(s) new, ${result.queued} for review, ${sourcesFailed} failed` +
        (result.notReached > 0 ? `; ${result.notReached} not reached inside the budget, still due` : ''),
      sourcesFailed > 0,
    )
    return NextResponse.json({ ok: true, ...result, scout, organisers, holds, changes, line })
  } catch (err) {
    console.error('[cron/collection-run] failed:', err)
    await record(0, `the collection run failed: ${err instanceof Error ? err.message : String(err)}`, true)
    return NextResponse.json({ error: 'collection run failed' }, { status: 500 })
  }
  })()
  /* THE TURN'S OWN LIMIT (lessons register row 172, 6 December 2026): the platform stops the function at maxDuration and
     runs no line after it, so a turn still running RECORD_BY_MS after its start writes its row now, while the function
     lives. The reads it leaves keep their sources' last read, so the next run reads them first. */
  const ended = await withinLimit(turn, runStarted.getTime() + RECORD_BY_MS - Date.now())
  if (ended.done) return ended.value
  console.error(`[cron/collection-run] still running ${RECORD_BY_MS / 1000} s after its start: its row is written now`)
  await record(
    0,
    `the collection run reached its own limit, ${RECORD_BY_MS / 1000} s after its start, with its reads or its own steps still running; ` +
      'a source it did not finish keeps its last read, so the next run reads it first',
    true,
  )
  return NextResponse.json({ error: 'collection run reached its limit' }, { status: 500 })
}
