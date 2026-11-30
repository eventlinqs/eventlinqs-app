import type { ActionCategory, OpsAction, RunReport, RunnerDeps, StandingRule } from './types'

/**
 * THE DECISIONS OF THE ACTION LEDGER (Phase 2, red first: the tests in tests/unit/ops/actions/ are written before
 * this file is). Every function below refuses until it is built, so each test fails on its own assertion.
 */

const NOT_BUILT = 'NOT IMPLEMENTED: Phase 2 (ops actions) is written test first'

/** Bounded backoff for a provider fault that may pass: the wait before retry n (1 based), or null when spent. */
export function retryDelayMs(attempt: number): number | null {
  void attempt
  throw new Error(NOT_BUILT)
}

/** The most attempts any action gets before it is failed and alerted. */
export const MAX_ATTEMPTS = 4

/**
 * Law 55: null when the action may go at `at`; otherwise the moment it is held to (Monday 06:00 Melbourne), never
 * dropped and never sent late at night.
 */
export function weekendHoldUntil(category: ActionCategory, at: Date, opts: { repliesToInbound: boolean; importantReason: string | null }): Date | null {
  void category
  void at
  void opts
  throw new Error(NOT_BUILT)
}

/** A recurring action under a standing approval: scheduled inside the boundary, awaiting approval outside it. */
export function applyStandingRule(action: OpsAction, rule: StandingRule): OpsAction {
  void action
  void rule
  throw new Error(NOT_BUILT)
}

/** One run of the cron: every due action decided, executed at most once, recorded. */
export async function runDueActions(deps: RunnerDeps): Promise<RunReport> {
  void deps
  throw new Error(NOT_BUILT)
}
