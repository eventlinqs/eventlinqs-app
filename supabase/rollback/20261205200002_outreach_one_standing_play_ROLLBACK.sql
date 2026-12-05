-- ROLLBACK of 20261205200002_outreach_one_standing_play.sql: the index dropped; no row is touched.

begin;

drop index if exists public.outreach_plays_one_standing;

commit;
