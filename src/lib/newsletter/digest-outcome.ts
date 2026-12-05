import type { DeclaredOutcome } from '@/lib/ops/declared-outcome'

/**
 * WHAT A RUN OF THE WEEKLY DIGEST DECLARES ABOUT ITSELF (automation architecture of 5 December 2026, sections 27 and 30;
 * master order items 7 and 8). Pure.
 *
 * The route answered `ok: true` whether it wrote to subscribers, found every edition already sent, had nobody and
 * nothing to send, or could not read a city's audience. The run ledger recorded all four as a success, so the 08:00
 * report could not tell a quiet week from a broken one. The run now declares (src/lib/ops/declared-outcome.ts):
 *   PARTIAL            a city could not be read, claimed or recorded (its error is in its own row)
 *   (nothing)          a city was written to: the run did its work
 *   NOT_DUE            every city's edition had already gone this period, or another run held it
 *   NO_ELIGIBLE_INPUT  no city had an audience, nights to send or picks
 * A run asked for by an operator (dry run, test or preview) declares nothing: it is not the subscribers' send.
 */
const ERRORS: ReadonlySet<string> = new Set(['unknown_city', 'claim_unwritable'])
const ALREADY: ReadonlySet<string> = new Set(['already_sent_this_period', 'claimed_by_another_run'])

export function digestRunOutcome(results: readonly Readonly<Record<string, unknown>>[], operator: boolean): DeclaredOutcome | null {
  if (operator) return null
  const skipped = (r: Readonly<Record<string, unknown>>) => (typeof r.skipped === 'string' ? r.skipped : null)
  if (results.some((r) => r.error !== undefined || r.auditWriteFailed !== undefined || ERRORS.has(skipped(r) ?? ''))) return 'PARTIAL'
  if (results.some((r) => (typeof r.written === 'number' && r.written > 0) || (typeof r.sent === 'number' && r.sent > 0))) return null
  if (results.length > 0 && results.every((r) => ALREADY.has(skipped(r) ?? ''))) return 'NOT_DUE'
  return 'NO_ELIGIBLE_INPUT'
}
