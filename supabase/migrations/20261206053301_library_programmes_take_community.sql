-- ============================================================================
-- A LIBRARY'S PROGRAMMES TAKE COMMUNITY WHEN THEIR OWN WORDS GIVE NO CATEGORY, 6 December 2026
--
-- THE ORDER. Lawal's final directive of 6 December 2026, 04:26 (START-16OCT/FOUNDER-FINAL-DIRECTIVE-6DEC-0426.md),
-- section 12: "Where information is recoverable, recover it from authorised and reliable sources"; section 13: "Every
-- unresolved recoverable responsibility must have an appropriate recovery pathway"; through the PM's 04:40 (4)(b).
--
-- WHAT WAS THERE. The capture rule lists a verified source's night under the category its own words give, else its
-- source's own (src/lib/listings/capture-rule.ts captureDecision: classify(title) ?? source.categorySlug), and holds it
-- for a person with no_category when neither gives one. No registered source holds a category (production, read only,
-- 6 December 2026: none of the 49), so a night whose title the classifier does not read waits for a person, who never
-- came. Production, read only at 05:19 on 6 December (EVIDENCE/EL-5DEC/found-events/the-579-recovery-paths-out.txt): of
-- the 579 found nights waiting at 20:28 on 5 December, 384 are Geelong Regional Libraries' programmes with no category
-- (Baby time, Preschool story time, Tech Help Drop In, English conversation group: grl-waiting-sample-out.txt), 231 of
-- them at branches EventLinqs already holds, so the category is all that keeps them from the guide.
--
-- WHAT IT IS NOW. The library's own category is Community: what a public library's programmes are, and a guide category
-- (event_categories 'community'). A night still takes its own words' category first ('Toddler time' stays Family); only
-- where they give none does it take Community. Every night at a library is tier 4 by the relevance order
-- (src/lib/events/relevance.ts, law 18): folded in the month list, never in the lead rails. Only that one source, only
-- where it holds no category, so a category set later by anyone is never overwritten. Nothing else reads a source's
-- category but the partner publish, which the library is not (listing_publish_partner_night, 20261101170001).
--
-- RECOVERY OF THE WAITING NIGHTS. No row is written here: each waiting night is decided by the collection run's own rule
-- the next time its source is read, promoted only while it still waits (collect-store.ts publishHuntNight), at most
-- CAPTURE_RULE_PER_RUN a source a run; a night that starts first is closed as passed by the engine.
--
-- REVERSAL. supabase/rollback/20261206053301_library_programmes_take_community_ROLLBACK.sql clears the category it set.
-- Reversal condition: a library night listed under Community that its own page files under another of the guide's
-- categories, or any library night shown in a lead rail.
-- ============================================================================

update public.listing_sources
   set category_id = (select id from public.event_categories where slug = 'community')
 where name = 'Geelong Regional Libraries'
   and page_url like 'https://events.grlc.vic.gov.au/%'
   and category_id is null
   and exists (select 1 from public.event_categories where slug = 'community');
