import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * TODAY STAYS A SUMMARY (the lessons register, row 183: acceptance judged each part and never the page, so every new duty
 * was given a section on Today until it was 35,943 px tall; Lawal, 5 December 2026, 20:53, section 3: "a concise,
 * prioritised overview of the selected day ... summaries with direct drill-down"). Today holds its five blocks and its
 * one row of links, reads three things, and draws none of the full lists that moved to their own pages. A new duty gets
 * its own page and a card here, never a section.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n')
const TODAY = read('src/app/admin/(authed)/today/page.tsx')

describe('Today stays a summary of the selected day', () => {
  it('holds its five blocks and the row of links to the full pages, no more', () => {
    const titles = [...TODAY.matchAll(/<Section title="([^"]+)"/g)].map((m) => m[1])
    expect(titles).toEqual(['Business', 'Engine', 'Needs your decision', 'Next activities', 'Health', 'More for the day'])
  })

  it('reads three things, each timed', () => {
    expect(TODAY.match(/timed\('/g)?.length).toBe(3)
  })

  it('draws none of the full lists that moved to their own pages', () => {
    for (const moved of ['twenty-section', 'posts-section', 'readGrowthWeek', 'readCommandCentre', 'readFounderDashboard', 'readPlanGates', 'readTwentyView', 'readThreePosts', 'TimetableBoard', 'LessonsPanel', 'approvePieceAction']) {
      expect(TODAY, moved).not.toContain(moved)
    }
  })

  it('every block links to its full page, and each moved page is linked', () => {
    for (const href of ['/admin/analytics', '/admin/calendar', '/admin/decisions', '/admin/health', '/admin/outreach', '/admin/social/week', '/admin/plan', '/admin/figures']) {
      expect(TODAY, href).toContain(href)
    }
  })

  it('reads the selected day, not always now', () => {
    expect(TODAY).toContain('readPeriod({ date }, now)')
    expect(TODAY).toContain('readDayBusiness(day.start, day.includesToday ? now : day.end)')
    expect(TODAY).toContain('readTimetable(createAdminClient(), asOf)')
  })
})
