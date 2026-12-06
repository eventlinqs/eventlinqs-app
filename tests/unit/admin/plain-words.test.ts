import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * PLAIN WORDS ON THE OWNER'S SCREENS (EL ADMIN's look at production after #383 and #384, 6 December 2026: the dashboard
 * and the Calendar showed a table name, a status spelled as code, an internal ticket and an instruction to click).
 * Lawal reads what a figure is, never where it is stored or which ticket will change it.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n')

describe("the owner's screens speak plainly", () => {
  it('the dashboard names no internal ticket, no status as code and no click', () => {
    const page = read('src/app/admin/(authed)/page.tsx')
    for (const word of ['view in A4', 'on_hold or restricted', 'click to manage']) expect(page, word).not.toContain(word)
  })

  it('the Calendar names no table', () => {
    const page = read('src/app/admin/(authed)/calendar/page.tsx')
    expect(page).not.toContain("'From ops_lessons'")
    expect(page).not.toContain('recorded in ops_lessons')
    expect(page).not.toContain('sub="From ops_lessons"')
  })

  it("no admin screen's hint, sub, note or label names a database field, a flag key, a ticket, a click, a failed table query or BookedProof misspelt (the class, every file)", () => {
    const files: string[] = []
    const walk = (dir: string) => {
      for (const e of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
        const p = `${dir}/${e.name}`
        if (e.isDirectory()) walk(p)
        else if (p.endsWith('.tsx')) files.push(p)
      }
    }
    walk('src/app/admin/(authed)')
    walk('src/components/admin')
    const found: string[] = []
    for (const f of files) {
      const src = read(f)
      for (const m of src.matchAll(/\b(hint|sub|note|label)=(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\})/g)) {
        const text = (m[2] ?? m[3] ?? m[4] ?? '').replace(/\$\{[^}]*\}/g, '')
        const code = m[1] !== 'label' && /\b[a-z]+_[a-z_]+\b/.test(text)
        // The PM's 20:20: "every card text must be plain English an owner reads"; BookedProof is the name (law 56).
        if (code || /click to manage|view in A\d|query failed|Bookedproof/.test(text)) found.push(`${f}: ${m[0]}`)
      }
    }
    expect(found).toEqual([])
    expect(files.length).toBeGreaterThan(40)
  })

  it('no admin screen prints a spaced hyphen as a dash (law 6), in its text or its hints', () => {
    const files: string[] = []
    const walk = (dir: string) => {
      for (const e of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
        const p = `${dir}/${e.name}`
        if (e.isDirectory()) walk(p)
        else if (p.endsWith('.tsx')) files.push(p)
      }
    }
    walk('src/app/admin/(authed)')
    walk('src/components/admin')
    const found: string[] = []
    for (const f of files) {
      // Comments are not printed: block comments (JSX ones included) and line comments go first.
      const src = read(f).replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '').replace(/^\s*\/\/.*$/gm, '')
      // A segment between > and < is printed text unless it is code (a comparison's > before a call, an index, a ternary).
      for (const m of src.matchAll(/>([^<>{}]*)</g)) {
        const text = m[1]
        if (/[?;=[\]]|\w\(/.test(text)) continue
        if (/\S - \S|^ - \S/.test(text)) found.push(`${f}: ${text.trim()}`)
      }
      for (const m of src.matchAll(/\b(hint|sub|note|label|title|placeholder)="([^"]*)"/g)) if (/ - /.test(m[2])) found.push(`${f}: ${m[0]}`)
    }
    expect(found).toEqual([])
  })
})
