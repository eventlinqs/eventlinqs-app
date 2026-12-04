-- ============================================================
-- 20261205020001_cron_runs_ROLLBACK.sql
-- ============================================================
-- Reverse of supabase/migrations/20261205020001_cron_runs.sql. Before applying,
-- remove withCronRun from the cron routes (or the inserts log "not recorded"
-- and change nothing else: the wrapper never fails a job on a failed write).
-- The table holds only run records (job names, times, statuses); copy it to
-- migration_backups first if its history is wanted. Not a migration.
-- ============================================================
drop table if exists public.cron_runs;
