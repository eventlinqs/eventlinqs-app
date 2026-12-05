-- ROLLBACK of 20261206010001_engine_check_relevance_without_city.sql: organiser_page_checks_verdict_check exactly as
-- 20261121010002_outreach_engine_page_check.sql wrote it (lines 28 to 32). No row is touched.
--
-- What it brings back, said plainly: the old check lets a verdict with a missing key through (lessons register row 93),
-- and that is also why it validates any check already resting on the no city form (runs_events with events_seen_on): its
-- third comparison is NULL there, which a CHECK passes. Such checks stay as the history of what the engine read; to stop
-- relying on one, a person stops it (src/lib/outreach/page-checks.ts stopPageCheck: it unticks the contact and holds its
-- waiting letters), never a delete. Roll the code back with it, or the engine goes on writing that form.

begin;

alter table public.organiser_page_checks drop constraint organiser_page_checks_verdict_check;

alter table public.organiser_page_checks add constraint organiser_page_checks_verdict_check check (
  (verdict ->> 'address_on_own_site') = 'true'
  and (verdict ->> 'no_statement_against_messages') = 'true'
  and (verdict ->> 'runs_events_in_its_city') = 'true'
);

commit;
