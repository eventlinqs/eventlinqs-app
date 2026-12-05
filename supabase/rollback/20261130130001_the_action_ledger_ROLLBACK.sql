-- ============================================================
-- 20261130130001_the_action_ledger_ROLLBACK.sql
-- ============================================================
-- Reverse of supabase/migrations/20261130130001_the_action_ledger.sql. Run ONLY if
-- the forward apply fails or must be backed out. Not a migration.
--
-- Before applying: take the action ledger's step out of the every minute
-- platform-notify run (revert the commit that added it), so nothing claims a row
-- while the tables go. The tables hold the record of every approved action and
-- its state changes: copy ops_actions and ops_action_events to migration_backups
-- first, so the record is kept (never deleted).
--
-- Order: the events reference the actions, the actions reference the standing
-- rules; each table drops its own triggers and its identity sequence with it, and
-- the functions go after the tables that call them.
-- ============================================================
drop table if exists public.ops_action_events;
drop table if exists public.ops_actions;
drop table if exists public.ops_standing_rules;
drop function if exists public.claim_ops_action(uuid, integer);
drop function if exists public.ops_actions_record();
drop function if exists public.ops_actions_guard();
delete from public.feature_flags where flag = 'ops_actions_paused';
