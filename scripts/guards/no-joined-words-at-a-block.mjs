/**
 * GUARD: NO WORDS JOINED AT A BLOCK (the PM's 15:46 (8) of 6 December 2026: "site text: joined words before block spans").
 *
 * Found on production that day: the homepage's promotion headings rendered as `Find what's on<span class="block ...">near
 * you</span>`. JSX drops a line break and its indentation between a word and the element after it, so the two words sit
 * on two lines for the eye (the span is a block) and are one word, "onnear", for everything that reads the text itself:
 * a search snippet, a link preview, a copy and paste, and a reader that takes the heading's text. The cure is a space the
 * JSX keeps, `{' '}`, which the eye never sees at the end of a line.
 *
 * This reads every .tsx under src/ as TypeScript and judges each run of siblings the way JSX renders it: text with its
 * line breaks cleaned as JSX cleans them, a `{...}` that yields words (no element inside it), and an element whose
 * className sets a display that starts its own line (block, flex, grid, table, flow-root, list-item, at any breakpoint).
 * A word and such an element meeting with no space kept between them, either way round, fails. The admin console is
 * EL ADMIN's (the PM's 15:58 and 16:18 of 6 December 2026) and is named to that window, not judged here.
 *
 *   node scripts/guards/no-joined-words-at-a-block.mjs
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const ts = require('typescript')

const TAG = '[no-joined-words-at-a-block]'
const ROOT = process.cwd()
const SRC = join(ROOT, 'src')
const NOT_JUDGED = ['src/app/admin/', 'src/components/admin/']
// Reviewed, printed on every run: a name this reader cannot see holds an element. Each entry must still match, or it is taken off.
const REVIEWED = new Map([
  ['src/components/listings/organiser-media-forms.tsx|{line}', "line is the section's StatusLine element (src/components/ui/section-answers.tsx useAnswerFor), never bare words"],
  ['src/components/listings/venue-media-forms.tsx|{line}', "line is the section's StatusLine element (src/components/ui/section-answers.tsx useAnswerFor), never bare words"],
])
const BLOCK = /(^|\s)([a-z0-9-]+:)*(block|flex|grid|table|flow-root|list-item)(?=\s|$)/

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name)
    if (e.isDirectory()) yield* walk(full)
    else if (e.name.endsWith('.tsx')) yield full
  }
}

/** JSX text as JSX renders it: each line trimmed where it meets a line break, empty lines dropped, the rest joined by a space. */
export function renderedJsxText(raw) {
  const lines = raw.split(/\r\n|\n|\r/)
  if (lines.length === 1) return raw
  const kept = []
  lines.forEach((line, i) => {
    let s = line
    if (i > 0) s = s.replace(/^[ \t]+/, '')
    if (i < lines.length - 1) s = s.replace(/[ \t]+$/, '')
    if (s !== '') kept.push(s)
  })
  return kept.join(' ')
}

const hasJsx = (node) => {
  let found = false
  const look = (n) => {
    if (found) return
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) found = true
    else ts.forEachChild(n, look)
  }
  look(node)
  return found
}

function classWords(sf, el) {
  const opening = ts.isJsxElement(el) ? el.openingElement : el
  const attr = opening.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === 'className')
  if (!attr || !attr.initializer) return ''
  const words = []
  const collect = (n) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) words.push(n.text)
    else if (ts.isTemplateExpression(n)) {
      words.push(n.head.text)
      for (const span of n.templateSpans) {
        collect(span.expression)
        words.push(span.literal.text)
      }
    } else ts.forEachChild(n, collect)
  }
  collect(attr.initializer)
  return words.join(' ')
}

/** Whether an element carries words a reader takes: text in its children, never in its attributes; aria-hidden carries none. */
function carriesWords(sf, el, holdsElements) {
  const opening = ts.isJsxElement(el) ? el.openingElement : el
  if (opening.attributes.properties.some((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === 'aria-hidden')) return false
  if (!ts.isJsxElement(el)) return false
  return el.children.some((c) => {
    if (ts.isJsxText(c)) return renderedJsxText(c.text).trim() !== ''
    if (ts.isJsxExpression(c)) return Boolean(c.expression) && (!hasJsx(c.expression) ? !holdsElements(c.expression) : jsxInside(c.expression).some((x) => carriesWords(sf, x, holdsElements)))
    if (ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c)) return carriesWords(sf, c, holdsElements)
    if (ts.isJsxFragment(c)) return c.children.some((f) => ts.isJsxText(f) ? renderedJsxText(f.text).trim() !== '' : (ts.isJsxElement(f) || ts.isJsxSelfClosingElement(f)) && carriesWords(sf, f, holdsElements))
    return false
  })
}

const jsxInside = (node) => {
  const out = []
  const look = (n) => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) out.push(n)
    else ts.forEachChild(n, look)
  }
  look(node)
  return out
}

/** Every place in one .tsx source where a word meets an element that starts its own line with no space kept. */
export function joinedWordsIn(fileName, text) {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found = []
  // A name that holds elements, not words: children by React's convention, or a name this file gives an element.
  const elementNames = new Set(['children'])
  const named = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && hasJsx(n.initializer)) elementNames.add(n.name.text)
    ts.forEachChild(n, named)
  }
  named(sf)
  const holdsElements = (e) => ts.isIdentifier(e) && elementNames.has(e.text)
  const tokenOf = (child) => {
    if (ts.isJsxText(child)) {
      const words = renderedJsxText(child.text)
      return words === '' ? null : { kind: 'words', node: child, words, starts: !/^\s/.test(words), ends: !/\s$/.test(words) }
    }
    if (ts.isJsxExpression(child)) {
      if (!child.expression) return null
      const e = child.expression
      if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) {
        return e.text === '' ? null : { kind: 'words', node: child, words: e.text, starts: !/^\s/.test(e.text), ends: !/\s$/.test(e.text) }
      }
      if (hasJsx(e) || holdsElements(e)) return { kind: 'other', node: child }
      return { kind: 'words', node: child, words: child.getText(sf), starts: true, ends: true }
    }
    if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) return { kind: BLOCK.test(classWords(sf, child)) && carriesWords(sf, child, holdsElements) ? 'block' : 'other', node: child }
    return { kind: 'other', node: child }
  }
  const add = (node, words, where) => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
    found.push({ line, words: words.replace(/\s+/g, ' ').trim().slice(0, 80), where })
  }
  const visit = (node) => {
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const tokens = node.children.map(tokenOf).filter((t) => t !== null)
      for (let i = 1; i < tokens.length; i += 1) {
        const [a, b] = [tokens[i - 1], tokens[i]]
        if (a.kind === 'words' && a.ends && b.kind === 'block') add(a.node, a.words, 'before a block')
        if (a.kind === 'block' && b.kind === 'words' && b.starts) add(b.node, b.words, 'after a block')
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  const faults = []
  const seen = new Set()
  let files = 0
  for (const file of walk(SRC)) {
    const rel = relative(ROOT, file).split(sep).join('/')
    if (NOT_JUDGED.some((p) => rel.startsWith(p))) continue
    files += 1
    for (const f of joinedWordsIn(file, readFileSync(file, 'utf8'))) {
      const key = `${rel}|${f.words}`
      if (REVIEWED.has(key)) {
        seen.add(key)
        continue
      }
      faults.push(`${rel}:${f.line}  "${f.words}" ${f.where}`)
    }
  }
  for (const key of REVIEWED.keys()) if (!seen.has(key)) faults.push(`${key.replace('|', ': ')} is on the reviewed list but no longer found; take it off the list`)
  if (faults.length) {
    console.error(`${TAG} FAIL: ${faults.length} place(s) where a word meets an element that starts its own line with no space kept, across ${files} .tsx files. Keep a space with {' '}:`)
    for (const f of faults) console.error(`  ${f}`)
    process.exit(1)
  }
  for (const [key, why] of REVIEWED) console.log(`${TAG} reviewed: ${key.replace('|', ' ')} (${why})`)
  console.log(`${TAG} PASS: no word joined at a block in ${files} .tsx files (the admin console is EL ADMIN's)`)
}
