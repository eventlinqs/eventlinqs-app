import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveCityClaim } from '@/lib/cities/resolve'
import { captureDecision } from '@/lib/listings/capture-rule'
import { notAPlace } from '@/lib/listings/venue-name'
import { venueSlugify } from '@/lib/venues/venue-slug'
import { classify as classifyMigration } from '../../../scripts/ops/pipeline-migrations.mjs'

/*
 * THE LIBRARY'S BRANCHES ARE HELD (Lawal's final directive of 6 December 2026, 04:26, sections 12 and 13; the PM's 04:40
 * (4)(b); lessons register row 148). 193 of the 579 found nights waiting at 20:28 on 5 December were Geelong Regional
 * Libraries' programmes at branches EventLinqs held no venue for, and the feed names no street, so each waited for a person
 * to add the venue. The migration holds the nine branches inside Geelong by the platform's own city rule, from the
 * library's own branch pages and feed.
 */
const MIGRATION = 'supabase/migrations/20261206054901_library_branches_held.sql'
const ROLLBACK = 'supabase/rollback/20261206054901_library_branches_held_ROLLBACK.sql'
// The statements as run: comments out, whitespace folded, lower case; a Windows checkout's CRLF read as LF.
const statementsOf = (path: string) =>
  readFileSync(path, 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
// The branches the migration holds, read from its own values list.
const branches = () =>
  [...readFileSync(MIGRATION, 'utf8').replace(/\r\n/g, '\n').matchAll(/^\s*\('((?:[^']|'')+)', '([^']+)', '((?:[^']|'')+)', '((?:[^']|'')+)', (-?\d+\.\d+), (-?\d+\.\d+)\),?$/gm)].map((m) => ({
    name: m[1].replace(/''/g, "'"),
    slug: m[2],
    address: m[3].replace(/''/g, "'"),
    suburb: m[4].replace(/''/g, "'"),
    latitude: Number(m[5]),
    longitude: Number(m[6]),
  }))

const LIBRARY = { pageUrl: 'https://events.grlc.vic.gov.au/feeds?data=x', citySlug: 'geelong' as const, verified: true, partner: false, categorySlug: 'community' as const }
const HELD_BEFORE = ['Corio Library', 'Belmont Library', 'Newcomb Library']

describe("the library's branches are held, so their nights are decided by the engine", () => {
  it('a night at a branch EventLinqs does not hold waits for its venue, and is listed by the rule once the branch is held', () => {
    expect(captureDecision({ title: 'Baby time', venueName: 'Leopold Library' }, LIBRARY, HELD_BEFORE)).toEqual({ holds: ['venue_not_known'] })
    const listed = captureDecision({ title: 'Baby time', venueName: 'Leopold Library' }, LIBRARY, [...HELD_BEFORE, 'Leopold Library'])
    expect('venue' in listed ? listed.venue : null).toBe('Leopold Library')
  })

  it("every branch held lies in Geelong by the platform's own city rule, from the point the library states", () => {
    const held = branches()
    expect(held).toHaveLength(9)
    expect(new Set(held.map((b) => b.name)).size).toBe(9)
    for (const b of held) {
      expect(resolveCityClaim(b.suburb, b.latitude, b.longitude), b.name).toBe('geelong')
      expect(b.slug, b.name).toBe(venueSlugify(b.name))
      expect(notAPlace(b.name), b.name).toBeNull()
      expect(b.address.endsWith(`${b.suburb} VIC ${b.address.slice(-4)}`) && /VIC 3\d{3}$/.test(b.address), b.name).toBe(true)
    }
  })

  it('a branch with no guide city is never held under one: Colac and Apollo Bay', () => {
    expect(resolveCityClaim('Colac', -38.3515397, 143.5901207)).toBeNull()
    expect(resolveCityClaim('Apollo Bay', -38.7539273, 143.6645184)).toBeNull()
    expect(branches().map((b) => b.name)).not.toEqual(expect.arrayContaining(['Colac Library']))
    expect(branches().map((b) => b.name)).not.toEqual(expect.arrayContaining(['Apollo Bay Library']))
  })

  it('held as the import held the other branches: the listings organisation, listing_source eventlinqs, Geelong, active', () => {
    const sql = statementsOf(MIGRATION)
    expect(readFileSync('src/lib/listings/collect-store.ts', 'utf8')).toMatch(/export const LISTINGS_ORG_SLUG = 'eventlinqs-listings'/)
    expect(sql).toContain("join public.organisations o on o.slug = 'eventlinqs-listings'")
    expect(sql).toContain("select o.id, b.name, b.slug, b.address, b.suburb, c.name, 'vic', 'australia', b.latitude, b.longitude, 'geelong', 'https://www.grlc.vic.gov.au', 'eventlinqs', true")
  })

  it('never over a venue already held, by its slug or by its name in Geelong', () => {
    const sql = statementsOf(MIGRATION)
    expect(sql).toContain('where not exists (select 1 from public.venues v where v.slug = b.slug)')
    expect(sql).toContain("and not exists (select 1 from public.venues v where v.city_slug = 'geelong' and lower(v.name) = lower(b.name) and v.removed_at is null);")
  })

  it("adds only: writes the venues alone, no night's row, and removes nothing", () => {
    const sql = statementsOf(MIGRATION)
    expect(sql.match(/\binsert into\b/g)).toHaveLength(1)
    expect(sql).toContain('insert into public.venues (')
    expect(sql).not.toMatch(/\b(update|delete|drop|truncate|alter)\b|listing_candidates/)
    expect(classifyMigration(readFileSync(MIGRATION, 'utf8'))).toMatchObject({ destructive: false, refused: [] })
  })

  it('its rollback hides only the branches it held, and deletes nothing', () => {
    const sql = statementsOf(ROLLBACK)
    expect(sql).not.toMatch(/\bdelete\b|\bdrop\b|\btruncate\b/)
    expect(sql).toBe(
      `update public.venues set removed_at = now(), is_active = false where slug in (${branches().map((b) => `'${b.slug}'`).join(', ')}) and listing_source = 'eventlinqs' and organisation_id = (select id from public.organisations where slug = 'eventlinqs-listings') and removed_at is null;`,
    )
  })
})
