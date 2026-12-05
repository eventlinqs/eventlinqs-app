/**
 * EVERY FIELD A LETTER USES HAS ITS CLASS (lessons register row 90; Lawal, 5 December 2026, 23:55, through the PM's 00:00
 * of 6 December (1): "the engine classes every input a letter uses as essential (the address and its basis, the
 * organiser's identity, the event a letter names), optional (city, website, photos, a view count) or recoverable; an
 * optional field missing changes the letter or its timing ... and never refuses it; a recoverable field is looked for on
 * the organiser's own pages and recorded with its source, never invented; an essential field missing or an authority or
 * safety boundary holds with its reason and next check").
 *
 * THE CAUSE IT ANSWERS. The general first letter (acq_first) names the organiser's city twice: "a great addition to our
 * [city] events guide" and "eventlinqs.com.au/city/[city]". An organiser no road placed in a city (./organiser-city.ts)
 * was refused at four doors: the planner's cohort (SKIP.noCity), the pool's count (./acq-pool.ts), the basis pool's record
 * (./basis-pool.ts engineCheck) and the engine's re-read (./engine-recheck.ts, "no road places the organiser in a guide
 * city yet"). On 5 December eight organisers with cleared addresses waited for Monday that way, every one found on a page
 * outside EventLinqs (EVIDENCE/EL-5DEC/acquisition/nocity-roads-out.txt).
 *
 * THE RULE NOW. The city is recoverable first (the basis pool reads it from the organiser's own pages and records the page
 * and its words, ./own-city.ts), and optional after: when no road has it, the letter goes without the words that carry it,
 * exactly the WITHOUT words below, removed in order, and nothing else of Lawal's approved text changes ("our events guide",
 * "eventlinqs.com.au"); its sending window falls back to Melbourne (./sender.ts). The standing approval check
 * (./self-queue.ts standingClear, and the gateway's gateway.py standing_clear in step) accepts the approved text whole or
 * with exactly those words removed, never half of them. A known city outside the four guide cities is not a missing field:
 * that organiser stays outside the general letter's cohort, as Lawal named its cities on 18 November 2026.
 *
 * Reversal condition: a letter that clears with a sentence changed beyond the WITHOUT words, or an organiser placed in a
 * city outside the four that is written to under the general letter.
 */

export type FieldClass = 'essential' | 'optional'

export type LetterField = {
  readonly class: FieldClass
  /** Why it is in its class, in the words of the ruling or the template it serves. */
  readonly why: string
  /** For an optional field: the template's exact words that go with it, removed in this order when it is missing. */
  readonly without?: readonly string[]
  /** For a recoverable field: where the engine looks for it before it is treated as missing. */
  readonly recoveredFrom?: string
}

/** Every field an approved template names (./self-queue.ts FIELD_FORMS), with its class. */
export const LETTER_FIELDS: Readonly<Record<string, LetterField>> = {
  organiser: { class: 'essential', why: "the organiser's identity: the greeting and the letter's first line are theirs" },
  'unsubscribe link': { class: 'essential', why: 'the functional unsubscribe facility every commercial message carries' },
  city: {
    class: 'optional',
    why: "Lawal's 23:55: city is optional; the letter goes without it and its window falls back to Melbourne",
    without: ['/city/[city]', '[city] '],
    recoveredFrom: "the organiser's own pages, recorded with the page and its words (./own-city.ts, ./basis-pool.ts)",
  },
  'city slug': { class: 'optional', why: "the city's form inside the guide link; it goes and comes with the city" },
  'what they run, or events': { class: 'optional', why: "its fill is the template's own word, 'events': nothing is claimed that was not read" },
  listings: { class: 'essential', why: "the source ask names the listings it asks about" },
  site: { class: 'essential', why: 'the source ask names the website whose events it would include' },
  ask: { class: 'essential', why: "the source ask's one question is the letter" },
  'first name': { class: 'essential', why: "a reply's greeting is to the verified recipient by name" },
  'thread subject': { class: 'essential', why: 'a reply answers its own thread' },
  provider: { class: 'essential', why: "a reply names the ticketing provider in their own words" },
}

/** The template text without an optional field: its WITHOUT words removed in order. Unchanged for any other field. */
export function withoutField(text: string, field: string): string {
  const words = LETTER_FIELDS[field]?.class === 'optional' ? LETTER_FIELDS[field]?.without ?? [] : []
  let out = text
  for (const w of words) out = out.split(w).join('')
  return out
}

const named = (text: string, field: string): boolean => text.toLowerCase().includes(`[${field}]`)

/**
 * The forms of an approved template a letter may take: whole, and, for each optional field it names with WITHOUT words,
 * without that field, when removing those words leaves the field unnamed (a template that names it anywhere else has no
 * such form: fail closed). Pure.
 */
export function approvedForms(subject: string, body: string): { readonly without: string | null; readonly subject: string; readonly body: string }[] {
  const forms: { without: string | null; subject: string; body: string }[] = [{ without: null, subject, body }]
  for (const [field, f] of Object.entries(LETTER_FIELDS)) {
    if (f.class !== 'optional' || !f.without || f.without.length === 0) continue
    if (!named(subject, field) && !named(body, field)) continue
    const s = withoutField(subject, field)
    const b = withoutField(body, field)
    if (named(s, field) || named(b, field)) continue
    forms.push({ without: field, subject: s, body: b })
  }
  return forms
}

/** The template a letter is rendered from when an optional field has no value: that field's words taken out. Pure. */
export function templateForFields(
  text: string,
  fields: Readonly<Record<string, string | null | undefined>>,
): { readonly text: string; readonly without: readonly string[] } {
  let out = text
  const gone: string[] = []
  for (const [field, f] of Object.entries(LETTER_FIELDS)) {
    if (f.class !== 'optional' || !f.without || f.without.length === 0 || !named(out, field)) continue
    const v = fields[field]
    if (typeof v === 'string' && v.trim().length > 0) continue
    const next = withoutField(out, field)
    if (named(next, field)) continue
    out = next
    gone.push(field)
  }
  return { text: out, without: gone }
}
