/**
 * THE GUARD BEHIND LESSONS REGISTER ROW 36 (Lawal's command of 5 December 2026, 10:14, section 27: "Display meaningful
 * success, failure and progress feedback. Prevent accidental duplicate submissions"). His Check and approve on
 * /admin/social seemed to do nothing; 31 more bare presses stood in 18 admin files and the shared ConfirmSubmitButton had
 * no pending state. scripts/guards/admin-presses-show-pending.mjs refuses a bare submit in a form that runs an action,
 * and a shared press that loses its pending state. Run against a tree of its own, red and green.
 */
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterEach, describe, expect, it } from 'vitest'

const GUARD = 'scripts/guards/admin-presses-show-pending.mjs'
const SHARED = ['src/components/admin/ui/pending-button.tsx', 'src/components/admin/confirm-submit-button.tsx']
let root = ''

function tree(page: string, shared: Record<string, string> = {}) {
  root = mkdtempSync(join(tmpdir(), 'presses-'))
  for (const f of SHARED) {
    mkdirSync(join(root, f, '..'), { recursive: true })
    writeFileSync(join(root, f), shared[f] ?? readFileSync(f, 'utf8'))
  }
  mkdirSync(join(root, 'src/app/admin/(authed)/x'), { recursive: true })
  writeFileSync(join(root, 'src/app/admin/(authed)/x/page.tsx'), page)
  return spawnSync(process.execPath, [GUARD, root], { encoding: 'utf8' })
}
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true })
  root = ''
})

describe('every admin press shows it was pressed', () => {
  it('passes the real tree', () => {
    const r = spawnSync(process.execPath, [GUARD], { encoding: 'utf8' })
    expect(r.stdout + r.stderr).toContain('PASS - every admin press in an action form shows its pending state')
    expect(r.status).toBe(0)
  })
  it('refuses a bare submit in a form that runs an action, naming the file, line and action', () => {
    const r = tree(['export default function P() {', '  return (', '    <form action={approveAction}>', '      <button type="submit" className="a">Approve</button>', '      <PendingButton pending="Saving" className="a">Save</PendingButton>', '    </form>', '  )', '}'].join('\n'))
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('src/app/admin/(authed)/x/page.tsx:4 is a press with no pending state, a bare submit in a form that runs approveAction')
  })
  it('passes the shared press, a press that manages its own state, and a search form that only navigates', () => {
    const r = tree(
      [
        'export default function P() {',
        '  return (',
        '    <>',
        '      <form action={approveAction}><PendingButton pending="Approving" className="a">Approve</PendingButton></form>',
        '      <form action={runAction}><button type="submit" disabled={running} className="a">Run</button></form>',
        '      <form method="get"><button type="submit" className="a">Search</button></form>',
        '      <form action="/admin/calendar"><button type="submit" className="a">Go</button></form>',
        '    </>',
        '  )',
        '}',
      ].join('\n'),
    )
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
  })
  it('refuses a shared press that loses its pending state', () => {
    const bare = readFileSync(SHARED[1], 'utf8').replace(/\s*disabled=\{busy\}/, '')
    const r = tree('export default function P() { return <form action={a}><PendingButton pending="Saving" className="a">Save</PendingButton></form> }', { [SHARED[1]]: bare })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('src/components/admin/confirm-submit-button.tsx no longer shows its pending state')
  })
})
