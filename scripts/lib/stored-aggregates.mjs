/**
 * EVERY COLUMN THAT STORES A COUNT OR A TOTAL OF ROWS IN ANOTHER TABLE.
 *
 * ============================================================================
 * THE CONTRACT (founder ruling, 25 August 2026)
 * ============================================================================
 *
 *   "Any column that stores a count or a total of rows in another table must
 *    either be maintained by a database trigger or not exist. Enumerate every
 *    such column, state for each whether it is trigger-maintained,
 *    application-maintained or unmaintained, and fix what can be fixed now."
 *
 * This file is that enumeration, and it is the SINGLE SOURCE for three things
 * that used to be three opinions:
 *
 *   1. scripts/guards/maintained-aggregates.mjs fails the build when a column is
 *      incremented in place and has no entry here.
 *   2. scripts/verify/aggregate-reconcile.mjs and /api/cron/aggregate-reconcile
 *      both read public.stored_aggregate_drift (migration 20260825000004) and
 *      report every disagreement, with the prose below attached to it.
 *   3. Anybody reading it learns what maintains each figure without grepping.
 *
 * ============================================================================
 * WHY A RECOMPUTE BEATS AN INCREMENT, EVERY TIME
 * ============================================================================
 *
 * An increment has to be correct on EVERY path that changes the underlying
 * rows, forever, including paths nobody thought of. A recompute has to be
 * correct once. `events.is_free` is the proof: its trigger fires on INSERT,
 * UPDATE and DELETE of ticket_tiers and recomputes from the whole set, and the
 * drift drive of 25 August 2026 found it following in both directions while six
 * increment-maintained figures did not.
 *
 * ============================================================================
 * THE FIELDS
 * ============================================================================
 *
 *   column        `table.column`, exactly as the guard's detector reports it.
 *   summarises    the table whose rows it claims to total, or null when it does
 *                 not summarise rows at all.
 *   maintenance   'trigger' | 'application' | 'unmaintained' | 'not-in-class'
 *   maintainedBy  prose naming the mechanism, so a reader can go and read it.
 *   reconciled    true when public.stored_aggregate_drift carries a branch for
 *                 it, so the recurring reconciliation can recount it. The
 *                 recount SQL lives in that VIEW, once, because it has two
 *                 callers on two transports (a direct-Postgres script and a
 *                 PostgREST cron) and writing it twice is the shape this whole
 *                 pass exists to remove.
 *   caveat        anything that makes the recount approximate, stated so a
 *                 disagreement is not read as a defect when it is a definition.
 *   decision      a dated ruling, where one exists.
 */

export const STORED_AGGREGATES = [
  /* ------------------------------------------------------------------ *
   * TRIGGER-MAINTAINED. The standard the rest are measured against.
   * ------------------------------------------------------------------ */
  {
    column: 'events.is_free',
    summarises: 'public.ticket_tiers',
    maintenance: 'trigger',
    maintainedBy:
      'trg_update_event_is_free, AFTER INSERT OR DELETE OR UPDATE on ticket_tiers, RECOMPUTES from the whole tier set (migration 20260101000001). trg_walk_in_event_is_free, BEFORE INSERT OR UPDATE on events, sets it true for a walk-in event, which never holds a tier (migration 20261021000020).',
    reconciled: true,
    caveat:
      'An event that has NEVER had a tier touched has never fired the trigger, so it keeps the INSERT default rather than the recomputed value. The recount and the trigger share one definition, COALESCE(MAX(price),0)=0, which is true over an empty tier set, so a tier-less event reads as disagreeing. Found by the first reconciliation run on 25 August 2026: 1 of 117 events on TEST. Whether "no tiers at all" should mean free is a product question and is NOT answered by silently changing the definition here. It IS answered for one case: a walk-in event (WI1, entry_mode walk_in) is free by definition, and the recount in stored_aggregate_drift says so since 20261021000020. A tierless TICKETED event still reads as disagreeing, as before.',
    decision: null,
  },
  {
    column: 'event_addons.sold_count',
    summarises: 'public.order_items',
    maintenance: 'trigger',
    maintainedBy:
      'trg_recompute_addon_sold_count on order_items and trg_recompute_addon_sold_counts_for_order on orders, both RECOMPUTE from confirmed order items (migration 20260825000001).',
    reconciled: true,
    caveat: null,
    decision:
      'Was written by NOTHING before 25 August 2026, while the checkout capped an addon at total_capacity minus it. A capped addon could be sold without limit.',
  },
  {
    column: 'organisations.total_event_count',
    summarises: 'public.events',
    maintenance: 'trigger',
    maintainedBy:
      'trg_recompute_org_event_count on events, AFTER INSERT OR DELETE OR UPDATE OF organisation_id, RECOMPUTES count(*) (migration 20260825000003).',
    reconciled: true,
    caveat: null,
    decision:
      'Until 25 August 2026 this was incremented by connect-ledger on the first confirmed order for an event and decremented by NOTHING, anywhere. The production purge deleted 46 events and the counter kept counting them. The increment is removed and a recompute trigger replaces it; the meaning changes from "events that ever sold" to "events", which is what the column name says and what nothing was reading anyway.',
  },

  /* ------------------------------------------------------------------ *
   * TRIGGER ON THE RELEASE PATH, DB FUNCTION ON THE ACQUIRE PATH.
   * ------------------------------------------------------------------ */
  {
    column: 'discount_codes.reserved_uses',
    summarises: 'public.discount_code_claims',
    maintenance: 'application',
    maintainedBy:
      'claim_discount_use increments it under the discount row lock; release_discount_claim and convert_discount_claim each decrement it, and BOTH are gated on a DELETE ... RETURNING from discount_code_claims so a release with nothing held is a no-op; release_expired_discount_claims sweeps holds whose reservation is no longer active, called by the reservation-expire cron beside release_expired_seat_reservations (migration 20260829000003).',
    reconciled: true,
    caveat:
      'It is derivable exactly: reserved_uses must equal the number of discount_code_claims rows for that code. The claims table is the source and the counter is the cache, so a drift is always the counter being wrong, never the table.',
    decision:
      'Added 29 August 2026 to close a money hole that 20260829000001 did not: current_uses only moves after an order is CONFIRMED, so two buyers who both read it as available were both GRANTED the discount and only one advanced the counter. The counter was bounded; the money was not, and for guests it was unbounded entirely because there is no user_id to count against. reserved_uses makes the cap current_uses + reserved_uses, which is the same sold_count + reserved_count shape the seat inventory already uses, so the hold refuses the next buyer BEFORE anybody has paid. Driven by scripts/verify/discount-claim-drive.mjs: eight simultaneous buyers at one remaining use, one winner.',
  },
  {
    column: 'ticket_tiers.reserved_count',
    summarises: 'public.reservations',
    maintenance: 'application',
    maintainedBy:
      'create_reservation increments it under a row lock; on_reservation_released, AFTER UPDATE OR DELETE on reservations, returns it (migration 20260825000001); the expire sweeper returns it on the expired path.',
    reconciled: true,
    caveat:
      'The acquire path is the capacity check that stops two buyers taking one seat, so it is a row-locked decision rather than a recompute. Rewriting it is the oversell path and belongs in its own pass.',
    decision:
      'The DELETE path drifted until 25 August 2026: the trigger was AFTER UPDATE only, so a deleted active reservation held its seats forever.',
  },

  /* ------------------------------------------------------------------ *
   * ACCEPTED AS THEY ARE, BY FOUNDER RULING, 25 AUGUST 2026.
   * Reconciled anyway, so a drift is visible while it is unfixed.
   * The ruling and the evidence: docs/perf/ACCEPTED-STORED-DRIFTS-2026-08-25.md
   * ------------------------------------------------------------------ */
  {
    column: 'ticket_tiers.sold_count',
    summarises: 'public.tickets',
    maintenance: 'application',
    maintainedBy: 'confirm_order increments under a row lock; reconcile_refund decrements.',
    reconciled: true,
    caveat:
      'For a RESERVED-SEATING event the truth lives in public.seats, not in tickets, so a disagreement on a seated tier may be a definition rather than a defect. Seeded demo tiers also carry a sold_count with no tickets behind it by construction.',
    decision:
      'FOUNDER RULING 25 August 2026: stays as it is. It is the oversell figure, held under a row lock, and rewriting how it is maintained belongs in its own pass rather than in an audit. Reconciled here so a drift is visible while it is unfixed.',
  },
  {
    column: 'discount_codes.current_uses',
    summarises: 'public.discount_code_usages',
    maintenance: 'application',
    maintainedBy: 'confirm_order increments it. NOTHING decrements it, anywhere.',
    reconciled: true,
    caveat: null,
    decision:
      'FOUNDER RULING 25 August 2026: stays as it is. When a discount is consumed is a checkout decision, not a cleanup. Driven 25 August 2026: deleting the order that consumed a code left current_uses at 1 against a truth of 0, so a code capped at 3 read 2 uses left when 3 were left. Reconciled here so that is visible.',
  },

  /* ------------------------------------------------------------------ *
   * DEFERRED, WITH THE REASON. Each needs a money-path function edited,
   * which is the same class the founder deferred for sold_count.
   * ------------------------------------------------------------------ */
  {
    column: 'organisations.total_volume_cents',
    summarises: 'public.orders',
    maintenance: 'application',
    maintainedBy:
      'recordOrderConfirmedLedger increments; reconcile_refund decrements by the refunded amount less processing.',
    reconciled: true,
    caveat:
      'A PARTIAL refund reduces the stored figure and leaves the order confirmed at its original total, so the recount is deliberately the gross of confirmed orders and will read higher than the stored value wherever a partial refund has happened. That is a definition difference, not drift; a whole-number gap on an organisation with no refunds is drift.',
    decision:
      'DEFERRED 25 August 2026. Converting it to a recompute changes its meaning on partial refunds and requires editing reconcile_refund, a live money-path function. Nothing reads it: every occurrence in src/ and in the migrations is a write or a CHECK constraint, and since 25 August 2026 src/lib/admin/organisers.ts counts the rows instead of rendering it.',
  },
  {
    column: 'organisations.hold_amount_cents',
    summarises: 'public.payout_holds',
    maintenance: 'application',
    maintainedBy:
      'recordOrderConfirmedLedger increments; reconcile_refund, the event-disbursement function and the chargeback function each adjust it.',
    reconciled: true,
    caveat:
      'The recount is unreleased reserve holds. A hold released by a path that clears released_at differently would read as a gap.',
    decision:
      'DEFERRED 25 August 2026. Four separate money-path writers, three of them SQL functions on the payout path. Nothing reads it: every occurrence is a write or a CHECK. Driven 25 August 2026: deleting the payout_hold rows it totals left it at 5000 against a truth of 0.',
  },

  /* ------------------------------------------------------------------ *
   * NOT IN THE CLASS. Listed rather than omitted, because a silently
   * excluded column is how an enumeration stops being one.
   * ------------------------------------------------------------------ */
  {
    column: 'roundup_approvals.event_count',
    summarises: null,
    maintenance: 'not-in-class',
    maintainedBy: 'approveRoundup (src/lib/broadcast/roundup.ts) writes it once, with the approval row, and nothing updates it after.',
    reconciled: false,
    caveat: null,
    decision:
      'NOT A SUMMARY OF ROWS. It records how many listings the edition carried at the moment an admin approved it, so the approval says what was approved. Listings published later belong to the next week, and the live count is read from events whenever the edition is drafted again; nothing reads this column as a current count.',
  },
  {
    column: 'tickets.scan_count',
    summarises: null,
    maintenance: 'not-in-class',
    maintainedBy: 'scan_ticket increments it in the same transaction as the ticket_scans audit row.',
    reconciled: false,
    caveat: null,
    decision:
      'NOT A SUMMARY OF ROWS. ticket_scans logs EVERY attempt including failures and not-founds; scan_count counts successful admits only. They answer different questions and neither is a copy of the other.',
  },
  {
    column: 'listing_claims.attempts',
    summarises: null,
    maintenance: 'not-in-class',
    maintainedBy: "listing_claim_check increments it, under the claim row's lock, on each wrong code (20261027150001_listing_claims.sql), and moves the claim to locked at the fifth.",
    reconciled: false,
    caveat: null,
    decision:
      "NOT A SUMMARY OF ROWS (27 October 2026, train/el-final). It counts the wrong codes tried against one claim, the five tries before it locks (the project manager's 21:51 (C)); no table holds the tries one per row, and nothing reads it as a total.",
  },
  {
    column: 'ops_actions.attempts',
    summarises: null,
    maintenance: 'not-in-class',
    maintainedBy:
      "the runner writes it when an action is sent or fails (src/lib/ops/actions/core.ts, attemptsSoFar + 1), and claim_ops_action increments it in place, under the row's own update, when it takes over a lease that lapsed with no outcome recorded (20261205130003_a_lapsed_lease_is_recovered.sql); the column's check holds it between 0 and 10 and the claim refuses at 10.",
    reconciled: false,
    caveat: null,
    decision:
      "NOT A SUMMARY OF ROWS (5 December 2026, the action ledger). It counts the tries made at one action, so a run stopped mid action counts as a try and the runner stops at MAX_ATTEMPTS with one alert; ops_action_events records what happened, but a lapsed lease leaves no event (that is the failure it counts), so no table holds the tries one per row, and nothing reads it as a total.",
  },
  {
    column: 'api_v1_attendees.scan_count',
    summarises: null,
    maintenance: 'not-in-class',
    maintainedBy:
      'Nothing maintains it, because it is not a stored column. api_v1_attendees is a VIEW (migration 20260918000020) and this is tickets.scan_count read straight through, so the verdict above for tickets.scan_count is the verdict here.',
    reconciled: false,
    caveat: null,
    decision:
      'API1 added the view and the enumeration correctly noticed a new object with a column called scan_count. A view column cannot drift from the column it selects, so there is nothing separate to maintain or reconcile; what would be a real defect is the view growing a column that is a stored count of its own, and that would arrive here as a new entry rather than under this one.',
  },
  {
    column: 'tier_access_codes.current_uses',
    summarises: null,
    maintenance: 'application',
    maintainedBy:
      'redeem_tier_access_codes increments it under a row lock, and refuses a code that has reached max_uses (migration 20260825000003).',
    reconciled: false,
    caveat:
      'There is no usages table for access codes, so there are no rows to recount against. It counts redemption EVENTS, which is why it is application-maintained rather than a recompute.',
    decision:
      'Found by the enumeration of 25 August 2026 rather than by anyone hitting it. NOTHING wrote this column: not a trigger, not a function, not a line of TypeScript. validateAccessCode refused a code when current_uses >= max_uses, so an organiser who capped a code at 50 had a code redeemable without limit. Fixed the same day.',
  },
  {
    column: 'organisations.founding_bonus_months',
    summarises: null,
    maintenance: 'not-in-class',
    maintainedBy: 'src/lib/founding/invites.ts, on a referral being accepted.',
    reconciled: false,
    caveat: null,
    decision:
      'NOT A SUMMARY OF ROWS. It is an AWARD: months granted to an organiser for a referral. There is no set of rows it claims to total, so there is nothing it can disagree with. Registered so the guard can say that out loud rather than fall silent on it.',
  },
  {
    column: 'payout_holds.amount_cents',
    summarises: null,
    maintenance: 'not-in-class',
    maintainedBy: 'reconcile_refund reduces the hold proportionally on a partial refund.',
    reconciled: false,
    caveat: null,
    decision:
      "NOT A SUMMARY OF ROWS. It is the hold row's OWN balance, not a total over other rows. organisations.hold_amount_cents is the figure that totals these, and that one IS reconciled above and does drift.",
  },
  {
    column: 'audience_members.order_count',
    summarises: 'public.orders where status = confirmed, for this buyer',
    maintenance: 'trigger',
    maintainedBy:
      'public.refresh_audience_member, called by trg_audience_on_order_confirmed on public.orders, by trg_audience_on_consent_event on public.consent_events and by trg_audience_on_suppression_event on public.suppression_events (close-out GA1 v3: the ledger drives it, and the older trigger on public.marketing_consents now fires from the projection rather than from application code).',
    reconciled: true,
    caveat: null,
    decision:
      'RECOMPUTED FROM SCRATCH ON EVERY REFRESH, never incremented. Close-out GA1 chose a full recount over a delta precisely to stay out of this class: there is no += anywhere, so there is no way for it to drift, and a missed trigger costs one stale row rather than a permanently wrong number. The same call recomputes lifetime_spend_cents, first_order_at and last_order_at from the same read, so the four can never disagree with each other either.',
  },
  {
    column: 'marketing_match_run.returned_count',
    summarises: 'public.marketing_match_score rows belonging to this run',
    maintenance: 'application',
    maintainedBy:
      'src/lib/matching/run.ts, in one UPDATE at the end of the run that writes the length of the list it just inserted.',
    reconciled: true,
    caveat: null,
    decision:
      'A RUN IS IMMUTABLE ONCE FINISHED, which is what takes this out of the drift class. The score rows for a run are inserted once, in one statement, and nothing on the platform adds to or removes from a finished run: there is no += anywhere and no second writer. The count is written from the array that was inserted rather than incremented per row, so the only way it can disagree with the rows is if the insert failed, and that path returns an error and leaves returned_count at its zero default rather than claiming a number. audience_considered and suppressed_by_reason on the same row are the same shape for the same reason.',
  },
  {
    column: 'digest_sends.event_count',
    summarises: null,
    maintenance: 'not-in-class',
    maintainedBy: 'written once, by the send that created the row.',
    reconciled: false,
    caveat: null,
    decision:
      'A HISTORICAL RECORD of what one send contained, not a live aggregate. It is supposed to keep saying what was true at send time even after the events change.',
  },
  {
    column: 'digest_sends.recipient_count',
    summarises: null,
    maintenance: 'application',
    maintainedBy:
      'src/app/api/cron/weekly-digest/route.ts, written as a SUM of what previous invocations wrote plus what this one wrote.',
    reconciled: false,
    caveat:
      'It stopped being a write-once log row on 20 September 2026 and this entry said otherwise until then. It is now the RESUME POINT: the next invocation of an unfinished period starts at this number, so a value that is too high steps over real people and one that is too low writes to them twice. It counts sends that SUCCEEDED, never the window that was planned, because one address failing must not close the period over the top of everybody after it.',
    decision:
      'APPLICATION MAINTAINED AND DELIBERATELY NOT RECONCILED AGAINST A ROW COUNT, because there is no per-recipient row to reconcile against: the platform does not store who received a marketing email, only how many did. The thing that can be checked is the invariant beside it, and the database checks it: `digest_sends_sent_within_audience` refuses any row whose recipient_count exceeds audience_count, so the resume point can never point past the end of the audience it is an offset into.',
  },
  {
    column: 'digest_sends.audience_count',
    summarises: null,
    maintenance: 'application',
    maintainedBy:
      'src/app/api/cron/weekly-digest/route.ts, written from the length of the lawful audience each invocation resolves.',
    reconciled: false,
    caveat:
      'It is re-resolved on every invocation rather than frozen at the first, so a city whose audience changes mid-week records the LAST resolution. That is the honest number for judging whether the period finished, which is the only thing it is read for.',
    decision:
      'NOT A LIVE AGGREGATE OF A TABLE, and not reconcilable against one: the audience is whoever survives the consent merge, the suppression list and the ledger resolver at the moment of asking, and no table holds that set. It exists because `recipient_count` alone could not tell "we wrote to everybody" from "we stopped at the cap", which is exactly what let a city of nine hundred be recorded as sent after five hundred emails (close-out LB-DIGESTWHOLE). The pair is judged by `completed_at`, not by arithmetic anybody re-runs.',
  },
  {
    column: 'organiser_sales_digest_sends.sale_count',
    summarises: null,
    maintenance: 'not-in-class',
    maintainedBy: 'written once, by the digest send that created the row.',
    reconciled: false,
    caveat: null,
    decision:
      'A HISTORICAL RECORD of what one daily digest told an organiser, not a live aggregate. It is supposed to keep saying what the message claimed even after the orders it counted are refunded, because the point of keeping it is to reconcile the message against the orders later. Same class as digest_sends.event_count (close-out MONEY FIX B4).',
  },
  {
    column: 'organiser_sales_digest_sends.gross_cents',
    summarises: null,
    maintenance: 'not-in-class',
    maintainedBy: 'written once, by the digest send that created the row.',
    reconciled: false,
    caveat: null,
    decision: 'Same as organiser_sales_digest_sends.sale_count: what one message said, on the day it said it.',
  },
  {
    column: 'discount_codes.max_uses',
    summarises: null,
    maintenance: 'not-in-class',
    maintainedBy: 'set by the organiser.',
    reconciled: false,
    caveat: null,
    decision: 'A LIMIT the organiser chooses, not a count of anything.',
  },
  {
    column: 'tier_access_codes.max_uses',
    summarises: null,
    maintenance: 'not-in-class',
    maintainedBy: 'set by the organiser.',
    reconciled: false,
    caveat: null,
    decision: 'A LIMIT the organiser chooses, not a count of anything.',
  },
]

/** Columns the guard must find an entry for when it sees an in-place increment. */
export const REGISTERED_COLUMNS = new Set(STORED_AGGREGATES.map(a => a.column))

/** Everything public.stored_aggregate_drift carries a branch for. */
export const RECONCILABLE = STORED_AGGREGATES.filter(a => a.reconciled)

/** A one-line verdict per column, for any reporter that wants it. */
export function verdictLines() {
  return STORED_AGGREGATES.map(
    a => `${a.maintenance.toUpperCase().padEnd(13)} ${a.column.padEnd(38)} ${a.summarises ?? '(summarises nothing)'}`,
  )
}
