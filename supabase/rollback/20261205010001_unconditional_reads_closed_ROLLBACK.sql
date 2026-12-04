-- ============================================================
-- 20261205010001_unconditional_reads_closed_ROLLBACK.sql
-- ============================================================
-- Reverse of supabase/migrations/20261205010001_unconditional_reads_closed.sql.
-- Restores the four tables' policies and privileges exactly as they stood on
-- main f28ab9f54 (5 December 2026). Policies and privileges only; no row is
-- touched. Not a migration (the _ROLLBACK suffix and this folder keep it out of
-- db push). To back out ONE table, apply only its block, as a new forward
-- migration through the pipeline (C:\dev\CLAUDE.md law 19: never the dashboard).
-- ============================================================

-- tax_rules
CREATE POLICY "Tax rules are readable by everyone"
  ON public.tax_rules FOR SELECT
  USING (true);
GRANT SELECT ON public.tax_rules TO anon, authenticated;

-- dynamic_pricing_rules
CREATE POLICY "Dynamic pricing rules are viewable by everyone"
  ON public.dynamic_pricing_rules FOR SELECT
  USING (true);
GRANT SELECT ON public.dynamic_pricing_rules TO anon;

-- ticket_price_history
DROP POLICY IF EXISTS "Price history follows its event and tier" ON public.ticket_price_history;
CREATE POLICY "Price history is viewable by everyone"
  ON public.ticket_price_history FOR SELECT
  USING (true);

-- feature_flags
REVOKE SELECT (flag, enabled) ON public.feature_flags FROM anon, authenticated;
GRANT SELECT ON public.feature_flags TO anon, authenticated;

-- email_subscribers
GRANT INSERT, UPDATE ON public.email_subscribers TO anon, authenticated;
CREATE POLICY "anon_can_insert"
  ON public.email_subscribers
  FOR INSERT
  WITH CHECK (true);
