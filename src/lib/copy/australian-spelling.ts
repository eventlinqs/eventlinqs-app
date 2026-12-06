/**
 * AUSTRALIAN ENGLISH IN WORDS WE KEEP FROM ELSEWHERE (the PM's 15:46 (8) of 6 December 2026: the US "theater" in alt text;
 * law 22: the English a visitor reads is Australian English). Production, read only that day: 88 of the 843 licensed
 * stand in photos (stand_in_photos.alt) carried the alt words "Empty theater stage, an illustrative photo", made from
 * their recorded subject "empty theater stage", and the homepage (1) and the Melbourne guide (11) served them as alt
 * text. Words a person of ours writes are written in Australian English; words that arrive from a stock
 * library's description pass through here before a visitor reads them.
 *
 * Whole words only, the case of each kept (Theater, THEATER, theater), from a fixed list of US forms with one Australian
 * form each. A word outside the list is never guessed at: a proper name such as a venue's is the venue's own, and this is
 * used only on our own descriptions of stock photographs, never on an organiser's words (law 39). Pure.
 */
const US_TO_AU: readonly (readonly [string, string])[] = [
  ['theatergoers', 'theatregoers'],
  ['theatergoer', 'theatregoer'],
  ['theaters', 'theatres'],
  ['theater', 'theatre'],
  ['centers', 'centres'],
  ['center', 'centre'],
  ['colorful', 'colourful'],
  ['colored', 'coloured'],
  ['colors', 'colours'],
  ['color', 'colour'],
  ['favorites', 'favourites'],
  ['favorite', 'favourite'],
  ['neighborhoods', 'neighbourhoods'],
  ['neighborhood', 'neighbourhood'],
  ['organizers', 'organisers'],
  ['organizer', 'organiser'],
  ['organized', 'organised'],
  ['organizing', 'organising'],
  ['organizes', 'organises'],
  ['organize', 'organise'],
  ['organizations', 'organisations'],
  ['organization', 'organisation'],
  ['jewelry', 'jewellery'],
  ['travelers', 'travellers'],
  ['traveler', 'traveller'],
  ['traveling', 'travelling'],
]

const AU = new Map(US_TO_AU)
const US_WORD = new RegExp(`\\b(${US_TO_AU.map(([us]) => us).join('|')})\\b`, 'gi')

function inCaseOf(found: string, au: string): string {
  if (found === found.toUpperCase()) return au.toUpperCase()
  if (found[0] === found[0].toUpperCase()) return au[0].toUpperCase() + au.slice(1)
  return au
}

/** The words with each listed US form in its Australian form, the case kept. Pure. */
export function australianSpelling(words: string): string {
  return words.replace(US_WORD, (found) => inCaseOf(found, AU.get(found.toLowerCase()) ?? found))
}
