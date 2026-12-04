-- ============================================================================
-- UNCONDITIONAL READS CLOSED, 5 December 2026
--
-- THE FINDING. On 3 December 2026 a catalogue read of production
-- (EVIDENCE/SECURITY-3DEC/prod-roles-read.md) found fifteen public tables
-- readable by anyone through a policy written USING (true). On 5 December 2026
-- production was probed with the public anon key, the key every page's source
-- carries (EVIDENCE/EL-5DEC/security/prod-before-*.txt): tax_rules 6 rows,
-- ticket_price_history 23 rows across every event, feature_flags 21 rows with
-- each flag's internal description and the user id that last changed it.
--
-- DECIDED TABLE BY TABLE. Twelve are reference data a public page renders and
-- stay public, each named with its reason in PUBLIC_REFERENCE
-- (scripts/security/rls-exposure-scan.mjs). Four change here, and the open
-- insert on email_subscribers closes at the end:
--
--   tax_rules              No page or function reads it with a visitor's key
--                          (git grep, 5 Dec). Closed to anon and authenticated;
--                          the service role keeps it.
--   dynamic_pricing_rules  Read only by the organiser's own pricing screen
--                          through "Org members can manage dynamic pricing
--                          rules"; the buyer's price comes from
--                          get_current_tier_price, SECURITY DEFINER. The public
--                          read is dropped and anon loses SELECT.
--   ticket_price_history   The public event page reads it with the anon client
--                          for a published event. The read now follows the
--                          event's own visibility and, while the tier lives, the
--                          tier's: a draft's or a hidden tier's price moves are
--                          no longer public.
--   feature_flags          Cached public pages read whether a flag is on through
--                          the anon client (src/lib/flags/broadcast.ts,
--                          src/lib/flags.ts select flag and enabled only). Rows
--                          stay readable; the columns narrow to flag and enabled,
--                          so the description and who changed it are not public.
--
-- NO ROW CHANGES. Policies and privileges only; nothing is deleted or rewritten.
-- ROLLBACK: supabase/rollback/20261205010001_unconditional_reads_closed_ROLLBACK.sql
-- REVERSAL CONDITION: a public page that read one of these four through the
-- anon key and now renders without it (an empty price history on a published
-- event's page, a flag reading its default on a cached page) is the signal; the
-- rollback restores the old policy for that table alone.
-- ============================================================================

-- tax_rules: service role only.
DROP POLICY IF EXISTS "Tax rules are readable by everyone" ON public.tax_rules;
REVOKE SELECT ON public.tax_rules FROM anon, authenticated;

-- dynamic_pricing_rules: the organiser's own policy stays; the public read goes.
DROP POLICY IF EXISTS "Dynamic pricing rules are viewable by everyone" ON public.dynamic_pricing_rules;
REVOKE SELECT ON public.dynamic_pricing_rules FROM anon;

-- ticket_price_history: readable when the caller can read the event, and the
-- tier while it still exists. Row security of events and ticket_tiers applies
-- inside the policy for the calling role, so anon sees exactly the published
-- events and visible tiers the event page shows, and an organiser sees its own.
DROP POLICY IF EXISTS "Price history is viewable by everyone" ON public.ticket_price_history;
DROP POLICY IF EXISTS "Price history follows its event and tier" ON public.ticket_price_history;
CREATE POLICY "Price history follows its event and tier"
  ON public.ticket_price_history FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (SELECT 1 FROM public.events e WHERE e.id = ticket_price_history.event_id)
    AND (
      ticket_price_history.ticket_tier_id IS NULL
      OR EXISTS (SELECT 1 FROM public.ticket_tiers t WHERE t.id = ticket_price_history.ticket_tier_id)
    )
  );

-- feature_flags: a visitor may learn whether a flag is on, nothing more.
REVOKE SELECT ON public.feature_flags FROM anon, authenticated;
GRANT SELECT (flag, enabled) ON public.feature_flags TO anon, authenticated;

-- email_subscribers: the same finding's second line. "anon_can_insert" (WITH
-- CHECK (true), 20260509000001) let anyone holding the anon key write any row
-- straight through the Data API, past every rate limit and honeypot, with
-- confirmed and confirmed_at forged (proved on TEST 5 Dec 2026: an anonymous
-- insert with confirmed true was accepted, then removed). Every live subscribe
-- path writes through the service role (src/lib/consent/record.ts, the
-- newsletter route); the one anon writer, src/app/actions/email-subscribe.ts,
-- belongs to a panel no page renders and moves to the service role in the same
-- change. Writes from anon and authenticated end here.
DROP POLICY IF EXISTS "anon_can_insert" ON public.email_subscribers;
REVOKE INSERT, UPDATE ON public.email_subscribers FROM anon, authenticated;
