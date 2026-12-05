import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RestsOn } from '@/lib/creative/intake'
import { postTitle, type CampaignNight, type Slide } from '@/lib/social/campaign'
import { briefIdOf, policyDrawnFiles, storyBriefIdOf, storyFileName, slideFileName } from '@/lib/social/carousel-make'
import { carouselNightOf } from '@/lib/social/city-carousel'
import { cityStoryDesign, storyPostAt } from '@/lib/social/city-story'
import { goHop } from '@/lib/social/go-hop'
import { languageFaults, PIECE_RULES_SINCE } from '@/lib/social/piece-quality'
import { policyRefusals } from '@/lib/social/store'

/*
 * LAWAL'S 'EL SOCIAL POLICY: b' (5 December 2026, founder actions item 2). Red on c7841aa6b, where the standing policy
 * found nothing it may publish every day since 23 November (production, 5 Dec 02:16): every file the server drew itself
 * was refused as 'not yet looked at' (731 refusals in 7 days), and organisers' own titles were held by the English check
 * (114: 'MWIJF- Annwen Roberts Quintet', 'Chanukah - Pillars of Light 2026', and 'The Comedy Festival, The Basement' read
 * as a name said twice). Now a file the server drew on our own design or the city's licensed photograph passes on its
 * own intake record, and a night's title is corrected before the English check reads it.
 */
const STORAGE = 'https://gndnldyfudbytbboxesk.supabase.co'
const ORIGIN = 'https://www.eventlinqs.com.au'
const FOLDER = '0f6c2d8e-4b1a-4c7e-9d3f-2a5b6c7d8e9f'
const fileUrl = (name: string, host = STORAGE) => `${host}/storage/v1/object/public/event-images/creative/${FOLDER}/${name}`
const WEEK = '2026-12-07'
const DAY = '2026-12-04'
const own: RestsOn = { kind: 'own_design' }
const city: RestsOn = { kind: 'city_photo', assetId: '11111111-1111-4111-8111-111111111111' }
const asset: RestsOn = { kind: 'asset', assetId: '22222222-2222-4222-8222-222222222222' }
const artwork: RestsOn = { kind: 'organiser_artwork', assetId: '33333333-3333-4333-8333-333333333333' }
const FRESH = new Date(Date.parse(PIECE_RULES_SINCE) + 60_000).toISOString()

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL_PREVIEW', '')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', STORAGE)
})
afterEach(() => vi.unstubAllEnvs())

const carouselRecord = (briefId = briefIdOf('melbourne', WEEK)) => ({
  briefId,
  images: [
    { url: fileUrl(slideFileName('melbourne', WEEK, 1)), restsOn: city },
    { url: fileUrl(slideFileName('melbourne', WEEK, 2)), restsOn: own },
    { url: fileUrl(slideFileName('melbourne', WEEK, 3)), restsOn: asset },
    { url: fileUrl(slideFileName('melbourne', WEEK, 4)), restsOn: artwork },
  ],
})
const fileSlide = (url: string) => ({ t: 'file', composition: 'close', url, format: 'feed', eventId: null, startDate: null }) as Slide

describe("the files the standing policy passes on their own record (policy b)", () => {
  it("passes the cover on the city's licensed photograph, a slide on our own design and a night's permitted photograph; never an organiser's artwork", () => {
    const passed = policyDrawnFiles(carouselRecord())
    expect([...passed].sort()).toEqual([1, 2, 3].map((i) => fileUrl(slideFileName('melbourne', WEEK, i))).sort())
    expect(passed.has(fileUrl(slideFileName('melbourne', WEEK, 4)))).toBe(false)
  })

  it("passes the daily story's frame, drawn on the city's licensed photograph", () => {
    const url = fileUrl(storyFileName('melbourne', DAY))
    expect([...policyDrawnFiles({ briefId: storyBriefIdOf('melbourne', DAY), images: [{ url, restsOn: city }] })]).toEqual([url])
  })

  it('passes nothing from a record another hand made, even with files named alike (the studio, whose rows default to own design)', () => {
    expect(policyDrawnFiles(carouselRecord('5b1f0c2a-9d8e-4f7a-b6c5-d4e3f2a1b0c9')).size).toBe(0)
    // The brief of another week does not cover this week's files.
    expect(policyDrawnFiles(carouselRecord(briefIdOf('melbourne', '2026-11-30'))).size).toBe(0)
  })

  it('passes nothing outside our own storage, nothing for a city the server does not make, and nothing with no record', () => {
    const r = carouselRecord()
    expect(policyDrawnFiles({ ...r, images: r.images.map((i) => ({ ...i, url: i.url.replace(STORAGE, 'https://elsewhere.example.com') })) }).size).toBe(0)
    const geelong = { briefId: briefIdOf('geelong', WEEK), images: [{ url: fileUrl(slideFileName('geelong', WEEK, 1)), restsOn: city }] }
    expect(policyDrawnFiles(geelong).size).toBe(0)
    expect(policyDrawnFiles(null).size).toBe(0)
  })

  it("the bar passes those files and still refuses the organiser's artwork slide and any file it was not given", () => {
    const r = carouselRecord()
    const slides = r.images.map((i) => fileSlide(i.url))
    const caption = 'A week in Melbourne, picked for you \u{1F3B6}\n\u{1F4CD} Melbourne\n\u{1F4C5} Monday 7 to Sunday 13 December\nSend this to who you\'re going with. Link in bio.\n\n#Melbourne #MelbourneEvents #EventLinqs'
    const rev = { slides, caption, versions: { instagram: { caption }, facebook: { caption } } as never }
    const fileRefusals = (out: string[]) => out.filter((x) => x.includes('not yet looked at'))
    expect(fileRefusals(policyRefusals(rev, FRESH, policyDrawnFiles(r)))).toEqual([`Slide 4 is the approved file ${slideFileName('melbourne', WEEK, 4)}, not yet looked at and passed as printing no photo credit.`])
    // THE INCIDENT, REPRODUCED: without the record every server drawn file is refused, as on production since 23 November.
    expect(fileRefusals(policyRefusals(rev, FRESH))).toHaveLength(4)
  })

  it('the policy and its dry run both read the record before the bar', async () => {
    const { readFileSync } = await import('node:fs')
    const store = readFileSync('src/lib/social/store.ts', 'utf8').replace(/\r\n/g, '\n')
    const dry = store.slice(store.indexOf('export async function standingPolicyDryRun('), store.indexOf('export function policyRefusals('))
    expect(dry).toContain('policyRefusals(rev, await drawnAtOf(db, p.id, rev), await policyFilesOf(db, p.id))')
    const policy = store.slice(store.indexOf('export async function approveUnderStandingPolicy('), store.indexOf('export type Redrawn'))
    expect(policy).toContain('policyRefusals(rev, await drawnAtOf(db, pieceId, rev), await policyFilesOf(db, pieceId))')
  })
})

let n = 0
const night = (o: { title: string; venue: string; start: Date }): CampaignNight => {
  n += 1
  return {
    eventId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    slug: `policy-b-night-${n}`,
    title: o.title,
    startDate: o.start.toISOString(),
    endDate: new Date(o.start.getTime() + 2 * 3_600_000).toISOString(),
    timezone: 'Australia/Melbourne',
    citySlug: 'melbourne',
    cityName: 'Melbourne',
    venueName: o.venue,
    placeName: o.venue,
    venueId: null,
    host: null,
    organiser: null,
    categorySlug: 'music',
    categoryName: 'Music',
    summary: null,
    approvedPhotoUrl: null,
    photoCredit: null,
    cta: { state: 'paid_external', action: 'Get tickets', scan: 'Scan for tickets', ticketingByEventLinqs: false, freeEntry: false, registrationRequired: false, where: `seller${n}.example.com`, chip: null },
    priceLine: 'From $30',
  } as CampaignNight
}

describe("a night's own title is corrected before the English check (policy b)", () => {
  it("writes production's December titles with a colon, and the English check passes them", () => {
    const cases: [string, string, string][] = [
      ['MWIJF- Annwen Roberts Quintet + The MWIJF Festival Sextet- JL Room', 'JazzLab', 'MWIJF: Annwen Roberts Quintet + The MWIJF Festival Sextet'],
      ['Chanukah - Pillars of Light 2026', 'Federation Square', 'Chanukah: Pillars of Light 2026'],
      ['Rob Jones- JL Room', 'JazzLab', 'Rob Jones'],
      ['Luka Šulić', 'Hamer Hall', 'Luka Šulić'],
    ]
    for (const [raw, venue, want] of cases) {
      const t = postTitle(raw, venue)
      expect(t, raw).toBe(want)
      expect(languageFaults([`Mon 7 Dec: ${t}, ${venue}`]), raw).toEqual([])
    }
    // Red before: the raw titles were held.
    expect(languageFaults(['Mon 7 Dec: MWIJF- Annwen Roberts Quintet, JazzLab']).length).toBeGreaterThan(0)
  })

  it("the carousel and the story print the corrected title and keep the source's own", () => {
    const raw = 'MWIJF- Annwen Roberts Quintet'
    const c = carouselNightOf(night({ title: raw, venue: 'JazzLab', start: new Date('2026-12-08T09:00:00Z') }))
    expect(c.title).toBe('MWIJF: Annwen Roberts Quintet')
    expect(c.sourceTitle).toBe(raw)
    const band = storyPostAt(DAY).getTime()
    const picks = [0, 1, 2, 3].map((i) => night({ title: i === 0 ? raw : `Story Night ${i}`, venue: `Hall ${i}`, start: new Date(band + (2.5 + i * 0.5) * 3_600_000) }))
    const d = cityStoryDesign({ city: { slug: 'melbourne', name: 'Melbourne' }, nights: picks, day: DAY, origin: ORIGIN, hop: goHop(ORIGIN, 'facebook'), tags: ['#Melbourne', '#MelbourneEvents', '#EventLinqs'], cityPhoto: { url: `${ORIGIN}/social/cities/melbourne-city-circle-tram.jpg`, credit: 'Photo: Dietmar Rabich, CC BY-SA 4.0' } })
    expect(d).not.toBeNull()
    const words = `${d?.captions.instagram ?? ''}\n${d?.captions.facebook ?? ''}`
    expect(words).not.toContain('MWIJF-')
    expect(languageFaults(words.split('\n')).filter((f) => f.includes('not correct English'))).toEqual([])
  })

  it("never reads an article as a name said twice, and still finds a name said twice", () => {
    expect(languageFaults(['Fri 4 Dec: Big Laughs, The Comedy Festival, The Basement'])).toEqual([])
    expect(languageFaults(['Sat 5 Dec: Night Market, Geelong, Geelong']).length).toBeGreaterThan(0)
  })
})
