/**
 * AN OBJECTION STOPS ITS PENDING ACTION (Lawal's command of 5 December 2026, 10:14, section 8: "An explicit founder
 * objection must prevent the relevant pending action. Recheck the latest authority and cancellation state immediately
 * before external execution. ... Do not allow a cancelled or rejected pending publication to proceed because an earlier
 * job was already queued"). Until then a rejection of an approved version was a line in its history only: the scheduler
 * (store.ts scheduleApprovedPieces) gave the approval its moments, the publishing run (publishDuePieces) posted it, and the
 * admin still showed the piece approved, since its state put an approval before a rejection; the page offered Reject on
 * an approved piece and answered "It will not post" (lessons register row 43).
 *
 * A rejection stands against an approval when it is of the approved version or a later one and was decided at or after
 * the approval; an approval given after a rejection stands. Times are compared as instants, never as text, since the
 * database and the client spell them differently. Pure.
 */
export type ApprovalAt = { readonly revision: number; readonly approvedAt: string }
export type DecisionAt = { readonly revision: number; readonly decision: string; readonly reason: string | null; readonly at: string }

const instant = (t: string): number => {
  // The client reads '2026-12-04T21:00:00.5+00:00'; the database's own text is '2026-12-04 21:00:00.5+00'.
  const n = Date.parse(t.trim().replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'))
  if (Number.isNaN(n)) throw new Error(`not a time: ${t}`)
  return n
}

/** The newest rejection that stands against this approval, or null. */
export function objectionTo(approval: ApprovalAt, decisions: readonly DecisionAt[]): DecisionAt | null {
  const from = instant(approval.approvedAt)
  const against = decisions.filter((d) => d.decision === 'rejected' && d.revision >= approval.revision && instant(d.at) >= from)
  return against.sort((a, b) => instant(b.at) - instant(a.at))[0] ?? null
}

/** The reason a pending publication is withdrawn, in plain words, for its schedule row and the admin. */
export function objectionWords(d: DecisionAt): string {
  const said = d.reason?.trim() ? `: "${d.reason.trim().slice(0, 200)}"` : ''
  return `Withdrawn: rejected by a person at ${new Date(instant(d.at)).toISOString().slice(0, 16).replace('T', ' ')} UTC${said}. An objection stops its pending publication; edit or regenerate it to bring it back.`
}

/** A version is approved only while its newest approval has no rejection standing against it. */
export function approvalStands(revision: number, approvals: readonly ApprovalAt[], decisions: readonly DecisionAt[]): boolean {
  const newest = approvals.filter((a) => a.revision === revision).sort((a, b) => instant(b.approvedAt) - instant(a.approvedAt))[0]
  return newest !== undefined && objectionTo(newest, decisions) === null
}
