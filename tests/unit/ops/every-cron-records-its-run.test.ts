/**
 * Every job vercel.json schedules records its own run (founder directive of 5 December 2026, sections 10, 18, 19).
 * Read on production that morning: 28 of 34 scheduled jobs recorded nothing, so a missed run was invisible. The list
 * judged is vercel.json's, so a job added tomorrow is judged tomorrow. And the wrapper's own behaviour: a run is
 * recorded with its status, a stranger's 401 is not, a thrown job is recorded and still throws, and a failed write
 * never changes the job's answer.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const inserted: unknown[] = []
let insertError: { message: string } | null = null
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (t: string) => ({
      insert: async (row: unknown) => {
        inserted.push({ table: t, row })
        return { error: insertError }
      },
    }),
  }),
}))

const { withCronRun, cronRunRow } = await import('@/lib/ops/cron-run')

const crons = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { path: string }[] }).crons

describe('every scheduled route is wrapped', () => {
  it('vercel.json schedules jobs', () => {
    expect(crons.length).toBeGreaterThan(30)
  })
  for (const { path: route } of crons) {
    it(`${route} exports GET through withCronRun under its own name`, () => {
      const src = readFileSync(path.join('src/app', route, 'route.ts'), 'utf8')
      const job = route.split('/').filter(Boolean).pop()
      expect(src).toMatch(new RegExp(`export const GET = withCronRun\\('${job}', handleGET\\)`))
      expect(src).not.toMatch(/^export async function GET\(/m)
    })
  }
})

describe('withCronRun', () => {
  beforeEach(() => {
    inserted.length = 0
    insertError = null
  })
  const req = {} as never

  it('records a successful run with its status and the start of its answer', async () => {
    const res = await withCronRun('demo', async () => Response.json({ ok: true, released: 3 }))(req)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, released: 3 })
    expect(inserted).toHaveLength(1)
    expect(inserted[0]).toMatchObject({ table: 'cron_runs', row: { job: 'demo', http_status: 200, ok: true, summary: '{"ok":true,"released":3}' } })
  })

  it('records a failed run as not ok', async () => {
    await withCronRun('demo', async () => Response.json({ error: 'RPC failed' }, { status: 500 }))(req)
    expect(inserted[0]).toMatchObject({ row: { http_status: 500, ok: false } })
  })

  it('does not record a caller without the secret (401)', async () => {
    const res = await withCronRun('demo', async () => Response.json({ error: 'Unauthorised' }, { status: 401 }))(req)
    expect(res.status).toBe(401)
    expect(inserted).toHaveLength(0)
  })

  it('records a job that throws, and still throws', async () => {
    await expect(withCronRun('demo', async () => { throw new Error('boom') })(req)).rejects.toThrow('boom')
    expect(inserted[0]).toMatchObject({ row: { http_status: 500, ok: false, summary: 'threw: boom' } })
  })

  it('a record that cannot be written never changes the answer', async () => {
    insertError = { message: 'relation "cron_runs" does not exist' }
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await withCronRun('demo', async () => Response.json({ ok: true }))(req)
    expect(res.status).toBe(200)
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })

  it('cronRunRow keeps 500 characters and names an empty answer by its status', () => {
    const s = new Date('2026-12-05T00:00:00Z')
    expect(cronRunRow('x', s, s, 204, '').summary).toBe('HTTP 204')
    expect(cronRunRow('x', s, s, 200, 'a'.repeat(900)).summary).toHaveLength(500)
  })
})
