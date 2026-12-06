import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * WHAT WAITS OPENS DECISIONS (the lessons register, row 183; Lawal, 5 December 2026, 20:53, section 8). The waiting
 * items left Today for /admin/decisions in the console's first slice; Automation still sent each card's "waits for you"
 * to Today, where those lists are no longer drawn. Every waiting card and the waiting list open Decisions.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n')

describe('what waits opens Decisions, never Today', () => {
  it("Automation's cards link their waiting items to Decisions", () => {
    const src = read('src/lib/admin/automation.ts')
    expect(src).not.toContain("link: { href: '/admin/today'")
    expect(src.match(/link: \{ href: '\/admin\/decisions', label: 'Open decisions' \}/g)?.length).toBe(3)
  })

  it("Automation's waiting list says Decisions and opens it", () => {
    const page = read('src/app/admin/(authed)/automation/page.tsx')
    expect(page).not.toContain('the oldest first on Today')
    expect(page).toContain('the oldest first in Decisions')
  })
})
