/**
 * THE READER BEHIND scripts/guards/no-joined-words-at-a-block.mjs (the PM's 15:46 (8) of 6 December 2026: "site text:
 * joined words before block spans"). Production served the homepage's promotion headings as `Find what's on<span
 * class="block ...">near you</span>`: two lines for the eye, one word, "onnear", for a search snippet, a link preview, a
 * copy and paste and a reader that takes the heading's text. JSX drops a line break and its indentation between a word and
 * the element after it; `{' '}` keeps a space the eye never sees at the end of a line. The first case is that heading as
 * production served it; the rest are the shapes the guard must leave alone, each a real shape out of this repository.
 */
import { describe, expect, it } from 'vitest'
import { joinedWordsIn, renderedJsxText } from '../../../scripts/guards/no-joined-words-at-a-block.mjs'

const file = (body: string) => `export function Piece({ s, children }: { s: { title: string; accent: string }; children: unknown }) {\n  return (\n${body}\n  )\n}\n`
const judge = (body: string) => joinedWordsIn('piece.tsx', file(body)) as { line: number; words: string; where: string }[]

describe('a word and an element that starts its own line, with no space kept', () => {
  it('the promotion heading as production served it: one place, before the block', () => {
    const found = judge(`    <h2 className="font-headline text-4xl">
      {s.title}
      <span className="block text-[var(--brand-accent)]">{s.accent}</span>
    </h2>`)
    expect(found).toEqual([{ line: 4, words: '{s.title}', where: 'before a block' }])
  })

  it("the same heading with the space kept by {' '} passes", () => {
    expect(judge(`    <h2 className="font-headline text-4xl">
      {s.title}{' '}
      <span className="block text-[var(--brand-accent)]">{s.accent}</span>
    </h2>`)).toEqual([])
  })

  it('words after a block, and a label over a block, are found too', () => {
    const found = judge(`    <p>
      <span className="block">Line one</span>
      Line two
      <label className="text-sm">
        For
        <select className="mt-1 block"><option>A night</option></select>
      </label>
    </p>`)
    expect(found.map((f) => `${f.words} ${f.where}`)).toEqual(['Line two after a block', 'For before a block'])
  })

  it('a display at a breakpoint starts its own line as well', () => {
    expect(judge(`    <p>
      Price
      <span className="hidden md:flex">From $20</span>
    </p>`)).toHaveLength(1)
  })

  it('a space kept on the same line passes', () => {
    expect(judge('    <h2>Find what is on <span className="block">near you</span></h2>')).toEqual([])
  })

  it('an element that carries no words joins none: an icon, a dot, or what aria-hidden takes from a reader', () => {
    expect(judge(`    <p className="flex items-center">
      <span aria-hidden className="relative flex h-2 w-2"><span className="inline-flex h-2 w-2" /></span>
      Live now, real event, real sales
      <span className="flex h-16 w-16"><svg viewBox="0 0 20 20" /></span>
      {s.title}
      <span aria-hidden className="block">Hidden words</span>
    </p>`)).toEqual([])
  })

  it('an inline element keeps the words visibly joined, so it is a layout question, never this one', () => {
    expect(judge(`    <p>
      Words
      <span className="inline-flex">More</span>
    </p>`)).toEqual([])
  })

  it('a name that holds an element is not words: children, and a name this file gives an element', () => {
    expect(judge(`    <div>
      <div className="block">A card</div>
      {children}
    </div>`)).toEqual([])
    const withName = `const overlay = <div className="fixed">Search</div>\n${file(`    <div>
      <button className="flex">Search events</button>
      {overlay}
    </div>`)}`
    expect(joinedWordsIn('piece.tsx', withName)).toEqual([])
  })
})

describe('JSX text as JSX renders it', () => {
  it('drops a line break and its indentation, keeps a space on the line', () => {
    expect(renderedJsxText('\n      Find what is on\n      ')).toBe('Find what is on')
    expect(renderedJsxText('Find what is on ')).toBe('Find what is on ')
    expect(renderedJsxText('\n  One\n  two\n')).toBe('One two')
    expect(renderedJsxText('\n    \n  ')).toBe('')
  })
})
