-- ROW 90: THE ENGINE'S THIRD CONDITION WITHOUT A CITY (Lawal, 5 December 2026, 23:55, through the PM's 00:00 of 6 December
-- (1): "an optional field missing changes the letter or its timing ... and never refuses it", city named optional).
--
-- Spam Act 2003 Schedule 2 clause 4, as 20261121010002 records the engine's check: the address on the organiser's own
-- site, no statement against messages on its page, and the letter relevant to them: until now only as "the organiser
-- runs events in its city" (runs_events_in_its_city), true only when a road placed it in one of the four guide cities.
-- An organiser no road placed could never be checked by the engine, so a letter to it never left held: on 5 December
-- eight organisers with addresses on their own sites waited for Monday that way, each found on an events page outside
-- EventLinqs (EVIDENCE/EL-5DEC/acquisition/nocity-roads-out.txt).
--
-- Now the third condition is met one of two ways, each with its evidence in the verdict: runs_events_in_its_city true (a
-- guide city by a road, as before), or runs_events true with events_seen_on, the https page the organiser was found
-- running events on (no city on record; src/lib/outreach/basis-pool.ts engineCheck). The first two conditions are
-- unchanged.
--
-- A MISSING KEY IS NOW REFUSED. 20261121010002 wrote each condition as (verdict ->> 'key') = 'true'; a verdict without the
-- key makes that NULL, and a CHECK passes a NULL ("a check constraint is satisfied if the check expression evaluates to
-- true or the null value", https://www.postgresql.org/docs/current/ddl-constraints.html). Proved on TEST on 6 December
-- 2026: a verdict with neither relevance key was accepted (scripts/verify/engine-check-relevance-proof.mjs --red, V7). Each condition is now coalesced, so a missing key is false. Read the same night, read only: production's 16
-- engine checks each hold all three conditions as 'true', and TEST holds none, so the check validates every row in place
-- (EVIDENCE/EL-5DEC/acquisition/verdict-keys-out.txt).
--
-- Reversal: supabase/rollback/20261206010001_engine_check_relevance_without_city_ROLLBACK.sql puts back 20261121010002's
-- check exactly; no row is touched. Reversal condition: an engine check that clears an organiser whose city is known
-- outside the four guide cities, or one resting on a page that is not https.
begin;

alter table public.organiser_page_checks drop constraint organiser_page_checks_verdict_check;

alter table public.organiser_page_checks add constraint organiser_page_checks_verdict_check check (
  coalesce(verdict ->> 'address_on_own_site', '') = 'true'
  and coalesce(verdict ->> 'no_statement_against_messages', '') = 'true'
  and (
    coalesce(verdict ->> 'runs_events_in_its_city', '') = 'true'
    or (
      coalesce(verdict ->> 'runs_events', '') = 'true'
      and coalesce(verdict ->> 'events_seen_on', '') ~* '^https://[^[:space:]]+$'
    )
  )
);

commit;
