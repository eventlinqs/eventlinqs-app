-- ============================================================
-- 20261205020002_admin_day_view_ROLLBACK.sql
-- ============================================================
-- Reverse of supabase/migrations/20261205020002_admin_day_view.sql. Before
-- applying, take /admin/calendar and the automation job pages out of the
-- release (they call the two functions; without them they say "not read").
-- Indexes and functions only: no row is touched. Not a migration.
-- ============================================================
drop function if exists public.admin_cron_run_summary(timestamptz, timestamptz);
drop function if exists public.admin_day_counts(date, date);
drop index if exists public.health_sentinel_runs_failing;
drop index if exists public.ops_phase_runs_started_at;
drop index if exists public.comms_send_approvals_approved_at;
drop index if exists public.marketing_send_sent_at;
drop index if exists public.event_reminder_sends_sent_at;
drop index if exists public.notifications_sent_at;
drop index if exists public.events_created_at;
drop index if exists public.events_published_at;
drop index if exists public.outreach_replies_received_at;
drop index if exists public.outreach_touches_drafted_at;
drop index if exists public.social_piece_approvals_approved_at;
drop index if exists public.social_piece_postings_posted_at;
drop index if exists public.social_piece_schedules_published_at;
drop index if exists public.social_piece_schedules_go_at;
