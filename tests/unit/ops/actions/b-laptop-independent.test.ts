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

describe('Test B: the action runner is production only', () => {
  it('runs as a Vercel cron every 5 minutes (Vercel calls it whether or not the laptop is on)', () => {
    const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as { crons: { path: string; schedule: string }[] }
    expect(vercel.crons).toContainEqual({ path: '/api/cron/ops-actions', schedule: '*/5 * * * *' })
  })

  it('its route exists, is machine authed, and calls the one runner', () => {
    expect(existsSync(ROUTE)).toBe(true)
    const route = readFileSync(ROUTE, 'utf8')
    expect(route).toMatch(/requireCronAuth/)
    expect(route).toMatch(/runDueActions/)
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
