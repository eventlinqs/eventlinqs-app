/**
 * THE DAILY OPERATIONAL CHECKLIST'S JUDGE (founder directive of 5 December 2026, section 19). Pure.
 *
 * For each scheduled job: how many runs its vercel.json schedule made due in a window, against the runs it recorded in
 * cron_runs (src/lib/ops/cron-run.ts), classified in the spec's statuses (section 30). Two rules from the directive
 * shape it: "Do not report success when evidence is unavailable" (a window the ledger did not cover is UNVERIFIED, never
 * PASS and never FAIL) and "Do not report failure merely because a process was not scheduled to run that day" (nothing
 * due is NOT_DUE).
 *
 * Vercel runs cron schedules in UTC: "The timezone is always UTC" (https://vercel.com/docs/cron-jobs, fetched
 * 5 December 2026 01:36), so every field here is read in UTC. The same page, on the two day fields: "When one has a
 * value, the other must be *"; dueAt still applies the standard either-day rule should both ever appear.
 * The five field forms vercel.json uses are read: *, n, a-b, a,b,c and any of them with /step. Anything else is
 * refused, never guessed.
 */
import type { DeclaredOutcome } from './declared-outcome'

export type CronSpec = {
  readonly source: string
  readonly minute: ReadonlySet<number>
  readonly hour: ReadonlySet<number>
  readonly dom: ReadonlySet<number>
  readonly month: ReadonlySet<number>
  readonly dow: ReadonlySet<number>
  readonly domAny: boolean
  readonly dowAny: boolean
}

const FIELDS: ReadonlyArray<{ name: string; min: number; max: number }> = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12 },
  { name: 'day of week', min: 0, max: 6 },
]

function readField(text: string, f: { name: string; min: number; max: number }): Set<number> {
  const out = new Set<number>()
  for (const part of text.split(',')) {
    const m = part.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/)
    if (!m) throw new Error(`cron ${f.name} '${part}' is not a form this reader knows`)
    const step = m[2] ? Number(m[2]) : 1
    if (step < 1) throw new Error(`cron ${f.name} step '${m[2]}' must be at least 1`)
    let lo = f.min
    let hi = f.max
    if (m[1] !== '*') {
      const [a, b] = m[1].split('-').map(Number)
      lo = a
      hi = b ?? (m[2] ? f.max : a)
    }
    if (lo < f.min || hi > f.max || lo > hi) throw new Error(`cron ${f.name} '${part}' is outside ${f.min} to ${f.max}`)
    for (let v = lo; v <= hi; v += step) out.add(v)
  }
  return out
}

export function parseCron(expr: string): CronSpec {
  const parts = expr.trim().split(/\s+/)
  if (parts.length !== 5) throw new Error(`cron '${expr}' must have five fields`)
  const [minute, hour, dom, month, dow] = parts.map((p, i) => readField(p, FIELDS[i]))
  return { source: expr, minute, hour, dom, month, dow, domAny: parts[2] === '*', dowAny: parts[4] === '*' }
}

/** Is the schedule due at this UTC minute? Standard cron: when both day fields are restricted, either one matches. */
export function dueAt(spec: CronSpec, t: Date): boolean {
  if (!spec.minute.has(t.getUTCMinutes()) || !spec.hour.has(t.getUTCHours()) || !spec.month.has(t.getUTCMonth() + 1)) return false
  const domOk = spec.dom.has(t.getUTCDate())
  const dowOk = spec.dow.has(t.getUTCDay())
  if (spec.domAny && spec.dowAny) return true
  if (spec.domAny) return dowOk
  if (spec.dowAny) return domOk
  return domOk || dowOk
}

/** Runs due in [from, to): every whole UTC minute in the window is asked. */
export function dueBetween(spec: CronSpec, from: Date, to: Date): number {
  let n = 0
  const start = Math.ceil(from.getTime() / 60000) * 60000
  for (let ms = start; ms < to.getTime(); ms += 60000) if (dueAt(spec, new Date(ms))) n++
  return n
}

/**
 * THE SPEC'S STATUSES (automation architecture of 5 December 2026, section 30; master order item 7): the daily report
 * distinguishes PASS, FAIL, PARTIAL, NOT_DUE, NO_ELIGIBLE_INPUT, BLOCKED_EXTERNAL, BLOCKED_AUTHORITY and UNVERIFIED.
 * The first four and UNVERIFIED come from the recorded runs against the schedule; the other three only from what a
 * job's own answer declared (./declared-outcome.ts), never guessed from silence.
 */
export type JobVerdict = 'PASS' | 'FAIL' | 'PARTIAL' | 'NOT_DUE' | 'NO_ELIGIBLE_INPUT' | 'BLOCKED_EXTERNAL' | 'BLOCKED_AUTHORITY' | 'UNVERIFIED'

export function classifyJob(input: {
  readonly due: number
  readonly runs: number
  readonly failed: number
  /** The newest recorded run's result in the window; null when none was recorded. */
  readonly lastOk: boolean | null
  /** When the run ledger began recording this job; null when it never has. */
  readonly ledgerSince: Date | null
  readonly windowStart: Date
  /** What the window's successful runs declared together (./declared-outcome.ts combineDeclared); null when none. */
  readonly declared?: DeclaredOutcome | null
}): JobVerdict {
  if (input.due === 0) return 'NOT_DUE'
  if (input.runs === 0 && (input.ledgerSince === null || input.ledgerSince > input.windowStart)) return 'UNVERIFIED'
  if (input.runs === 0 || input.lastOk === false) return 'FAIL'
  if (input.failed > 0 || input.runs - input.failed < input.due) return 'PARTIAL'
  return input.declared ?? 'PASS'
}

const utcMinute = (d: Date) => `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)} UTC`

export function jobLine(input: {
  readonly job: string
  readonly due: number
  readonly runs: number
  readonly failed: number
  readonly lastOk: boolean | null
  readonly lastSuccess: Date | null
  readonly verdict: JobVerdict
}): string {
  const success = input.lastSuccess ? `last success ${utcMinute(input.lastSuccess)}` : 'no success recorded'
  return `${input.job}: ${input.verdict}; due ${input.due}, ran ${input.runs}, failed ${input.failed}; ${success}`
}
