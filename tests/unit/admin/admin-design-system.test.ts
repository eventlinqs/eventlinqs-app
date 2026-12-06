import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/*
 * ONE DESIGN SYSTEM FOR THE WHOLE CONSOLE (EL-ADMIN-PROMPT-6DEC.md item 4, on Lawal's 20:53 of 5 December and 15:56 of
 * 6 December 2026): the public site's navy and gold, white working surfaces, no cream, text never under 12 px, no text
 * shadow, and cards in a row always the same height. Read from every admin source file, so a page added later is held
 * to it too.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

function files(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...files(p))
    else if (/\.(tsx|ts)$/.test(name)) out.push(p)
  }
  return out
}

const ADMIN = [...files(join(process.cwd(), 'src/app/admin')), ...files(join(process.cwd(), 'src/components/admin'))]

describe('the admin design system', () => {
  it('no text under 12 px anywhere in the console', () => {
    const small = /\btext-\[(?:[0-9]|1[01])(?:\.\d+)?px\]|\btext-\[0\.(?:[0-6]\d*|7[0-4]\d*)rem\]/
    const offenders = ADMIN.filter((p) => small.test(readFileSync(p, 'utf8'))).map((p) => relative(process.cwd(), p))
    expect(offenders).toEqual([])
  })

  it('no text shadow on the console', () => {
    const offenders = ADMIN.filter((p) => /text-shadow|textShadow|drop-shadow-/.test(readFileSync(p, 'utf8'))).map((p) => relative(process.cwd(), p))
    expect(offenders).toEqual([])
  })

  it('white working surfaces: the page, cards and fields are white, never the cream #FAFAF7', () => {
    const css = read('src/app/globals.css')
    const block = css.slice(css.indexOf('.admin-light {'), css.indexOf('}', css.indexOf('.admin-light {')))
    expect(block).toContain('--admin-canvas: #FFFFFF;')
    expect(block).toContain('--admin-paper: #FFFFFF;')
    expect(block).toContain('--admin-tint: #FFFFFF;')
    expect(block).not.toMatch(/#FAFAF7/i)
    const cream = ADMIN.filter((p) => /#FAFAF7|250,\s*250,\s*247/i.test(readFileSync(p, 'utf8'))).map((p) => relative(process.cwd(), p))
    expect(cream).toEqual([])
  })

  it("the top bar is the public site's header: solid navy with the gold accent line, no blur", () => {
    const bar = read('src/components/admin/admin-topbar.tsx')
    expect(bar).toContain('bg-[var(--admin-ink)]')
    expect(bar).toContain('border-[rgba(212,164,55,0.30)]')
    expect(bar).not.toMatch(/backdrop-blur|backdrop-filter/)
    expect(read('src/app/globals.css')).toContain('--admin-ink: #0A1628;')
  })

  it('every card fills its row, so cards in a row are always the same height', () => {
    const kit = read('src/components/admin/ui/admin-kit.tsx')
    for (const card of ['export function StatCard', 'export function SummaryCard']) {
      const body = kit.slice(kit.indexOf(card), kit.indexOf('\n}\n', kit.indexOf(card)))
      expect(body, card).toMatch(/data-card className="flex h-full flex-col/)
    }
    expect(read('src/components/admin/admin-stat-tile.tsx')).toMatch(/data-card className="flex h-full flex-col/)
    // The dashboard's tile link fills its grid cell (the PM's 15:58 read: 98 and 114 px in one row).
    expect(read('src/app/admin/(authed)/page.tsx')).toContain('className="block h-full rounded-xl')
  })

  it('the rail and its panel are sticky with their own scroll, so a page is as tall as its content', () => {
    const side = read('src/components/admin/admin-sidebar.tsx')
    expect(side).toContain('sticky top-14 hidden h-[calc(100dvh-3.5rem)]')
    expect(side).toMatch(/overflow-y-auto/)
    // The shell no longer stretches the page to the sidebar's height.
    expect(read('src/components/admin/admin-shell.tsx')).not.toContain('flex min-h-screen">\n        <AdminSidebar')
  })

  it('the rail never scrolls sideways: wide enough for its longest label, and never x-scrollable', () => {
    // Production at 1440 on 6 December, 19:40 (EVIDENCE/EL-ADMIN-6DEC/after/today-1440-masked.jpg): a w-20 rail left
    // 56 px for a label, "Automation" at 12 px needs about 68, and overflow-y-auto made the rail scroll sideways.
    const side = read('src/components/admin/admin-sidebar.tsx')
    expect(side).toContain('<nav aria-label="Admin sections" className="flex w-24 flex-col overflow-y-auto overflow-x-hidden')
  })
})
