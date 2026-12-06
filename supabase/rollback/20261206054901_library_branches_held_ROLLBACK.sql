-- ROLLBACK of 20261206054901_library_branches_held.sql (EL COMPLETION, 6 December 2026, car 20): the nine library branches it held are hidden, never
-- deleted (law 19: quarantine hides, never deletes). A night published at one since stays a published event and is taken
-- down by its own path if it must be. Only a branch this migration made is touched: by its slug, the listings
-- organisation and listing_source eventlinqs.
update public.venues
   set removed_at = now(), is_active = false
 where slug in ('boronggook-drysdale-library', 'waurn-ponds-library', 'leopold-library', 'ocean-grove-library', 'torquay-library', 'lara-library', 'bannockburn-library', 'queenscliff-library', 'barwon-heads-library')
   and listing_source = 'eventlinqs'
   and organisation_id = (select id from public.organisations where slug = 'eventlinqs-listings')
   and removed_at is null;
