import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * TEST B, LAPTOP DISCONNECTED (Lawal's directive of 30 November 2026, section 11): "A scheduled operation executes
 * correctly while the founder's laptop is asleep or disconnected." On 30 November the laptop was offline from about
 * 02:00 to 12:00; every Vercel cron ran (an outreach letter left at 06:01) while every Claude session and the PM's
 * cloud reminders stopped. So the executor must be a Vercel cron, and nothing in its path may reach for the laptop.
 */
const ROOT = process.cwd()
const LIB = join(ROOT, 'src', 'lib', 'ops', 'actions')
const ROUTE = join(ROOT, 'src', 'app', 'api', 'cron', 'ops-actions', 'route.ts')
const RIDE = join(ROOT, 'src', 'app', 'api', 'cron', 'platform-notify', 'route.ts')

describe('Test B: the action runner is production only', () => {
  // The PM's 21:56 of 30 November: the ledger rides the existing every minute run, no new cron and no new cost.
  it('rides the existing every minute Vercel cron (platform-notify) and adds no cron of its own', () => {
    const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as { crons: { path: string; schedule: string }[] }
    expect(vercel.crons).toContainEqual({ path: '/api/cron/platform-notify', schedule: '* * * * *' })
    expect(vercel.crons.map((c) => c.path)).not.toContain('/api/cron/ops-actions')
    const ride = readFileSync(RIDE, 'utf8')
    expect(ride).toMatch(/requireCronAuth/)
    expect(ride).toMatch(/runOpsActionsTick\(/)
  })

  // 1 December 2026: the gate's cron-routes-scheduled guard refused a cron route with no schedule ("so it never
  // runs"). The ledger has no route of its own: its one tick runs inside platform-notify, every minute.
  it('has no route of its own: the one tick, which runs the runner, is called only by the every minute run', () => {
    expect(existsSync(ROUTE)).toBe(false)
    expect(readFileSync(join(LIB, 'run.ts'), 'utf8')).toMatch(/runDueActions\(/)
  })

  it('nothing in the runner reaches for the laptop, a Claude session, a browser or the local gateway', () => {
    const files = readdirSync(LIB).filter((f) => f.endsWith('.ts'))
    expect(files.length).toBeGreaterThan(0)
    for (const f of files) {
      const text = readFileSync(join(LIB, f), 'utf8')
      expect(text, f).not.toMatch(/child_process|C:\\\\dev|C:\/dev|comms-gateway|device_bash|device_stage|claude-in-chrome|playwright|puppeteer/i)
    }
  })
})
