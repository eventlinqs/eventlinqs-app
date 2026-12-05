-- ============================================================
-- 20261205120001_business_inbox_ROLLBACK.sql
-- ============================================================
-- Reverse of supabase/migrations/20261205120001_business_inbox.sql. Before
-- applying, take the business inbox out of the code (the inbox run's
-- classBusinessMail and sendFounderNotices, the today queue's deadlines source,
-- the day view's deadlines row, /admin/accounts), or those reads fail and are
-- named as faults. The columns hold each message's class, deadline and the
-- times of the notices sent to Lawal; copy them to migration_backups first if
-- their history is wanted (the notices themselves stay in Resend's log).
-- The record of requests (platform_requests) is dropped last of all, after
-- the code that writes and reads it is out; copy it to migration_backups
-- first if its history is wanted.
-- Not a migration.
-- ============================================================
drop index if exists public.outreach_message_mailboxes_open_deadline;

revoke update (
  inbox_class, inbox_from, inbox_why, deadline_at, deadline_stated, only_lawal, step, sender_verified, web_link,
  classed_at, founder_told_at, founder_reminded_at, founder_missed_at, handled_at, handled_by
) on public.outreach_message_mailboxes from service_role;

alter table public.outreach_message_mailboxes
  drop column if exists handled_by,
  drop column if exists handled_at,
  drop column if exists founder_missed_at,
  drop column if exists founder_reminded_at,
  drop column if exists founder_told_at,
  drop column if exists classed_at,
  drop column if exists web_link,
  drop column if exists sender_verified,
  drop column if exists step,
  drop column if exists only_lawal,
  drop column if exists deadline_stated,
  drop column if exists deadline_at,
  drop column if exists inbox_why,
  drop column if exists inbox_from,
  drop column if exists inbox_class;

alter table public.growth_tasks drop column if exists due_at;

drop index if exists public.platform_requests_recent;
drop table if exists public.platform_requests;
