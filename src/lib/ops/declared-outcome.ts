/**
 * WHAT A JOB DECLARED ABOUT ITS OWN RUN (automation architecture of 5 December 2026, sections 27 and 30; master order
 * items 6 and 7). Pure.
 *
 * The run ledger (./cron-run.ts) records whether a job answered successfully. A successful answer can still mean the job
 * had nothing to do (NO_ELIGIBLE_INPUT), was not at its hour (NOT_DUE), was switched off by the founder's switch
 * (BLOCKED_AUTHORITY), waited on a provider (BLOCKED_EXTERNAL), or finished only part of its work (PARTIAL). The job
 * says which as the FIRST key of its JSON answer, `{"outcome":"NO_ELIGIBLE_INPUT",...}`, so it survives the ledger's
 * 500 character cut. Nothing declared is a run that did its work. A status is never inferred from silence.
 */

export const DECLARED_OUTCOMES = ['PARTIAL', 'BLOCKED_AUTHORITY', 'BLOCKED_EXTERNAL', 'NO_ELIGIBLE_INPUT', 'NOT_DUE'] as const
export type DeclaredOutcome = (typeof DECLARED_OUTCOMES)[number]

/** The outcome a recorded answer declared, or null. Only the answer's own first key counts. */
export function declaredOutcome(summary: string | null | undefined): DeclaredOutcome | null {
  const m = /^\{\s*"outcome"\s*:\s*"([A-Z_]+)"/.exec(summary ?? '')
  return m && (DECLARED_OUTCOMES as readonly string[]).includes(m[1]) ? (m[1] as DeclaredOutcome) : null
}

/**
 * The window's declaration, from its successful runs in order:
 *   - one run that declared PARTIAL makes the window PARTIAL (part of its work was not done);
 *   - a run that declared nothing did its work, so the window declares nothing (PASS stands);
 *   - when every run declared, the weightiest declaration in DECLARED_OUTCOMES' order: a block outranks no input,
 *     and no input outranks not due, so a quiet morning is never called NOT_DUE when it had an hour with nothing to do.
 */
export function combineDeclared(outcomes: readonly (DeclaredOutcome | null)[]): DeclaredOutcome | null {
  if (outcomes.length === 0) return null
  if (outcomes.includes('PARTIAL')) return 'PARTIAL'
  if (outcomes.some((o) => o === null)) return null
  return DECLARED_OUTCOMES.find((o) => outcomes.includes(o)) ?? null
}
