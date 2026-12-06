import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { classify } from '@/lib/categories/classify'
import { captureDecision } from '@/lib/listings/capture-rule'
import { classify as classifyMigration } from '../../../scripts/ops/pipeline-migrations.mjs'

/*
 * A LIBRARY'S PROGRAMMES TAKE COMMUNITY WHEN THEIR OWN WORDS GIVE NO CATEGORY (Lawal's final directive of 6 December 2026,
 * 04:26, sections 12 and 13; the PM's 04:40 (4)(b)). Of the 579 found nights waiting at 20:28 on 5 December, 384 were
 * Geelong Regional Libraries' programmes whose titles the classifier does not read, held for a person (no_category)
 * because no source held a category. The migration gives that one source its own category; the capture rule already
 * takes a source's category when a night's words give none.
 */
const MIGRATION = 'supabase/migrations/20261206053301_library_programmes_take_community.sql'
const ROLLBACK = 'supabase/rollback/20261206053301_library_programmes_take_community_ROLLBACK.sql'
// The statements as run: comments out, whitespace folded, lower case; a Windows checkout's CRLF read as LF.
const statementsOf = (path: string) =>
  readFileSync(path, 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

const LIBRARY = { pageUrl: 'https://events.grlc.vic.gov.au/feeds?data=x', citySlug: 'geelong' as const, verified: true, partner: false }
const HELD = ['Corio Library', 'Belmont Library']

describe("a library's programmes take Community when their own words give none", () => {
  it("the library's commonest titles give no category of their own, so each waited for a person", () => {
    for (const title of ['Baby time', 'Preschool story time', 'Tech Help Drop In', 'English conversation group']) expect(classify({ title }).primary ?? null).toBeNull()
  })

  it("the rule lists a night under its source's category when its words give none, and holds it with none", () => {
    expect(captureDecision({ title: 'Baby time', venueName: 'Corio Library' }, { ...LIBRARY, categorySlug: null }, HELD)).toEqual({ holds: ['no_category'] })
    const listed = captureDecision({ title: 'Baby time', venueName: 'Corio Library' }, { ...LIBRARY, categorySlug: 'community' }, HELD)
    expect('rule' in listed ? listed.rule.usualCategory : null).toBe('community')
  })

  it("a night's own words come first: Toddler time stays Family", () => {
    expect(classify({ title: 'Toddler time' }).primary).toBe('family')
    const listed = captureDecision({ title: 'Toddler time', venueName: 'Belmont Library' }, { ...LIBRARY, categorySlug: 'community' }, HELD)
    expect('rule' in listed ? listed.rule.usualCategory : null).toBe('family')
  })

  it('the migration sets Community on that one source only', () => {
    const sql = statementsOf(MIGRATION)
    expect(sql).toContain("update public.listing_sources set category_id = (select id from public.event_categories where slug = 'community')")
    expect(sql).toContain("where name = 'geelong regional libraries' and page_url like 'https://events.grlc.vic.gov.au/%'")
    expect(sql.match(/\bupdate\b/g)).toHaveLength(1)
  })

  it('never over a category already set', () => {
    expect(statementsOf(MIGRATION)).toMatch(/ and category_id is null and exists \(select 1 from public\.event_categories where slug = 'community'\);$/)
  })

  it('writes no row of any night and removes nothing: the pipeline reads it as adding only', () => {
    const sql = statementsOf(MIGRATION)
    expect(sql).not.toMatch(/listing_candidates|\bdelete\b|\binsert\b|\bdrop\b|\btruncate\b/)
    expect(classifyMigration(readFileSync(MIGRATION, 'utf8'))).toMatchObject({ destructive: false, refused: [] })
  })

  it('its rollback clears only the category it set, on that one source', () => {
    expect(statementsOf(ROLLBACK)).toBe(
      "update public.listing_sources set category_id = null where name = 'geelong regional libraries' and page_url like 'https://events.grlc.vic.gov.au/%' and category_id = (select id from public.event_categories where slug = 'community');",
    )
  })
})
