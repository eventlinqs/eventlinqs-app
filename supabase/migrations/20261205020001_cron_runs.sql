-- ============================================================================
-- CRON RUNS: every scheduled job's own record, 5 December 2026
--
-- Founder directive of 5 December 2026, sections 10, 18, 19 and 20: the daily
-- report must come from execution evidence, cover every workflow and never
-- report success without it. Read on production that morning
-- (EVIDENCE/EL-5DEC/state): of the 34 jobs vercel.json schedules, 6 recorded a
-- run and 28 recorded nothing. One row per run, written by withCronRun
-- (src/lib/ops/cron-run.ts) around every scheduled route.
--
-- Append only, written and read by the service role alone (the 21 October 2026
-- grant rule: revoke all, then grant exactly what the policies serve). No row
-- holds a person's details: the job's name, its times, its HTTP status and the
-- first 500 characters of its own answer.
-- ROLLBACK: supabase/rollback/20261205020001_cron_runs_ROLLBACK.sql
-- ============================================================================

create table if not exists public.cron_runs (
  id uuid primary key default gen_random_uuid(),
  job text not null check (length(btrim(job)) between 2 and 80),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  http_status integer not null check (http_status between 100 and 599),
  ok boolean not null,
  summary text not null check (length(summary) between 1 and 500),
  created_at timestamptz not null default now(),
  constraint cron_runs_ends_after_start check (ended_at >= started_at)
);

create index if not exists cron_runs_job_started on public.cron_runs (job, started_at desc);
create index if not exists cron_runs_started on public.cron_runs (started_at desc);

comment on table public.cron_runs is
  'One row per run of a scheduled job (vercel.json crons), written by withCronRun (src/lib/ops/cron-run.ts): job, start, end, HTTP status, ok, the first 500 characters of its answer. Read by the daily operational checklist. Append only; service role only.';

alter table public.cron_runs enable row level security;
revoke all on public.cron_runs from anon, authenticated, service_role;
grant select, insert on public.cron_runs to service_role;
