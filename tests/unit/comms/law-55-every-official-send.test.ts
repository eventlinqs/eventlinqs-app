import { afterEach, describe, expect, test, vi } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

/*
 * LAW 55, NO OFFICIAL COMMUNICATION AT THE WEEKEND (Lawal, 28 November 2026, 22:32, LOCKED; C:\dev\CLAUDE.md), on every
 * path of ours that writes officially to an organiser, partner, supplier, vendor or prospect (src/lib/comms/law-55.ts).
 * Found 5 December 2026 by EL COMPLETION: the rule was held only in the comms gateway's send-check and in the action
 * ledger, while the outreach sender, Approve and Send, the sell-through report and the waitlist invite sent on any day,
 * and production's stored send days were Monday to Saturday (lessons register row 83).
 */

const created = vi.hoisted(() => ({ admin: 0, sent: 0 }))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => {
    created.admin += 1
    throw new Error('the database was reached')
  },
}))
vi.mock('@/lib/flags/broadcast', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/flags/broadcast')>()), isFeatureEnabled: async () => true }))
vi.mock('@/lib/email/send', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/email/send')>()),
  sendEmail: async () => {
    created.sent += 1
  },
}))
vi.mock('@/lib/admin/auth', () => ({ requireAdminSession: async () => ({ user: { id: 'founder' }, roles: ['founder'] }) }))
vi.mock('@/lib/admin/rbac', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/admin/rbac')>()), can: () => true }))
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))

const { holdWords, LAW_55_OFFICIAL_PATHS, LAW_55_ORGANISER_EXEMPT, OFFICIAL_DAYS, officialDays, officialHoldUntil } = await import('@/lib/comms/law-55')
const { SEND_PATHS } = await import('@/lib/consent/send-paths')

// Melbourne keeps daylight time in December (UTC+11) and standard time in July (UTC+10).
const FRIDAY_2330 = new Date('2026-12-04T12:30:00Z')
const SATURDAY_0700 = new Date('2026-12-04T20:00:00Z')
const SUNDAY_1900 = new Date('2026-12-06T08:00:00Z')
const MONDAY_0600 = new Date('2026-12-06T19:00:00Z')
const MONDAY_0030 = new Date('2026-12-06T13:30:00Z')
const WINTER_SATURDAY_1000 = new Date('2026-07-04T00:00:00Z')
const WINTER_MONDAY_0600 = new Date('2026-07-05T20:00:00Z')

const letter = { repliesToInbound: false, importantReason: null }
const answer = { repliesToInbound: true, importantReason: null }
const important = { repliesToInbound: false, importantReason: 'the venue moved the night to tomorrow' }

describe('the rule', () => {
  test('Monday to Friday nothing is held; a Saturday letter waits for Monday 06:00, a Saturday answer or important reason goes; Sunday holds all three', () => {
    expect(officialHoldUntil(FRIDAY_2330, letter)).toBeNull()
    expect(officialHoldUntil(MONDAY_0030, letter)).toBeNull()
    expect(officialHoldUntil(SATURDAY_0700, letter)).toEqual(MONDAY_0600)
    expect(officialHoldUntil(SATURDAY_0700, answer)).toBeNull()
    expect(officialHoldUntil(SATURDAY_0700, important)).toBeNull()
    expect(officialHoldUntil(SATURDAY_0700, { repliesToInbound: false, importantReason: '   ' })).toEqual(MONDAY_0600)
    for (const send of [letter, answer, important]) expect(officialHoldUntil(SUNDAY_1900, send)).toEqual(MONDAY_0600)
  })
  test('Monday 06:00 is Melbourne time in winter as well', () => {
    expect(officialHoldUntil(WINTER_SATURDAY_1000, letter)).toEqual(WINTER_MONDAY_0600)
  })
  test('the words name the day it may go', () => {
    expect(holdWords(MONDAY_0600)).toBe('law 55: no official mail at the weekend; it may go from Monday 7 December 2026, 06:00 in Melbourne')
  })
  test('law 44 narrowed: only Monday to Friday are official days', () => {
    expect(OFFICIAL_DAYS).toEqual([1, 2, 3, 4, 5])
    expect(officialDays([1, 2, 3, 4, 5, 6, 7])).toEqual([1, 2, 3, 4, 5])
    expect(officialDays([6, 7])).toEqual([])
  })
})

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(name) ? [p.replace(/\\/g, '/')] : []
  })
}
const read = (f: string) => readFileSync(f, 'utf8')
const GRAPH_TRANSPORT = 'src/lib/outreach/graph.ts'
const reachesATransport = walk('src').filter((f) => f !== GRAPH_TRANSPORT && (/from ['"]@\/lib\/email\/send['"]/.test(read(f)) || /\bgraphSendMime\(/.test(read(f))))

describe('every path to a mail transport is judged under law 55', () => {
  test('the search finds the paths it must (so an empty search cannot pass)', () => {
    for (const p of LAW_55_OFFICIAL_PATHS) expect(reachesATransport).toContain(p.file)
  })
  test('each is classified for consent or named official here', () => {
    const known = new Set([...SEND_PATHS.map((p) => p.file), ...LAW_55_OFFICIAL_PATHS.map((p) => p.file)])
    expect(reachesATransport.filter((f) => !known.has(f))).toEqual([])
  })
  test('every organiser facing path is official, or exempt with its clause, and no exemption is stale', () => {
    const official = new Set(LAW_55_OFFICIAL_PATHS.map((p) => p.file))
    const organiserFacing = SEND_PATHS.filter((p) => p.purpose.startsWith('organiser_')).map((p) => p.file)
    expect(organiserFacing.filter((f) => !official.has(f) && !(f in LAW_55_ORGANISER_EXEMPT))).toEqual([])
    for (const [file, why] of Object.entries(LAW_55_ORGANISER_EXEMPT)) {
      expect(organiserFacing).toContain(file)
      expect(why).toMatch(/^LAW 55 \(f\): /)
    }
  })
  test('each official path asks the rule before its message is committed to leaving', () => {
    for (const p of LAW_55_OFFICIAL_PATHS) {
      const src = read(p.file)
      expect(src, p.file).toMatch(/from ['"](@\/lib\/comms\/law-55|\.\/law-55)['"]/)
      const asks = src.indexOf('officialHoldUntil(')
      const sends = src.indexOf(p.sendsAt)
      expect(asks, `${p.file} asks the rule`).toBeGreaterThan(-1)
      expect(sends, `${p.file} holds ${p.sendsAt}`).toBeGreaterThan(-1)
      expect(asks, `${p.file} asks before ${p.sendsAt}`).toBeLessThan(sends)
    }
  })
})

describe('the paths outside the sender hold at the weekend and run on a weekday', () => {
  afterEach(() => {
    created.admin = 0
    created.sent = 0
    vi.useRealTimers()
  })

  test('the sell-through report: nothing is read on a Saturday or a Sunday, every report owed stays owed', async () => {
    const { sendSellThroughReports } = await import('@/lib/listings/sell-through-report')
    for (const at of [SATURDAY_0700, SUNDAY_1900]) {
      expect(await sendSellThroughReports(at)).toEqual([`not run: ${holdWords(MONDAY_0600)}; every report owed stays owed`])
    }
    expect(created.admin).toBe(0)
    await expect(sendSellThroughReports(MONDAY_0030)).rejects.toThrow('the database was reached')
  })

  test("Approve and Send: on a Sunday nothing is read, claimed or sent and the reply stays in Lawal's queue; on a Saturday it goes on", async () => {
    const { approveAndSend } = await import('@/lib/comms/approve-and-send')
    const untouchable = new Proxy({}, { get: () => { throw new Error('the database was reached') } }) as never
    const cfg = { tenantId: 't', clientId: 'c', clientSecret: 's', mailbox: 'hello@eventlinqs.com' }
    const press = (now: Date) => approveAndSend(untouchable, cfg, { replyId: 'r1', body: 'Hi Sam,', greetingName: 'Sam', by: 'founder', origin: 'https://www.eventlinqs.com.au', now })
    expect(await press(SUNDAY_1900)).toEqual({ state: 'refused', reason: `${holdWords(MONDAY_0600)}: nothing was claimed or sent, and the reply stays in the queue` })
    await expect(press(SATURDAY_0700)).rejects.toThrow('the database was reached')
  })

  test('the waitlist invite: on a Saturday or a Sunday nothing is read or sent; on a Monday it goes on', async () => {
    const { inviteWaitlistEntry } = await import('@/app/admin/(authed)/network/actions')
    vi.useFakeTimers({ toFake: ['Date'] })
    for (const at of [SATURDAY_0700, SUNDAY_1900]) {
      vi.setSystemTime(at)
      expect(await inviteWaitlistEntry('w1')).toEqual({ error: `Nothing was sent: ${holdWords(MONDAY_0600)}. The entry is unchanged; invite them from then.` })
    }
    expect(created.admin).toBe(0)
    expect(created.sent).toBe(0)
    vi.setSystemTime(MONDAY_0030)
    await expect(inviteWaitlistEntry('w1')).rejects.toThrow('the database was reached')
  })
})
