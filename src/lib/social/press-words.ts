/**
 * A REFUSAL IN PLAIN WORDS (Lawal's command of 5 December 2026, 10:14, section 27: "Display meaningful success, failure and
 * progress feedback ... Do not leave the founder wondering whether a button worked"). The checks write their reasons for the
 * record ('[intake] [facts] Vince Jones- JL Room: not read as a public night still to come (published, public, not ended,
 * not sold out, in a guide city).', the line his 10:14 press returned at the top of the page); the press says each one once,
 * as a sentence a person reads beside the piece, the record keeping the full reason. Pure.
 */

const TAGS = /^(?:\s*\[[a-z0-9 _-]+\]\s*)+/i

/** One reason as one plain sentence. */
export function pressRefusalWord(reason: string): string {
  const facts = /\[facts\]\s*(.+?): not read as a public night still to come/.exec(reason)
  if (facts) return `${facts[1].trim()} is no longer a public night still to come (it has ended, sold out or been taken off sale), so it cannot be promoted.`
  if (/\[timing\] EXPIRED/.test(reason)) return 'Its time to post has passed.'
  const words = /\[language\] "(.+?)" is not correct English/.exec(reason)
  if (words) return `The words "${words[1]}" need correcting.`
  const file = /^Slide (\d+) is the approved file .+?, not yet looked at/.exec(reason)
  if (file) return `Slide ${file[1]} has not passed a check of its finished file yet.`
  if (/does not list it, so the post would send people to a page without it|\[destination\]/.test(reason)) return 'Its link does not lead to a page listing every night it shows.'
  if (/no approved, (?:unexpired|current) licence|\[rights\]/i.test(reason)) return 'A photograph in it has no current permission.'
  const bare = reason.replace(/^The code in force would draw it again:\s*/, '').replace(TAGS, '').replace(/\s+/g, ' ').trim()
  if (!bare) return 'A check did not pass.'
  return /[.?]$/.test(bare) ? bare : `${bare}.`
}

/** Every reason, each said once, in the order the checks gave them. */
export function pressRefusalWords(reasons: readonly string[]): string {
  const said = [...new Set(reasons.map(pressRefusalWord))]
  return said.length === 0 ? 'A check did not pass.' : said.join(' ')
}

/**
 * A checked approval's one line of refusal ('Not approved yet: ' and its reasons joined by spaces, store.ts
 * approvePieceChecked), said plainly: split where a sentence ends and the next reason begins (a tag, the code in force, a
 * slide), each said once. For the page only; the record keeps the line whole.
 */
export function pressRefusalLine(line: string): string {
  return pressRefusalWords(line.replace(/^Not approved yet:\s*/, '').split(/(?<=\.)\s+(?=\[|The code in force|Slide \d)/))
}
