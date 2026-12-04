/**
 * THE OPERATIONS CALENDAR'S SOURCES READ REAL COLUMNS (founder directive of 5 December 2026, sections 7 to 9). Every
 * source names a table, the date column its day is read on, and the columns it selects, embedded tables included. Each
 * is checked here against the generated database types, so a misspelt column fails the build instead of a tab saying
 * "not read" on production. And each tab of the day has its sources, each key once.
 */
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'

vi.mock('server-only', () => ({}))
const { SOURCES, sourcesOf, newsletterHref } = await import('@/lib/admin/ops-day-read')
const { DAY_TABS } = await import('@/lib/admin/ops-day')

/** Each public table's Row columns, read from src/types/database.ts. */
function tableColumns(): Map<string, Set<string>> {
  const lines = readFileSync('src/types/database.ts', 'utf8').split(/\r?\n/)
  const out = new Map<string, Set<string>>()
  let inTables = false
  let table: string | null = null
  let inRow = false
  for (const line of lines) {
    if (/^ {4}Tables: \{/.test(line)) inTables = true
    if (/^ {4}Views: \{/.test(line)) inTables = false
    if (!inTables) continue
    const t = /^ {6}([a-z_0-9]+): \{$/.exec(line)
    if (t) {
      table = t[1]
      out.set(table, new Set())
      continue
    }
    if (/^ {8}Row: \{/.test(line)) {
      inRow = true
      continue
    }
    if (inRow && /^ {8}\}/.test(line)) {
      inRow = false
      continue
    }
    const c = inRow ? /^ {10}([a-z_0-9]+)\??: /.exec(line) : null
    if (c && table) out.get(table)?.add(c[1])
  }
  return out
}

/** A PostgREST select string as [table, columns] pairs: the top level and each embedded table. */
function selected(table: string, select: string): [string, string[]][] {
  const out: [string, string[]][] = []
  const walk = (tbl: string, s: string) => {
    const cols: string[] = []
    let depth = 0
    let part = ''
    const flush = () => {
      const p = part.trim()
      part = ''
      if (!p) return
      const embed = /^([a-z_0-9]+)\((.*)\)$/s.exec(p)
      if (embed) walk(embed[1], embed[2])
      else cols.push(p)
    }
    for (const ch of s) {
      if (ch === '(') depth++
      if (ch === ')') depth--
      if (ch === ',' && depth === 0) flush()
      else part += ch
    }
    flush()
    out.push([tbl, cols])
  }
  walk(table, select)
  return out
}

const columns = tableColumns()

describe('every source reads columns that exist', () => {
  it('the types were read', () => {
    expect(columns.get('cron_runs')?.has('started_at')).toBe(true)
    expect(columns.size).toBeGreaterThan(100)
  })
  for (const s of SOURCES) {
    it(`${s.tab}/${s.key}: ${s.table}.${s.at} and its selected columns`, () => {
      const own = columns.get(s.table)
      expect(own, `table ${s.table}`).toBeDefined()
      expect(own?.has(s.at), `${s.table}.${s.at}`).toBe(true)
      if (s.search) expect(own?.has(s.search), `${s.table}.${s.search}`).toBe(true)
      expect(own?.has(s.countColumn ?? 'id'), `${s.table} count column`).toBe(true)
      for (const [tbl, cols] of selected(s.table, s.select)) {
        const have = columns.get(tbl)
        expect(have, `embedded table ${tbl}`).toBeDefined()
        for (const c of cols) expect(have?.has(c), `${tbl}.${c}`).toBe(true)
      }
    })
  }
})

describe('the tabs and their sources', () => {
  it('every tab but the overview has its sources, each key once in its tab', () => {
    for (const t of DAY_TABS) {
      const keys = sourcesOf(t.key).map((s) => s.key)
      if (t.key === 'overview') expect(keys).toEqual([])
      else expect(keys.length, t.key).toBeGreaterThan(0)
      expect(new Set(keys).size, t.key).toBe(keys.length)
    }
  })

  it('a row a person can open leads into the admin or to a newsletter as sent, never off the site', () => {
    const WEB_COPY = /^\/newsletter\/(week|weekend)\/[a-z0-9-]+\/\d{4}-\d{2}-\d{2}$/
    let webCopies = 0
    for (const s of SOURCES) {
      const row = s.row({
        id: 'x', piece_id: 'p', job: 'j', organisation_id: 'o', campaign_id: 'c', event_id: 'e', admin_path: 'https://example.com/x', digest_date: '2026-12-05',
        edition: 'weekend', city_slug: 'melbourne', sent_at: '2026-12-03T20:00:25Z',
      })
      if (!row.href) continue
      if (WEB_COPY.test(row.href)) webCopies += 1
      else expect(row.href.startsWith('/admin'), `${s.tab}/${s.key}: ${row.href}`).toBe(true)
    }
    expect(webCopies, 'the newsletter row opens its web copy').toBe(1)
  })
})

describe('a newsletter send opens the edition as sent (section 8.2)', () => {
  it('names the Melbourne day of the send, not the UTC day', () => {
    // Fri 4 Dec 07:00 Melbourne is Thu 3 Dec 20:00 UTC.
    expect(newsletterHref({ edition: 'weekend', city_slug: 'melbourne', sent_at: '2026-12-03T20:00:25Z' })).toBe('/newsletter/weekend/melbourne/2026-12-04')
    expect(newsletterHref({ edition: 'week', city_slug: 'bendigo', sent_at: '2026-12-01T20:00:25.249125+00:00' })).toBe('/newsletter/week/bendigo/2026-12-02')
  })

  it('links nothing it cannot name exactly', () => {
    expect(newsletterHref({ edition: 'daily', city_slug: 'melbourne', sent_at: '2026-12-03T20:00:25Z' })).toBeNull()
    expect(newsletterHref({ edition: 'week', city_slug: '../admin', sent_at: '2026-12-03T20:00:25Z' })).toBeNull()
    expect(newsletterHref({ edition: 'week', city_slug: 'melbourne', sent_at: null })).toBeNull()
    expect(newsletterHref({ edition: 'week', city_slug: 'melbourne', sent_at: 'not a time' })).toBeNull()
  })
})
