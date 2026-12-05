import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  absArea,
  needsPlacement,
  placementWords,
  placeUnplacedVenues,
  type Placement,
  type PlacementStore,
  type VenuePoint,
} from '@/lib/geography/place-venues'

/*
 * VENUES PLACED BY THE PLATFORM (lessons register row 137, 6 December 2026). A venue counts toward its city only once
 * it is placed in the ABS's own areas from its current point (public.venue_city_relation), and until now only an
 * operator's script wrote a placement: on production none was written after 20 November 2026, and the one venue made
 * since stayed unplaced, its night out of its city's editorial calendar. The hourly listings run now places every venue
 * waiting, whoever made or moved it.
 *
 * The ABS answers below were read from the ABS's public map service at 04:16 on 6 December 2026 (Melbourne) for the
 * point fortyfivedownstairs' own page states (-37.8147392, 144.9730607); EVIDENCE/EL-5DEC/acquisition.
 */

const MELBOURNE: Record<string, Record<string, string>> = {
  UCL: { ucl_code_2021: '201001', ucl_name_2021: 'Melbourne' },
  LGA: { lga_code_2021: '24600', lga_name_2021: 'Melbourne' },
  SAL: { sal_code_2021: '21640', sal_name_2021: 'Melbourne' },
  GCCSA: { gccsa_code_2021: '2GMEL', gccsa_name_2021: 'Greater Melbourne' },
  TR: { tr_code_2021: '2R010', tr_name_2021: 'Melbourne' },
}
const layerOf = (url: string) => /ASGS2021\/([A-Z]+)\/FeatureServer/.exec(url)?.[1] ?? ''
const absAnswers = (fail?: (url: string) => boolean) => {
  const asked: string[] = []
  const f = async (url: string) => {
    asked.push(url)
    if (fail?.(url)) return { ok: false, status: 503, json: async () => ({}) }
    return { ok: true, status: 200, json: async () => ({ features: [{ attributes: MELBOURNE[layerOf(url)] }] }) }
  }
  return { f, asked }
}

const venue = (id: string, over: Partial<VenuePoint> = {}): VenuePoint => ({
  id,
  name: `venue ${id}`,
  latitude: -37.8147392,
  longitude: 144.9730607,
  placedAt: null,
  placedLatitude: null,
  placedLongitude: null,
  ...over,
})

/** A store holding venues in memory; `moveBeforeWrite` moves a venue between the read and the write. */
function memoryStore(venues: VenuePoint[], moveBeforeWrite: Set<string> = new Set()) {
  const rows = new Map(venues.map((v) => [v.id, { ...v }]))
  const written: { id: string; p: Placement }[] = []
  const store: PlacementStore = {
    venues: async () => [...rows.values()].map((v) => ({ ...v })),
    writePlacement: async (v, p, at) => {
      const row = rows.get(v.id)
      if (!row) return false
      if (moveBeforeWrite.has(v.id)) row.latitude = (row.latitude ?? 0) + 0.001
      if (row.latitude !== v.latitude || row.longitude !== v.longitude) return false
      row.placedAt = at.toISOString()
      row.placedLatitude = v.latitude
      row.placedLongitude = v.longitude
      written.push({ id: v.id, p })
      return true
    },
  }
  return { store, rows, written }
}

const NOW = new Date('2026-12-06T04:20:00+11:00')
const LATER = Date.now() + 60_000

describe('venues placed by the platform', () => {
  it('a venue waits for a placement until one is read from its current point; a venue with no point is the geocoder\'s', () => {
    expect(needsPlacement(venue('never'))).toBe(true)
    expect(needsPlacement(venue('placed', { placedAt: '2026-11-20T12:02:55Z', placedLatitude: -37.8147392, placedLongitude: 144.9730607 }))).toBe(false)
    expect(needsPlacement(venue('moved', { placedAt: '2026-11-20T12:02:55Z', placedLatitude: -37.81, placedLongitude: 144.9730607 }))).toBe(true)
    expect(needsPlacement(venue('no point', { latitude: null, longitude: null }))).toBe(false)
  })

  it('a layer is read from the ABS service at the point, as the operator script read it', async () => {
    const { f, asked } = absAnswers()
    expect(await absArea('UCL', 144.9730607, -37.8147392, f)).toEqual(['201001', 'Melbourne'])
    expect(asked[0]).toBe(
      'https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/UCL/FeatureServer/0/query?geometry=144.9730607,-37.8147392' +
        '&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=ucl_code_2021,ucl_name_2021&returnGeometry=false&f=json',
    )
    const none = async () => ({ ok: true, status: 200, json: async () => ({ features: [] }) })
    expect(await absArea('UCL', 140, -40, none)).toEqual([null, null])
    await expect(absArea('UCL', 1, 1, async () => ({ ok: false, status: 503, json: async () => ({}) }))).rejects.toThrow(/HTTP 503/)
    await expect(absArea('UCL', 1, 1, async () => ({ ok: true, status: 200, json: async () => ({ error: { code: 400 } }) }))).rejects.toThrow(/refused/)
  })

  it('every venue waiting is placed, all five areas written with the point it was read from, never placed before first', async () => {
    const { store, rows, written } = memoryStore([
      venue('placed-long-ago', { placedAt: '2026-11-01T00:00:00Z', placedLatitude: -37.8, placedLongitude: 144.97 }),
      venue('never-placed'),
      venue('placed-here', { placedAt: '2026-11-20T12:02:55Z', placedLatitude: -37.8147392, placedLongitude: 144.9730607 }),
    ])
    const { f } = absAnswers()
    const r = await placeUnplacedVenues(store, f, { now: NOW, deadline: LATER, limit: 10 })
    expect(r).toMatchObject({ due: 2, placed: 2, moved: 0, notReached: 0, failed: [] })
    expect(written.map((w) => w.id)).toEqual(['never-placed', 'placed-long-ago'])
    expect(written[0].p).toEqual({
      UCL: ['201001', 'Melbourne'], LGA: ['24600', 'Melbourne'], SAL: ['21640', 'Melbourne'], GCCSA: ['2GMEL', 'Greater Melbourne'], TR: ['2R010', 'Melbourne'],
    })
    for (const id of ['never-placed', 'placed-long-ago']) expect(needsPlacement(rows.get(id)!)).toBe(false)
  })

  it('one venue the service fails for never stops the rest, and stays due for the next turn', async () => {
    const { store, rows } = memoryStore([venue('a'), venue('b', { latitude: -38.1, longitude: 144.36 }), venue('c')])
    const { f } = absAnswers((url) => url.includes('geometry=144.36,-38.1') && url.includes('/SAL/'))
    const r = await placeUnplacedVenues(store, f, { now: NOW, deadline: LATER, limit: 10 })
    expect(r.placed).toBe(2)
    expect(r.failed).toEqual([{ name: 'venue b', why: 'the ABS SAL layer answered HTTP 503' }])
    expect(needsPlacement(rows.get('b')!)).toBe(true)
    const again = await placeUnplacedVenues(store, absAnswers().f, { now: NOW, deadline: LATER, limit: 10 })
    expect(again).toMatchObject({ due: 1, placed: 1, failed: [] })
  })

  it('a venue moved while it was being placed is not placed from its older point; it is placed on the next turn', async () => {
    const { store, rows } = memoryStore([venue('moving')], new Set(['moving']))
    const r = await placeUnplacedVenues(store, absAnswers().f, { now: NOW, deadline: LATER, limit: 10 })
    expect(r).toMatchObject({ placed: 0, moved: 1 })
    expect(rows.get('moving')?.placedAt).toBeNull()
    expect(needsPlacement(rows.get('moving')!)).toBe(true)
  })

  it('a turn takes at most its limit and starts none after its deadline; the rest stay due', async () => {
    const many = Array.from({ length: 12 }, (_, i) => venue(`v${String(i).padStart(2, '0')}`))
    const { store } = memoryStore(many)
    const r = await placeUnplacedVenues(store, absAnswers().f, { now: NOW, deadline: LATER, limit: 10 })
    expect(r).toMatchObject({ due: 12, placed: 10, notReached: 2 })
    const late = await placeUnplacedVenues(memoryStore(many).store, absAnswers().f, { now: NOW, deadline: Date.now() - 1, limit: 10 })
    expect(late).toMatchObject({ due: 12, placed: 0, notReached: 12 })
    expect(placementWords(r)).toBe('10 placed of 12 due, 2 for the next turn')
  })

  it('the hourly listings run places them, whoever made the venue, and says so in its phase row', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/cron/listing-occurrences/route.ts'), 'utf8')
    expect(route).toMatch(/await placeUnplacedVenues\(placementStore\(createAdminClient\(\)\), fetch, \{/)
    expect(route).toMatch(/venues placed: \$\{placement\}/)
    const lib = readFileSync(join(process.cwd(), 'src/lib/geography/place-venues.ts'), 'utf8')
    const read = lib.slice(lib.indexOf('async venues()'), lib.indexOf('async writePlacement('))
    // Every maker: the read is not narrowed to one writer of public.venues.
    expect(read).not.toMatch(/listing_source|organisation_id|created_by/)
    // Only while the venue still stands at the point the placement was read from.
    expect(lib).toMatch(/\.eq\('latitude', v\.latitude\)\s*\.eq\('longitude', v\.longitude\)/)
  })
})
