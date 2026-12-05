-- ============================================================================
-- ONE STANDING ACQUISITION PLAY PER AUTHORITY, 5 December 2026
--
-- Lessons register row 87 (Lawal's 19:35 of 5 December 2026, condition 1): the engine now keeps the standing acquisition
-- play itself (src/lib/outreach/standing-play.ts ensureStandingPlay, each outreach run, before the plays are planned),
-- named for the standing yes it runs under. The outreach run comes every quarter hour and a retry can overlap a run, so
-- the name is unique here: of two runs writing it at once, one is let in and the other reads it back. Only the standing
-- plays' names are held; every other play keeps the names it has, repeated or not.
--
-- REVERSAL. supabase/rollback/20261205200002_outreach_one_standing_play_ROLLBACK.sql drops the index; no row is touched.
-- Reversal condition: a standing play refused at a second authority's name.
-- ============================================================================

begin;

create unique index if not exists outreach_plays_one_standing
  on public.outreach_plays (name)
  where name like 'ACQ-FIRST: standing acquisition%';

commit;
