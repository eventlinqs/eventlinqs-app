-- THE LIBRARY'S BRANCHES ARE HELD, so their found nights are decided by the engine (EL COMPLETION, 6 December 2026; car 20;
-- lessons register row 148). Lawal's final directive of 6 December 2026, 04:26, section 12: "Where information is
-- recoverable, recover it from authorised and reliable sources"; section 13: "Every unresolved recoverable responsibility
-- must have an appropriate recovery pathway"; through the PM's 04:40 (4)(b).
--
-- WHAT WAS THERE: 193 of the 579 found nights waiting at 20:28 on 5 December were Geelong Regional Libraries' programmes at
-- eleven branches EventLinqs holds no venue for. The publish path makes a venue only from a night's own address
-- (src/lib/listings/collect-store.ts: "is not held and the page gives no address: a person adds it"), and the library's
-- feed names a branch and a room, never a street; no person added one in five weeks.
--
-- WHAT IT IS NOW: nine branches are held exactly as the import held the library's other branches on 1 November 2026 (the
-- EventLinqs listings organisation, listing_source eventlinqs, Geelong, active, the library's own site), each from the
-- library's own published data, read on 6 December 2026 with robots.txt obeyed
-- (EVIDENCE/EL-5DEC/found-events/grl-branches-recover.json and grl-branches-points-out.txt):
--   its street address: the branch's own page, www.grlc.vic.gov.au/locate/<branch>, the page's words with commas between
--     its lines;
--   its point: the GEO the library's feed states for every event at that branch;
--   its city: the platform's own rule for a venue's city claim, resolveCityClaim (src/lib/cities/resolve.ts): every one of
--     the nine lies within 30 km of Geelong (6.4 to 29.3 km).
-- NOT HELD: Colac Library (71 km) and Apollo Bay Library (90.5 km) have no guide city by that rule; listing them under
-- Geelong would tell a visitor a night is in Geelong when it is not. Their nights close as each passes.
-- The collector then gives every night at a held branch the branch's address (venueAddresses), the capture rule lists it
-- (knownVenueNames), and a night still waiting is promoted when the feed is read again (publishHuntNight), at most
-- CAPTURE_RULE_PER_RUN a source a run. No night's row is written here. A venue already held by that slug, or by that name
-- in Geelong, is left as it is.
--
-- RECOVERY AND REVERSAL: supabase/rollback/20261206054901_library_branches_held_ROLLBACK.sql hides these nine (removed_at, inactive); it deletes
-- nothing (law 19: quarantine hides, never deletes).
insert into public.venues (organisation_id, name, slug, address, suburb, city, state, country, latitude, longitude, city_slug, website_url, listing_source, is_active)
select o.id, b.name, b.slug, b.address, b.suburb, c.name, 'VIC', 'Australia', b.latitude, b.longitude, 'geelong', 'https://www.grlc.vic.gov.au', 'eventlinqs', true
  from (values
    ('Boronggook Drysdale Library', 'boronggook-drysdale-library', '2-8 Wyndham Street, Drysdale VIC 3222', 'Drysdale', -38.1726616, 144.5676897),
    ('Waurn Ponds Library', 'waurn-ponds-library', '230 Pioneer Road, Grovedale VIC 3216', 'Grovedale', -38.1973946, 144.321025),
    ('Leopold Library', 'leopold-library', 'Leopold Community Hub, 31-39 Kensington Road, Leopold VIC 3224', 'Leopold', -38.185823, 144.4647991),
    ('Ocean Grove Library', 'ocean-grove-library', 'Presidents Ave (cnr The Avenue), Ocean Grove VIC 3226', 'Ocean Grove', -38.2661458, 144.5225086),
    ('Torquay Library', 'torquay-library', 'Surf City Plaza, Beach Road, Torquay VIC 3228', 'Torquay', -38.3260057, 144.3175357),
    ('Lara Library', 'lara-library', '5 Walkers Road, Lara VIC 3212', 'Lara', -38.022137, 144.4109739),
    ('Bannockburn Library', 'bannockburn-library', '25-27 High Street, Bannockburn VIC 3331', 'Bannockburn', -38.0469156, 144.1707324),
    ('Queenscliff Library', 'queenscliff-library', 'Queenscliffe Hub (Wirrng Wirrng), 55 Hesse Street, Queenscliff VIC 3225', 'Queenscliff', -38.2676412, 144.6613272),
    ('Barwon Heads Library', 'barwon-heads-library', 'Barwon Heads Primary School, Golf Links Road, Barwon Heads VIC 3227', 'Barwon Heads', -38.2823451, 144.4869153)
  ) as b (name, slug, address, suburb, latitude, longitude)
  join public.organisations o on o.slug = 'eventlinqs-listings'
  join public.cities c on c.slug = 'geelong'
 where not exists (select 1 from public.venues v where v.slug = b.slug)
   and not exists (select 1 from public.venues v where v.city_slug = 'geelong' and lower(v.name) = lower(b.name) and v.removed_at is null);
