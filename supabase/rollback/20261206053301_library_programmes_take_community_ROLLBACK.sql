-- ROLLBACK of 20261206053301_library_programmes_take_community.sql: Geelong Regional Libraries holds no category again,
-- only where it holds the one that migration set. Its nights already listed stay listed; new nights whose words give no
-- category wait for a person, as before.

update public.listing_sources
   set category_id = null
 where name = 'Geelong Regional Libraries'
   and page_url like 'https://events.grlc.vic.gov.au/%'
   and category_id = (select id from public.event_categories where slug = 'community');
