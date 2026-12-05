import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * VENUES PLACED BY THE PLATFORM (lessons register row 137, 6 December 2026; LAW 57, the developer is not the engine).
 *
 * A venue counts toward a guide city only once it is placed in the ABS's own areas from its current point
 * (public.venue_city_relation, 20261101160001): the editorial calendar counts a night "only when it is published, public,
 * at a venue IN the city (never surrounding, region, outside or unplaced)" (../growth/editorial-calendar-math.ts). Until
 * now only an operator's script wrote a placement (scripts/ops/place-venues-abs.mjs, a person typing APPLY), so every
 * venue the engines made or moved after its last run stayed unplaced: on production none was written after 20 November
 * 2026, and the one venue made since was never placed.
 *
 * Now the platform places them itself. The hourly listings run (src/app/api/cron/listing-occurrences/route.ts), the run
 * that sets venues' points, places every venue not placed at its current point, whoever made or moved it: one shared
 * mechanism for every writer of public.venues, never a call added to each. A placement is the ABS's answer for the point,
 * read layer by layer from its public map service (ASGS Edition 3, 2021; Creative Commons Attribution 4.0, 'Based on ABS
 * data'), exactly as the script reads it; it is written with the point it was read from, and only while the venue still
 * stands at that point, so a venue moved meanwhile is placed again on its next turn, never from an older point. A venue
 * the service does not answer for stays unplaced, its reason said, and the next turn tries it again; a venue with no
 * point is left to the geocoder that gives it one. No city is named here: every city is a row of city_geography.
 */

export const ABS_ASGS_2021 = 'https://geo.abs.gov.au/arcgis/rest/services/ASGS2021'

/** At most this many venues a turn: five ABS reads each, so a turn's share of the hourly run stays small. */
export const VENUES_PLACED_PER_TURN = 10

/** The ABS layers a placement reads, with each layer's code and name fields (the script's own list). */
export const ABS_LAYERS = {
  UCL: ['ucl_code_2021', 'ucl_name_2021'],
  LGA: ['lga_code_2021', 'lga_name_2021'],
  SAL: ['sal_code_2021', 'sal_name_2021'],
  GCCSA: ['gccsa_code_2021', 'gccsa_name_2021'],
  TR: ['tr_code_2021', 'tr_name_2021'],
} as const
export type AbsLayer = keyof typeof ABS_LAYERS
export type AbsArea = readonly [code: string | null, name: string | null]
export type Placement = Record<AbsLayer, AbsArea>

type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

/** One layer's answer for a point: its area's code and name, or nulls when the point lies in none of its areas. */
export async function absArea(layer: AbsLayer, longitude: number, latitude: number, fetchImpl: Fetch): Promise<AbsArea> {
  const [codeField, nameField] = ABS_LAYERS[layer]
  const url =
    `${ABS_ASGS_2021}/${layer}/FeatureServer/0/query?geometry=${longitude},${latitude}&geometryType=esriGeometryPoint&inSR=4326` +
    `&spatialRel=esriSpatialRelIntersects&outFields=${codeField},${nameField}&returnGeometry=false&f=json`
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`the ABS ${layer} layer answered HTTP ${res.status}`)
  const body = (await res.json()) as { error?: unknown; features?: { attributes?: Record<string, unknown> }[] }
  if (body.error) throw new Error(`the ABS ${layer} layer refused: ${JSON.stringify(body.error).slice(0, 200)}`)
  const a = body.features?.[0]?.attributes
  const text = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v))
  return a ? [text(a[codeField]), text(a[nameField])] : [null, null]
}

/** Every layer's answer for a point. One layer failing fails the placement: a placement is whole or not written. */
export async function placePoint(longitude: number, latitude: number, fetchImpl: Fetch): Promise<Placement> {
  const out = {} as Record<AbsLayer, AbsArea>
  for (const layer of Object.keys(ABS_LAYERS) as AbsLayer[]) out[layer] = await absArea(layer, longitude, latitude, fetchImpl)
  return out
}

export type VenuePoint = {
  id: string
  name: string
  latitude: number | null
  longitude: number | null
  placedAt: string | null
  placedLatitude: number | null
  placedLongitude: number | null
}

/** Whether a venue waits to be placed: it has a point, and no placement was read from that point. Pure. */
export function needsPlacement(v: VenuePoint): boolean {
  if (v.latitude === null || v.longitude === null) return false
  return v.placedAt === null || v.placedLatitude !== v.latitude || v.placedLongitude !== v.longitude
}

export interface PlacementStore {
  /** Every venue not removed, with its point and the point it was last placed from. */
  venues(): Promise<VenuePoint[]>
  /** Writes the placement only while the venue still stands at the point it was read from; false when it has moved. */
  writePlacement(v: { id: string; latitude: number; longitude: number }, p: Placement, at: Date): Promise<boolean>
}

export type PlacementRun = { due: number; placed: number; moved: number; notReached: number; withoutPoint: number; failed: { name: string; why: string }[] }

/**
 * Places the venues waiting for it, oldest placement first and never placed before all, at most `limit` a turn and none
 * started after the deadline. One venue failing never stops the rest; what is not placed stays due for the next turn.
 */
export async function placeUnplacedVenues(
  store: PlacementStore,
  fetchImpl: Fetch,
  opts: { now: Date; deadline: number; limit: number },
): Promise<PlacementRun> {
  const all = await store.venues()
  const due = all.filter(needsPlacement).sort((a, b) => {
    const x = a.placedAt === null ? Number.NEGATIVE_INFINITY : Date.parse(a.placedAt)
    const y = b.placedAt === null ? Number.NEGATIVE_INFINITY : Date.parse(b.placedAt)
    return x === y ? 0 : x < y ? -1 : 1
  })
  const run: PlacementRun = {
    due: due.length,
    placed: 0,
    moved: 0,
    notReached: 0,
    withoutPoint: all.filter((v) => v.latitude === null || v.longitude === null).length,
    failed: [],
  }
  for (const [i, v] of due.entries()) {
    if (i >= opts.limit || Date.now() >= opts.deadline) {
      run.notReached = due.length - i
      break
    }
    const point = { id: v.id, latitude: v.latitude as number, longitude: v.longitude as number }
    try {
      const p = await placePoint(point.longitude, point.latitude, fetchImpl)
      if (await store.writePlacement(point, p, opts.now)) run.placed += 1
      else run.moved += 1
    } catch (error) {
      run.failed.push({ name: v.name, why: error instanceof Error ? error.message : String(error) })
    }
  }
  return run
}

/** The run's words for the phase row and the log. */
export function placementWords(r: PlacementRun): string {
  return (
    `${r.placed} placed of ${r.due} due` +
    (r.moved ? `, ${r.moved} moved meanwhile (placed next turn)` : '') +
    (r.notReached ? `, ${r.notReached} for the next turn` : '') +
    (r.failed.length ? `, ${r.failed.length} not placed (${r.failed.slice(0, 3).map((f) => `${f.name}: ${f.why}`).join('; ')})` : '') +
    (r.withoutPoint ? `; ${r.withoutPoint} without a point` : '')
  )
}

/** The store on the database: venues read a page at a time, a placement written only at the point it was read from. */
export function placementStore(db: SupabaseClient): PlacementStore {
  return {
    async venues() {
      const out: VenuePoint[] = []
      const PAGE = 1000
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db
          .from('venues')
          .select('id, name, latitude, longitude, abs_placed_at, abs_placed_latitude, abs_placed_longitude')
          .is('removed_at', null)
          .order('id')
          .range(from, from + PAGE - 1)
        if (error) throw new Error(`venues could not be read: ${error.message}`)
        for (const v of data ?? []) {
          out.push({
            id: String(v.id),
            name: String(v.name ?? ''),
            latitude: v.latitude === null ? null : Number(v.latitude),
            longitude: v.longitude === null ? null : Number(v.longitude),
            placedAt: (v.abs_placed_at as string | null) ?? null,
            placedLatitude: v.abs_placed_latitude === null ? null : Number(v.abs_placed_latitude),
            placedLongitude: v.abs_placed_longitude === null ? null : Number(v.abs_placed_longitude),
          })
        }
        if ((data ?? []).length < PAGE) return out
      }
    },
    async writePlacement(v, p, at) {
      const { data, error } = await db
        .from('venues')
        .update({
          abs_ucl_code: p.UCL[0],
          abs_ucl_name: p.UCL[1],
          abs_lga_code: p.LGA[0],
          abs_lga_name: p.LGA[1],
          abs_sal_code: p.SAL[0],
          abs_sal_name: p.SAL[1],
          abs_gccsa_code: p.GCCSA[0],
          abs_tr_code: p.TR[0],
          abs_tr_name: p.TR[1],
          abs_placed_at: at.toISOString(),
          abs_placed_latitude: v.latitude,
          abs_placed_longitude: v.longitude,
        })
        .eq('id', v.id)
        .eq('latitude', v.latitude)
        .eq('longitude', v.longitude)
        .select('id')
      if (error) throw new Error(`the placement could not be written: ${error.message}`)
      return (data ?? []).length === 1
    },
  }
}
