import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { standInsFor, type ImageLockRpc } from '@/lib/images/stand-ins'

/*
 * THE US "THEATER" IN ALT TEXT (the PM's 15:46 (8) of 6 December 2026; law 22: Australian English). Production, read only
 * that day: 88 of the 843 licensed stand in photos carried the alt words "Empty theater stage, an illustrative photo",
 * and the homepage (1) and the Melbourne guide (11) served them. Every page learns a night's stand in and its alt words
 * through one door, standInsFor (the card chain and the venue thumbs both ask it); the door now gives the words in
 * Australian English, so no surface can serve the US form, whatever the pool holds. Stand-in database answer, real reader.
 */
const answer = (rows: { event_id: string; image_url: string; alt: string }[]): ImageLockRpc => async () => ({ data: rows, error: null })
const altOf = async (alt: string) => (await standInsFor(['e1'], answer([{ event_id: 'e1', image_url: 'https://x/s.jpg', alt }]))).get('e1')?.alt

describe('a stand in photo\'s alt words reach every page in Australian English', () => {
  it("production's 88: Empty theater stage, an illustrative photo", async () => {
    expect(await altOf('Empty theater stage, an illustrative photo')).toBe('Empty theatre stage, an illustrative photo')
  })

  it('each listed US form, its case kept, whole words only', async () => {
    expect(await altOf('THEATER foyer and Theater seats, a colorful neighborhood')).toBe('THEATRE foyer and Theatre seats, a colourful neighbourhood')
    expect(await altOf('Organized crowd at the convention center, favorite band')).toBe('Organised crowd at the convention centre, favourite band')
    expect(await altOf('Theatergoers in a gallery of jewelry, travelers waiting')).toBe('Theatregoers in a gallery of jewellery, travellers waiting')
  })

  it('a word outside the list, or inside a longer word, is never touched', async () => {
    expect(await altOf('Centerpiece of a coloring book, an illustrative photo')).toBe('Centerpiece of a coloring book, an illustrative photo')
    expect(await altOf('Theatre stage curtain, an illustrative photo')).toBe('Theatre stage curtain, an illustrative photo')
  })

  it('the picture and the night are given as the pool holds them', async () => {
    const got = await standInsFor(['e1', 'e2'], answer([{ event_id: 'e1', image_url: 'https://x/a.jpg', alt: 'Empty theater stage' }]))
    expect([...got]).toEqual([['e1', { imageUrl: 'https://x/a.jpg', alt: 'Empty theatre stage' }]])
  })

  it('one door: nothing in src asks the database for a stand in but standInsFor', () => {
    const root = join(process.cwd(), 'src')
    const askers = (readdirSync(root, { recursive: true }) as string[])
      .filter((f) => /\.(ts|tsx)$/.test(f) && !f.replace(/\\/g, '/').startsWith('types/'))
      .filter((f) => /['"]event_stand_ins_for['"]/.test(readFileSync(join(root, f), 'utf8')))
      .map((f) => f.replace(/\\/g, '/'))
    expect(askers).toEqual(['lib/images/stand-ins.ts'])
  })
})
