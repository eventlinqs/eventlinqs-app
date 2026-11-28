import { describe, expect, it } from 'vitest'
import { pastDaysPrinted } from '@/lib/social/piece-quality'

/*
 * THE DATE CHECK ACROSS AUSTRALIAN FORMS (the PM's 22:55 of 28 November 2026, point 2; C:\dev\EVIDENCE\EL-28NOV\incident\
 * V2-sat-7.md). "SAT 7.30pm" on Sat 28 Nov was read as Saturday 7 November and held the studio's weekend piece. A time is
 * never a date; a date is read in every form a caption prints it, on Melbourne's clock, so a piece posting on its night's
 * own day passes and one posting after it is refused. Red on main: "28/11" was not read at all, and "Sat 7 Dec" was read
 * as Saturday 7 November.
 */
const SAT_28_0715 = new Date('2026-11-27T20:15:00.000Z') // Sat 28 Nov 2026, 07:15 in Melbourne
const SUN_29_0030 = new Date('2026-11-28T13:30:00.000Z') // Sun 29 Nov 2026, 00:30 in Melbourne (still Sat 28 in UTC)
const SUN_06_DEC = new Date('2026-12-05T22:00:00.000Z') // Sun 6 Dec 2026, 09:00 in Melbourne

const over = (texts: string[], now: Date) => pastDaysPrinted(texts, now)

describe('a clock time is never a date', () => {
  it.each(['7.30pm', '7:30pm', '7pm', '19:30', 'SAT 7.30pm', 'SAT 7:30pm', 'Sat 7pm', 'Sat 7 pm', 'Sat 19:30'])('"%s" on Sat 28 Nov is a time', (t) => {
    expect(over([`${t} Michael Charles, Bird's Basement`], SAT_28_0715)).toEqual([])
  })
})

describe('every date form, on the night and after it', () => {
  it('a weekday and a day alone is a date: "SAT 7" on Sat 28 Nov is a day already over', () => {
    expect(over(['SAT 7'], SAT_28_0715)).toEqual(['[night] It prints "SAT 7", a day already over; draw it again for the day it posts.'])
  })

  it('a weekday, a day and a month is read by its month: "Sat 7 Dec" and "Saturday 5 December" are still to come', () => {
    expect(over(['Sat 7 Dec, 8pm'], SAT_28_0715)).toEqual([])
    expect(over(['Saturday 5 December, 8pm'], SAT_28_0715)).toEqual([])
    expect(over(['Saturday 5 December, 8pm'], SUN_06_DEC)).toEqual(['[night] It prints "5 December", a day already over; draw it again for the day it posts.'])
  })

  it('"Sat 28 Nov 7.30pm" passes on its own day and is refused the day after, on Melbourne\'s clock', () => {
    expect(over(['Sat 28 Nov 7.30pm'], SAT_28_0715)).toEqual([])
    expect(over(['Sat 28 Nov 7.30pm'], SUN_29_0030)).toEqual(['[night] It prints "28 Nov", a day already over; draw it again for the day it posts.'])
  })

  it('"28/11" passes on its own day and is refused the day after; a weekday before it reads it too', () => {
    expect(over(['28/11, 7.30pm'], SAT_28_0715)).toEqual([])
    expect(over(['28/11, 7.30pm'], SUN_29_0030)).toEqual(['[night] It prints "28/11", a day already over; draw it again for the day it posts.'])
    expect(over(['Sat 28/11 7.30pm'], SUN_29_0030)).toEqual(['[night] It prints "28/11", a day already over; draw it again for the day it posts.'])
    expect(over(['Tue 1/12'], SAT_28_0715)).toEqual([])
    expect(over(['Fri 27/11/2026'], SAT_28_0715)).toEqual(['[night] It prints "27/11/2026", a day already over; draw it again for the day it posts.'])
  })

  it('a fraction, a rating and open 24/7 are not dates', () => {
    expect(over(['Open 24/7', '1/2 price before 9pm', 'Rated 4/5'], SAT_28_0715)).toEqual([])
  })
})
