import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IntakeInput } from '@/lib/creative/intake'
import { postTitle, rowLine, titleNamesPlace, withPostTitle, type CampaignCity, type CampaignNight } from '@/lib/social/campaign'
import { makeDailyStories, type CarouselDeps } from '@/lib/social/carousel-make'
import { carouselCaption, nightLineOf } from '@/lib/social/city-carousel'
import { storyPostAt } from '@/lib/social/city-story'
import { languageFaults } from '@/lib/social/piece-quality'

/*
 * THE ENGINE DRAWS WHAT ITS OWN GATE PASSES (the PM's 06:40 of 6 December 2026; car 23). Read on production that morning:
 * every social schedule row since 4 December read "0 eligible under the standing policy; refused: The code in force would
 * draw it again", and emailed hello@ asking Lawal to approve. The refused pieces were the engine's own carousel and story,
 * and their faults were language faults the engine drew itself: the carousel maker read the nights without the one title
 * cleaner the planner applies at its entry (campaign.ts planCampaignWeek), so both its caption writers printed the raw
 * title (city-carousel.ts carouselCaption, city-story.ts cityStoryDesign). The eight titles and places below are
 * production's own, from the maker's records of 23 November to 6 December 2026, each refused as the maker wrote it.
 * Seven were the maker's to cure (it printed the raw title); one was the gate's own, which refused the article
 * repeated across a comma, correct English: each line is held to its own cure.
 */
const PRODUCTION: readonly { readonly title: string; readonly venue: string; readonly cure: 'maker' | 'gate' }[] = [
  { title: 'Transients: Anderson/McLean Davies/Keller- JL Room', venue: 'The JazzLab', cure: 'maker' },
  { title: 'KIN - Lotte Betts-Dean and Joseph Havlat', venue: 'Melbourne Recital Centre', cure: 'maker' },
  { title: 'The JazzLab Jams - Hosted by The Hue Blanes Trio- JL Room', venue: 'The JazzLab', cure: 'maker' },
  { title: 'Comedy Republic Main Stage', venue: 'Comedy Republic', cure: 'maker' },
  { title: 'Adam Richard & 5 Special Guests from The Comedy Festival', venue: "The Comic's Lounge", cure: 'gate' },
  { title: 'Vince Jones- JL Room', venue: 'The JazzLab', cure: 'maker' },
  { title: 'Chanukah - Pillars of Light 2026', venue: 'Federation Square', cure: 'maker' },
  { title: 'MWIJF- Annwen Roberts Quintet + The MWIJF Festival Sextet- JL Room', venue: 'The JazzLab', cure: 'maker' },
]

const STORAGE = 'https://gndnldyfudbytbboxesk.supabase.co'
const DAY = '2026-11-26'
const BAND = storyPostAt(DAY)
const H = 3_600_000
let k = 0
const night = (title: string, venue: string, hoursAfterBand: number): CampaignNight => {
  k += 1
  const start = new Date(BAND.getTime() + hoursAfterBand * H)
  return {
    eventId: `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`,
    slug: `gate-night-${k}`,
    title,
    startDate: start.toISOString(),
    endDate: new Date(start.getTime() + 2 * H).toISOString(),
    timezone: 'Australia/Melbourne',
    citySlug: 'melbourne',
    cityName: 'Melbourne',
    venueName: venue,
    placeName: venue,
    venueId: null,
    host: null,
    organiser: null,
    categorySlug: 'music',
    categoryName: 'Music',
    summary: null,
    approvedPhotoUrl: null,
    photoCredit: null,
    cta: { state: 'paid_external', action: 'Get tickets', scan: 'Scan for tickets', ticketingByEventLinqs: false, freeEntry: false, registrationRequired: false, where: `seller${k}.example.com`, chip: null },
    priceLine: 'From $30',
  } as CampaignNight
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL_PREVIEW', '')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', STORAGE)
})
afterEach(() => vi.unstubAllEnvs())

describe('the titles the engine draws', () => {
  it('reads a separator written with a space on one side as the separator it is, and keeps a hyphenated word', () => {
    expect(postTitle('MWIJF- Annwen Roberts Quintet + The MWIJF Festival Sextet- JL Room', 'The JazzLab')).toBe('MWIJF: Annwen Roberts Quintet + The MWIJF Festival Sextet')
    expect(postTitle('Chanukah - Pillars of Light 2026', 'Federation Square')).toBe('Chanukah: Pillars of Light 2026')
    expect(postTitle('Vince Jones- JL Room', 'The JazzLab')).toBe('Vince Jones')
    expect(postTitle('KIN - Lotte Betts-Dean and Joseph Havlat', 'Melbourne Recital Centre')).toBe('KIN: Lotte Betts-Dean and Joseph Havlat')
    expect(postTitle('Spider-Man Live', null)).toBe('Spider-Man Live')
  })

  it('names a place only where its title does not already name it', () => {
    expect(nightLineOf({ title: 'Comedy Republic Main Stage', placeName: 'Comedy Republic', venueName: 'Comedy Republic' })).toBe('Comedy Republic Main Stage')
    expect(nightLineOf({ title: 'Vince Jones', placeName: 'The JazzLab', venueName: 'The JazzLab' })).toBe('Vince Jones, The JazzLab')
    expect(nightLineOf({ title: 'Republican Comedy', placeName: 'Comedy Republic', venueName: 'Comedy Republic' })).toBe('Republican Comedy, Comedy Republic')
    expect(nightLineOf({ title: 'Jazz Late', placeName: null, venueName: null })).toBe('Jazz Late')
    expect([titleNamesPlace("The Comic's Lounge Late Show", "The Comic's Lounge"), titleNamesPlace('Republican Comedy', 'Comedy Republic')]).toEqual([true, false])
    // The planner's own rows (campaign.ts rowLine) by the same rule: found by the class search of 6 December 2026.
    expect(rowLine(night('Comedy Republic Main Stage', 'Comedy Republic', 3))).toMatch(/: Comedy Republic Main Stage$/)
    expect(rowLine(night('Vince Jones', 'The JazzLab', 3))).toMatch(/: Vince Jones, The JazzLab$/)
  })

  it('refuses a word repeated across a comma, never the article', () => {
    expect(languageFaults(["Adam Richard & 5 Special Guests from The Comedy Festival, The Comic's Lounge"])).toEqual([])
    expect(languageFaults(['Geelong Arts Centre, Geelong'])).toEqual(['[language] "Geelong Arts Centre, Geelong" is not correct English; write it again.'])
  })

  it("passes every one of production's refused lines as the maker now writes them, each refused as it wrote them before", () => {
    for (const p of PRODUCTION) {
      const n = withPostTitle(night(p.title, p.venue, 3))
      // The maker's seven stay refused as it wrote them then; the gate's one, correct English, passes as written then.
      if (p.cure === 'maker') expect(languageFaults([`${p.title}, ${p.venue}`]), p.title).not.toEqual([])
      else expect(languageFaults([`${p.title}, ${p.venue}`]), p.title).toEqual([])
      expect(languageFaults([nightLineOf(n)]), nightLineOf(n)).toEqual([])
      expect(n.sourceTitle).toBe(p.title)
    }
    const nights = PRODUCTION.map((p, i) => ({ ...withPostTitle(night(p.title, p.venue, 3 + i)), free: false, categoryName: 'Music', relationship: null }))
    const caption = carouselCaption({ city: 'Melbourne', postAt: BAND, nights, platform: 'instagram', hop: 'https://www.eventlinqs.com.au/go/x', tags: ['#MelbourneEvents'] })
    expect(languageFaults(caption.split('\n'))).toEqual([])
  })
})

describe("the maker's own record", () => {
  const city: CampaignCity = { slug: 'melbourne', name: 'Melbourne' }
  const thursday = new Date('2026-11-25T19:40:00Z')
  const fakeDb = (had: { state: string; piece_id: string | null }[]) =>
    ({
      from: (table: string) => {
        const q = {
          select: () => q,
          eq: () => Promise.resolve({ data: table === 'creative_intake' ? had : [], error: null }),
          in: () => Promise.resolve({ data: table === 'social_assets' ? [{ id: 'city-1' }] : [], error: null }),
        }
        return q
      },
    }) as never

  it('prints the cleaned titles in its captions and keeps the listing\'s own in its facts', async () => {
    const handed: IntakeInput[] = []
    const deps: CarouselDeps = {
      readCities: async () => [city],
      readNights: async () => [night('Vince Jones- JL Room', 'The JazzLab', 3), night('Comedy Republic Main Stage', 'Comedy Republic', 4)],
      pictures: async () => new Map([[0, { url: `${STORAGE}/city.jpg`, assetId: 'city-1', kind: 'photo' as const }]]),
      render: async () => new Uint8Array([0xff, 0xd8]),
      store: async (path) => `${STORAGE}/storage/v1/object/public/event-images/${path}`,
      intake: async (input) => {
        handed.push(input)
        return { state: 'handed_off', pieceId: 'p1', faults: [] }
      },
    }
    const out = await makeDailyStories(fakeDb([]), { now: thursday, deps })
    expect(out).toEqual([expect.objectContaining({ state: 'made' })])
    const record = handed[0]
    for (const net of ['instagram', 'facebook'] as const) {
      expect(languageFaults(record.captions[net]?.split('\n') ?? []), net).toEqual([])
      expect(record.captions[net]).toContain('Vince Jones, The JazzLab')
      expect(record.captions[net]).not.toContain('JL Room')
    }
    expect(record.facts.map((f) => f.title).sort()).toEqual(['Comedy Republic Main Stage', 'Vince Jones- JL Room'])
  })
})
