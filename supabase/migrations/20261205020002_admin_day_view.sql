-- ============================================================================
-- THE ADMIN OPERATIONS CALENDAR: its indexes and its two read functions,
-- 5 December 2026
--
-- Founder directive of 5 December 2026, sections 7 and 9: the founder picks a
-- day and sees that day's activity, tab by tab; the admin "must remain
-- responsive as EventLinqs accumulates substantial operational history", with
-- "indexed queries" and without loading "the entire operational history
-- merely to display today's activities".
--
-- Read on production that night (EVIDENCE/EL-5DEC/admin-research/
-- prod-indexes-and-volumes*.txt): the day view filters each record set on its
-- own date column, and these had no index usable by a date range (some only a
-- partial index for one state). Each is a plain btree on a table of at most a
-- few thousand rows today, so it builds in milliseconds. No row changes.
--
-- The two functions answer what would otherwise take one query per day per
-- measure (a month: about 300 counts) or every run row of the day (about
-- 5,500 a day from cron_runs): admin_day_counts gives each Melbourne day's
-- counts for a range of at most 62 days; admin_cron_run_summary gives each
-- scheduled job's runs, failures and newest run between two instants. Both
-- read only, security invoker, executed by the service role alone (the
-- admin's server reads with it); never by anon or authenticated.
-- ROLLBACK: supabase/rollback/20261205020002_admin_day_view_ROLLBACK.sql
-- ============================================================================

create index if not exists social_piece_schedules_go_at on public.social_piece_schedules (go_at);
create index if not exists social_piece_schedules_published_at on public.social_piece_schedules (published_at) where published_at is not null;
create index if not exists social_piece_postings_posted_at on public.social_piece_postings (posted_at);
create index if not exists social_piece_approvals_approved_at on public.social_piece_approvals (approved_at);
create index if not exists outreach_touches_drafted_at on public.outreach_touches (drafted_at);
create index if not exists outreach_replies_received_at on public.outreach_replies (received_at);
create index if not exists events_published_at on public.events (published_at) where published_at is not null;
create index if not exists events_created_at on public.events (created_at);
create index if not exists notifications_sent_at on public.notifications (sent_at) where sent_at is not null;
create index if not exists event_reminder_sends_sent_at on public.event_reminder_sends (sent_at) where sent_at is not null;
create index if not exists marketing_send_sent_at on public.marketing_send (sent_at) where sent_at is not null;
create index if not exists comms_send_approvals_approved_at on public.comms_send_approvals (approved_at);
create index if not exists ops_phase_runs_started_at on public.ops_phase_runs (started_at desc);
create index if not exists health_sentinel_runs_failing on public.health_sentinel_runs (ran_at desc) where not ok;

-- Each Melbourne day's counts, p_first to p_last inclusive, at most 62 days.
create or replace function public.admin_day_counts(p_first date, p_last date)
returns table (
  day date,
  posts_due integer,
  posts_published integer,
  letters_sent integer,
  replies integer,
  events_starting integer,
  events_published integer,
  emails_sent integer,
  runs integer,
  runs_failed integer,
  checks_failed integer,
  phases_failed integer,
  approvals integer
)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_from timestamptz;
  v_to timestamptz;
begin
  if p_first is null or p_last is null or p_last < p_first or p_last - p_first > 62 then
    raise exception 'admin_day_counts: a range of 1 to 63 days, first before last (asked % to %)', p_first, p_last;
  end if;
  v_from := p_first::timestamp at time zone 'Australia/Melbourne';
  v_to := (p_last + 1)::timestamp at time zone 'Australia/Melbourne';
  return query
  with days as (
    select g::date as d from generate_series(p_first::timestamp, p_last::timestamp, interval '1 day') g
  ),
  c as (
    select (s.go_at at time zone 'Australia/Melbourne')::date as d, 'posts_due' as k, count(*) as n
      from public.social_piece_schedules s where s.go_at >= v_from and s.go_at < v_to group by 1
    union all
    select (s.published_at at time zone 'Australia/Melbourne')::date, 'posts_published', count(*)
      from public.social_piece_schedules s where s.published_at >= v_from and s.published_at < v_to group by 1
    union all
    select (t.sent_at at time zone 'Australia/Melbourne')::date, 'letters_sent', count(*)
      from public.outreach_touches t where t.state = 'sent' and t.sent_at >= v_from and t.sent_at < v_to group by 1
    union all
    select (r.received_at at time zone 'Australia/Melbourne')::date, 'replies', count(*)
      from public.outreach_replies r where r.received_at >= v_from and r.received_at < v_to group by 1
    union all
    select (e.start_date at time zone 'Australia/Melbourne')::date, 'events_starting', count(*)
      from public.events e where e.status = 'published' and e.start_date >= v_from and e.start_date < v_to group by 1
    union all
    select (e.published_at at time zone 'Australia/Melbourne')::date, 'events_published', count(*)
      from public.events e where e.published_at >= v_from and e.published_at < v_to group by 1
    union all
    select (x.at at time zone 'Australia/Melbourne')::date, 'emails_sent', sum(x.n)::bigint from (
      select ds.sent_at as at, ds.recipient_count::bigint as n from public.digest_sends ds where ds.sent_at >= v_from and ds.sent_at < v_to
      union all select rs.sent_at, 1 from public.event_reminder_sends rs where rs.sent_at >= v_from and rs.sent_at < v_to
      union all select ms.sent_at, 1 from public.marketing_send ms where ms.sent_at >= v_from and ms.sent_at < v_to
      union all select ca.sent_at, 1 from public.comms_send_approvals ca where ca.sent_at >= v_from and ca.sent_at < v_to
      union all select nt.sent_at, 1 from public.notifications nt where nt.sent_at >= v_from and nt.sent_at < v_to and nt.channel = 'email'
      union all select od.sent_at, 1 from public.organiser_sales_digest_sends od where od.sent_at >= v_from and od.sent_at < v_to
    ) x group by 1
    union all
    select (cr.started_at at time zone 'Australia/Melbourne')::date, 'runs', count(*)
      from public.cron_runs cr where cr.started_at >= v_from and cr.started_at < v_to group by 1
    union all
    select (cr.started_at at time zone 'Australia/Melbourne')::date, 'runs_failed', count(*)
      from public.cron_runs cr where not cr.ok and cr.started_at >= v_from and cr.started_at < v_to group by 1
    union all
    select (h.ran_at at time zone 'Australia/Melbourne')::date, 'checks_failed', count(*)
      from public.health_sentinel_runs h where not h.ok and h.ran_at >= v_from and h.ran_at < v_to group by 1
    union all
    select (p.started_at at time zone 'Australia/Melbourne')::date, 'phases_failed', count(*)
      from public.ops_phase_runs p where p.failed and p.started_at >= v_from and p.started_at < v_to group by 1
    union all
    select (y.at at time zone 'Australia/Melbourne')::date, 'approvals', count(*) from (
      select sa.approved_at as at from public.social_piece_approvals sa where sa.approved_at >= v_from and sa.approved_at < v_to
      union all select ca.approved_at from public.comms_send_approvals ca where ca.approved_at >= v_from and ca.approved_at < v_to
    ) y group by 1
  )
  select days.d,
    coalesce(sum(c.n) filter (where c.k = 'posts_due'), 0)::integer,
    coalesce(sum(c.n) filter (where c.k = 'posts_published'), 0)::integer,
    coalesce(sum(c.n) filter (where c.k = 'letters_sent'), 0)::integer,
    coalesce(sum(c.n) filter (where c.k = 'replies'), 0)::integer,
    coalesce(sum(c.n) filter (where c.k = 'events_starting'), 0)::integer,
    coalesce(sum(c.n) filter (where c.k = 'events_published'), 0)::integer,
    coalesce(sum(c.n) filter (where c.k = 'emails_sent'), 0)::integer,
    coalesce(sum(c.n) filter (where c.k = 'runs'), 0)::integer,
    coalesce(sum(c.n) filter (where c.k = 'runs_failed'), 0)::integer,
    coalesce(sum(c.n) filter (where c.k = 'checks_failed'), 0)::integer,
    coalesce(sum(c.n) filter (where c.k = 'phases_failed'), 0)::integer,
    coalesce(sum(c.n) filter (where c.k = 'approvals'), 0)::integer
  from days left join c on c.d = days.d
  group by days.d
  order by days.d;
end;
$$;

comment on function public.admin_day_counts(date, date) is
  'The admin operations calendar: each Melbourne day''s counts (posts due and published, letters sent, replies, events starting and published, emails sent, job runs and failures, failed checks and phases, approvals) for 1 to 63 days. Service role only.';

-- Each scheduled job's runs between two instants: how many, how many failed, the newest run and whether it succeeded,
-- and the newest success.
create or replace function public.admin_cron_run_summary(p_from timestamptz, p_to timestamptz)
returns table (job text, runs integer, failed integer, last_at timestamptz, last_ok boolean, last_success_at timestamptz)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select r.job,
    count(*)::integer,
    count(*) filter (where not r.ok)::integer,
    max(r.started_at),
    (array_agg(r.ok order by r.started_at desc))[1],
    max(r.started_at) filter (where r.ok)
  from public.cron_runs r
  where r.started_at >= p_from and r.started_at < p_to
  group by r.job
  order by r.job;
$$;

comment on function public.admin_cron_run_summary(timestamptz, timestamptz) is
  'Each scheduled job''s runs between two instants from cron_runs: runs, failures, newest run, whether it succeeded, newest success. Service role only.';

revoke all on function public.admin_day_counts(date, date) from public, anon, authenticated;
revoke all on function public.admin_cron_run_summary(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_day_counts(date, date) to service_role;
grant execute on function public.admin_cron_run_summary(timestamptz, timestamptz) to service_role;
