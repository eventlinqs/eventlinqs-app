import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * FAILED, NAMED BY ITS RECORD (Lawal, 5 December 2026, 20:53, section 11 (e): "failed operational jobs alongside zero
 * failed jobs"). Two records were both called failed jobs: the engine's phase runs (ops_phase_runs, Today's engine block
 * and the Calendar) and the Command Centre's tasks (the plan page and the growth page's weekly report). A failed run beside
 * "no failed jobs" read as a contradiction. Each is now named by its record: runs are runs, tasks are tasks.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n')

describe('failed, named by its record', () => {
  it("Today's engine block counts failed runs, as the Calendar does", () => {
    expect(read('src/app/admin/(authed)/today/page.tsx')).toContain('<SummaryCard label="Failed runs"')
    expect(read('src/app/admin/(authed)/calendar/page.tsx')).toContain('<SummaryCard label="Failed runs"')
  })

  it('the Command Centre counts failed tasks on the plan page and in the weekly report, never failed jobs', () => {
    expect(read('src/app/admin/(authed)/plan/page.tsx')).toContain('<SummaryCard label="Failed tasks"')
    const weekly = read('src/components/admin/weekly-report-section.tsx')
    expect(weekly).toContain('>Failed tasks<')
    expect(weekly).not.toContain('>Failed jobs<')
  })
})
