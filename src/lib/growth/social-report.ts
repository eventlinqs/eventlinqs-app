import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { readEveryRow } from '@/lib/supabase/read-every-row'
import { kitWentAt, readKitTouchesSent } from '@/lib/social/kit-sent'
import type { CreditedOrder, LinkEvent } from '@/lib/social/results'
import { readGrowthRows } from './weekly'
import { figuresFor, weekOf, type Rows, type Week } from './weekly-math'
import {
  buildSocialReport,
  LEARN_DAYS,
  learnFromFigures,
  matchBlotatoPosts,
  PLATFORM_METRICS,
  type LearnFigure,
  PLATFORMS,
  type Matched,
  type ReadPost,
  type WentPost,
  type CampaignRow,
  type FigureRow,
  type PieceRow,
  type Platform,
  type PlatformMetric,
  type SocialReport,
  type WeekCounted,
} from './social-report-math'

/**
 * READING AND KEEPING THE WEEKLY CAMPAIGN'S REPORT (J16, J17, G1 to G5, K14; ./social-report-math.ts is the
 * arithmetic, pure and tested).
 *
 * READ: the campaigns and their pieces (window 3's tables, 20261028141001, read only here; a piece counts through its
 * own share_link_id, never by reading a link out of text), each piece's posting, the figures a person entered
 * (social_piece_figures), the rows behind a piece's own link (share_link_events, as ../social/store.ts readPosts
 * reads them), and for each campaign week the platform's own rows through
 * ./weekly.ts readGrowthRows, the reader the growth page uses, plus the presses out (/out) and the partner enquiries.
 *
 * WRITTEN: this file is the one writer of social_piece_figures and social_report_decisions (20261028151001). A
 * refusal comes back in the database's own words. A decision is written with the words and the evidence the server
 * computes now, never with words a browser sent.
 */

type Db = SupabaseClient

/** Campaigns shown: this many, newest first. */
const CAMPAIGNS_READ = 12
const SOCIAL_CHANNELS = new Set(['organic-social', 'paid-social'])

const iso = (at: string): string => new Date(at).toISOString()
const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null))

export interface Decision {
  readonly rule: string
  readonly decision: 'approved' | 'declined'
  readonly recommendation: string
  readonly decidedAt: string
}

export interface SocialReportPage {
  readonly campaigns: readonly CampaignRow[]
  readonly report: SocialReport | null
  readonly decisions: readonly Decision[]
}

/** The counted figures of one campaign week, from the platform's own rows. */
export function countedFor(rows: Rows, w: Week, outbound: readonly string[], enquiries: readonly string[] | null): WeekCounted {
  const f = figuresFor(rows, w)
  const inWeek = (at: string) => at >= w.from && at < w.to
  const cityOf = new Map(rows.listings.map((l) => [l.id, l.city]))
  const social = rows.visits.filter((v) => inWeek(v.at) && SOCIAL_CHANNELS.has(v.channel))
  const socialByCity = new Map<string, Set<string>>()
  for (const v of social) {
    const city = cityOf.get(v.eventId)
    if (city === null || city === undefined) continue
    socialByCity.set(city, (socialByCity.get(city) ?? new Set()).add(v.visitor))
  }
  const liveByCity: Record<string, number> = {}
  for (const l of rows.listings) {
    if (l.isSeed || l.city === null || l.status !== 'published' || l.publishedAt === null || l.publishedAt >= w.to || l.startDate < w.to) continue
    liveByCity[l.city] = (liveByCity[l.city] ?? 0) + 1
  }
  return {
    visitors: f.attention.visitors,
    eventViews: f.attention.views,
    visitorsFromSocial: new Set(social.map((v) => v.visitor)).size,
    externalBookingClicks: outbound.filter(inWeek).length,
    nativeOrders: f.conversion.orders,
    nativeOrderCents: f.conversion.orderValueCents,
    subscriptions: f.engagement.subscribers,
    organiserEnquiries: enquiries === null ? null : enquiries.filter(inWeek).length,
    liveByCity,
    socialVisitorsByCity: Object.fromEntries([...socialByCity.entries()].map(([c, s]) => [c, s.size])),
  }
}

/**
 * The partner form's enquiries in the span, or null where the database has no partner_enquiries table (TEST before
 * 20261027140501): a count the database cannot give is shown as not counted, never as zero. Any other failure throws.
 */
async function readEnquiries(db: Db, spanFrom: string, spanTo: string): Promise<{ created_at: string }[] | null> {
  try {
    return await readEveryRow<{ created_at: string }>('the organiser enquiries for the social report', (from, to) =>
      db.from('partner_enquiries').select('created_at').gte('created_at', spanFrom).lt('created_at', spanTo).order('id', { ascending: true }).range(from, to),
    )
  } catch (e) {
    if (e instanceof Error && /Could not find the table 'public\.partner_enquiries'/.test(e.message)) return null
    throw e
  }
}

type PieceSelect = {
  id: string
  campaign_id: string
  kind: string
  city: string
  audience: string
  objective: string
  outcome: string
  link: string
  partner_name: string | null
  /** The partner kit's own share link (window 3, agreed 15:06): set only where the piece has a link that counts. */
  share_link_id: string | null
  social_piece_postings: { post_url: string; posted_at: string } | { post_url: string; posted_at: string }[] | null
}

/** The report for one campaign (the newest when none is named), the campaigns to choose from, and its decisions. */
export async function readSocialReport(db: Db, input: { readonly campaignId: string | null; readonly now: Date }): Promise<SocialReportPage> {
  const { data: cs, error: cerr } = await db.from('social_campaigns').select('id, week_start').order('week_start', { ascending: false }).limit(CAMPAIGNS_READ)
  if (cerr) throw new Error(`the campaigns could not be read: ${cerr.message}`)
  const campaigns: CampaignRow[] = (cs ?? []).map((c) => ({ id: c.id as string, weekStart: c.week_start as string }))
  const chosen = input.campaignId === null ? campaigns[0] : campaigns.find((c) => c.id === input.campaignId)
  if (chosen === undefined) return { campaigns, report: null, decisions: [] }

  const ids = campaigns.map((c) => c.id)
  const { data: ps, error: perr } = await db
    .from('social_pieces')
    .select('id, campaign_id, kind, city, audience, objective, outcome, link, partner_name, share_link_id, social_piece_postings(post_url, posted_at)')
    .in('campaign_id', ids)
    .order('id', { ascending: true })
    .limit(2000)
  if (perr) throw new Error(`the pieces could not be read: ${perr.message}`)
  const raw = (ps ?? []) as unknown as PieceSelect[]

  // A partner kit went when Lawal marked it sent or sent the message carrying its own link (src/lib/social/kit-sent.ts).
  const kitsSentByEmail = await readKitTouchesSent(db, raw.filter((p) => p.kind === 'partner_kit').map((p) => p.link))
  const pieces: PieceRow[] = raw.map((p) => {
    const went = one(p.social_piece_postings)
    return {
      id: p.id,
      campaignId: p.campaign_id,
      kind: p.kind,
      city: p.city,
      audience: p.audience,
      objective: p.objective,
      outcome: p.outcome,
      link: p.link,
      partnerName: p.partner_name,
      postedAt:
        p.kind === 'partner_kit'
          ? kitWentAt(went === null ? null : iso(went.posted_at), kitsSentByEmail.get(p.link) ?? null)
          : went === null
            ? null
            : iso(went.posted_at),
      postUrl: went?.post_url ?? null,
      countedLinkId: p.share_link_id,
    }
  })

  const pieceIds = pieces.map((p) => p.id)
  const figures: FigureRow[] = []
  if (pieceIds.length > 0) {
    const rows = await readEveryRow<{ piece_id: string; platform: Platform; metric: PlatformMetric; value: number; read_at: string; entered_at: string }>(
      'the entered platform figures for the social report',
      (from, to) =>
        db.from('social_piece_figures').select('piece_id, platform, metric, value, read_at, entered_at').in('piece_id', pieceIds).order('id', { ascending: true }).range(from, to),
    )
    for (const f of rows) figures.push({ pieceId: f.piece_id, platform: f.platform, metric: f.metric, value: Number(f.value), readAt: iso(f.read_at), enteredAt: iso(f.entered_at) })
  }

  const linkIds = [...new Set(pieces.map((p) => p.countedLinkId).filter((v): v is string => v !== null))]
  const linkEvents: LinkEvent[] = []
  const orders = new Map<string, CreditedOrder>()
  // What taps on page-linked pieces brought (share_link_events.piece_id). A failed read leaves those pieces counted for
  // the week only, as they were; it never costs the report.
  const pagePieces = pieces.filter((p) => p.countedLinkId === null).map((p) => p.id)
  const pieceEvents: LinkEvent[] = []
  if (pagePieces.length > 0) {
    try {
      const ev = await readEveryRow<{ piece_id: string; kind: LinkEvent['kind']; order_id: string | null; occurred_at: string }>('what taps on the pieces brought', (from, to) =>
        db.from('share_link_events').select('piece_id, kind, order_id, occurred_at').eq('is_test', false).in('piece_id', pagePieces).in('kind', ['outbound', 'conversion']).order('id', { ascending: true }).range(from, to),
      )
      for (const e of ev) pieceEvents.push({ linkId: e.piece_id, kind: e.kind, orderId: e.order_id, occurredAt: iso(e.occurred_at) })
    } catch (err) {
      console.warn('[social-report] what taps brought could not be read', err instanceof Error ? err.message : String(err))
    }
  }

  if (linkIds.length > 0 || pieceEvents.length > 0) {
    const ev = await readEveryRow<{ link_id: string; kind: LinkEvent['kind']; order_id: string | null; occurred_at: string }>('the pieces\' own counted rows', (from, to) =>
      db.from('share_link_events').select('link_id, kind, order_id, occurred_at').eq('is_test', false).in('link_id', linkIds).in('kind', ['click', 'outbound', 'conversion']).order('id', { ascending: true }).range(from, to),
    )
    for (const e of ev) linkEvents.push({ linkId: e.link_id, kind: e.kind, orderId: e.order_id, occurredAt: iso(e.occurred_at) })
    const orderIds = [...new Set([...linkEvents, ...pieceEvents].filter((e) => e.kind === 'conversion' && e.orderId !== null).map((e) => e.orderId as string))]
    if (orderIds.length > 0) {
      const { data: os, error: oerr } = await db.from('orders').select('id, status, total_cents, tickets(id)').in('id', orderIds).limit(5000)
      if (oerr) throw new Error(`the orders could not be read: ${oerr.message}`)
      for (const o of os ?? []) orders.set(o.id as string, { id: o.id as string, status: o.status as string, totalCents: Number(o.total_cents ?? 0), tickets: ((o.tickets as unknown[] | null) ?? []).length })
    }
  }

  /* The counted weeks: only those that have begun, so a week still to come is not counted, and shows as not counted. */
  const begun = campaigns.map((c) => ({ c, w: weekOf(c.weekStart) })).filter(({ w }) => w.from <= input.now.toISOString())
  const counted = new Map<string, WeekCounted>()
  if (begun.length > 0) {
    const spanFrom = begun.map(({ w }) => w.from).sort()[0]
    const spanTo = begun.map(({ w }) => w.to).sort().reverse()[0]
    const [{ rows }, outbound, enquiries] = await Promise.all([
      readGrowthRows(spanFrom, spanTo),
      readEveryRow<{ occurred_at: string }>('the presses out for the social report', (from, to) =>
        db.from('share_link_events').select('occurred_at').eq('is_test', false).eq('kind', 'outbound').gte('occurred_at', spanFrom).lt('occurred_at', spanTo).order('id', { ascending: true }).range(from, to),
      ),
      readEnquiries(db, spanFrom, spanTo),
    ])
    const out = outbound.map((o) => iso(o.occurred_at))
    const enq = enquiries === null ? null : enquiries.map((e) => iso(e.created_at))
    for (const { c, w } of begun) counted.set(c.id, countedFor(rows, w, out, enq))
  }

  /*
   * ATTRIBUTION PER POSTER (the daily poster directive of 30 October 2026, step 9): each piece's /go presses (QA presses
   * left out), the nights its newest version names, and the claims of those nights. A claim carries no link, so the
   * report says it was made after the piece went, never that the piece caused it.
   */
  const goPresses: { pieceId: string; pressedAt: string }[] = []
  let nightsOf = new Map<string, { version: number; eventIds: string[] }>()
  const claims: { eventId: string; createdAt: string }[] = []
  if (pieceIds.length > 0) {
    const presses = await readEveryRow<{ id: string; piece_id: string; pressed_at: string }>('the pieces\' /go presses', (from, to) =>
      db.from('go_presses').select('id, piece_id, pressed_at').eq('is_test', false).in('piece_id', pieceIds).order('id', { ascending: true }).range(from, to),
    )
    for (const g of presses) goPresses.push({ pieceId: g.piece_id, pressedAt: iso(g.pressed_at) })

    const revisions = await readEveryRow<{ piece_id: string; version: number; event_ids: string[] | null }>('the nights each piece names', (from, to) =>
      db.from('social_piece_revisions').select('piece_id, version, event_ids').in('piece_id', pieceIds).order('piece_id', { ascending: true }).order('version', { ascending: true }).range(from, to),
    )
    const newest = new Map<string, { version: number; eventIds: string[] }>()
    for (const v of revisions) {
      const had = newest.get(v.piece_id)
      if (!had || v.version > had.version) newest.set(v.piece_id, { version: v.version, eventIds: v.event_ids ?? [] })
    }
    nightsOf = newest

    const nightIds = [...new Set([...newest.values()].flatMap((v) => v.eventIds))]
    if (nightIds.length > 0) {
      const claimed = await readEveryRow<{ id: string; event_id: string | null; created_at: string }>('the claims of the nights the pieces name', (from, to) =>
        db.from('listing_claims').select('id, event_id, created_at').in('event_id', nightIds).order('id', { ascending: true }).range(from, to),
      )
      for (const c of claimed) if (c.event_id !== null) claims.push({ eventId: c.event_id, createdAt: iso(c.created_at) })
    }
  }

  const withNights: PieceRow[] = pieces.map((p) => ({ ...p, nightIds: nightsOf.get(p.id)?.eventIds ?? [] }))
  const report = buildSocialReport({ campaignId: chosen.id, campaigns, pieces: withNights, figures, linkEvents, pieceEvents, orders, counted, now: input.now, goPresses, claims })

  const { data: ds, error: derr } = await db.from('social_report_decisions').select('rule, decision, recommendation, decided_at').eq('campaign_id', chosen.id).order('decided_at', { ascending: true }).limit(50)
  if (derr) throw new Error(`the decisions could not be read: ${derr.message}`)
  const decisions: Decision[] = (ds ?? []).map((d) => ({ rule: d.rule as string, decision: d.decision as Decision['decision'], recommendation: d.recommendation as string, decidedAt: iso(d.decided_at as string) }))

  return { campaigns, report, decisions }
}

export type WriteResult = { readonly state: 'kept' } | { readonly state: 'refused'; readonly reason: string }

/** The database's refusal in its own words, without its prefix. */
function refusal(message: string): string {
  const m = /refused: (.+)$/.exec(message)
  return m ? m[1].charAt(0).toUpperCase() + m[1].slice(1) : `That could not be kept: ${message}`
}

/** One figure a person entered from a platform's insights for one post: ENTERED, never a count (K14). */
export type EnteredPieceFigure = { readonly platform: string; readonly metric: string; readonly value: number; readonly readAt: string }

/**
 * The newest entered figure of each platform and measure for one post, for its admin page
 * (src/app/admin/(authed)/social/piece/[pieceId]/page.tsx), which shows them as the platform's own figures apart
 * from anything EventLinqs counted. Read here so this file stays the one reader of social_piece_figures. A failed
 * read throws, named.
 */
export async function readEnteredPieceFigures(db: Db, pieceId: string): Promise<EnteredPieceFigure[]> {
  const { data, error } = await db
    .from('social_piece_figures')
    .select('platform, metric, value, read_at')
    .eq('piece_id', pieceId)
    .order('read_at', { ascending: false })
    .limit(200)
  if (error) throw new Error(`the post's entered figures: ${error.message}`)
  const newest = new Map<string, EnteredPieceFigure>()
  for (const r of (data ?? []) as { platform: string; metric: string; value: number | string; read_at: string }[]) {
    const k = `${r.platform}:${r.metric}`
    if (!newest.has(k)) newest.set(k, { platform: r.platform, metric: r.metric, value: Number(r.value), readAt: r.read_at })
  }
  return [...newest.values()]
}

/** J16: one platform figure for a piece that went, as a person read it in the app. */
/**
 * The newest Instagram reach a person entered for any of these pieces, or null: for the organiser's report after a
 * night (src/lib/growth/organiser-report.ts), which says it as Instagram's own figure, apart from every count (K14).
 * Read here so this file stays the one reader of social_piece_figures.
 */
export async function newestEnteredReach(db: Db, pieceIds: readonly string[]): Promise<{ value: number; readAt: string } | null> {
  if (pieceIds.length === 0) return null
  const { data, error } = await db
    .from('social_piece_figures')
    .select('value, read_at')
    .in('piece_id', [...pieceIds])
    .eq('platform', 'instagram')
    .eq('metric', 'reach')
    .order('read_at', { ascending: false })
    .limit(1)
  if (error) throw new Error(`the entered Instagram reach: ${error.message}`)
  const row = (data ?? [])[0] as { value: number | string; read_at: string } | undefined
  return row ? { value: Number(row.value), readAt: row.read_at } : null
}

export async function enterPieceFigure(
  db: Db,
  input: { readonly pieceId: string; readonly platform: Platform; readonly metric: PlatformMetric; readonly value: number; readonly readAt: Date; readonly by: string },
): Promise<WriteResult> {
  if (!PLATFORMS.includes(input.platform) || !PLATFORM_METRICS.includes(input.metric)) return { state: 'refused', reason: 'That figure is not one the platforms report.' }
  if (!Number.isInteger(input.value) || input.value < 0) return { state: 'refused', reason: 'A figure is a whole number, zero or more.' }
  const { error } = await db.from('social_piece_figures').insert({
    piece_id: input.pieceId,
    platform: input.platform,
    metric: input.metric,
    value: input.value,
    read_at: input.readAt.toISOString(),
    entered_by: input.by,
  })
  return error ? { state: 'refused', reason: refusal(error.message) } : { state: 'kept' }
}

/** When the day's read of Blotato's figures may run: the first social run on or after 06:40 on Melbourne's clock. */
const MEASURE_FROM_MINUTE = 6 * 60 + 40

/**
 * CAR C, THE DAY'S READ OF THE PLATFORMS' OWN FIGURES (the PM's 21:00 and 23:09 of 18 November 2026; migration
 * 20261118230001). Once a day, in the first hourly social run on or after 06:40 Melbourne with no Blotato figure entered
 * that day: every post that went in the last 30 days (published by the run, or accepted by Blotato while our database
 * held it), Blotato's published posts with their latest figures read, each matched by its URL, else by its exact caption
 * when exactly one piece carries it, and its figures kept with the post's own id and address. The one writer of
 * social_piece_figures (the guard social-measured-apart). Never posts; Blotato is only read.
 */
export async function recordBlotatoFigures(
  db: Db,
  list: (q: { readonly platform: 'instagram' | 'facebook'; readonly since: string }) => Promise<readonly ReadPost[]>,
  now: Date,
): Promise<{ state: 'read' | 'not_today'; written: number; matched: Matched['matched']; unmatched: Matched['unmatched']; why?: string }> {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((p) => [p.type, p.value]))
  const minute = Number(parts.hour) * 60 + Number(parts.minute)
  if (minute < MEASURE_FROM_MINUTE) return { state: 'not_today', written: 0, matched: [], unmatched: [], why: 'before 06:40 in Melbourne' }
  // The day's start in Melbourne, from the offset Melbourne's clock shows now.
  const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute))
  const dayStart = new Date(now.getTime() - (local - Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day))) - (now.getTime() % 60_000))
  // Once a day, kept in the day's run (social_measure_runs), so a day with no post matched is read once too.
  const { data: today, error: terr } = await db.from('social_measure_runs').select('id').gte('ran_at', dayStart.toISOString()).limit(1)
  if (terr) throw new Error(`the day's read of the figures: ${terr.message}`)
  if ((today ?? []).length > 0) return { state: 'not_today', written: 0, matched: [], unmatched: [], why: 'read already today' }

  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString()
  const { data: sched, error: serr } = await db
    .from('social_piece_schedules')
    .select('piece_id, platform, state, published_ref, published_at, go_at, held_reason')
    .gte('go_at', since)
    .in('state', ['published', 'held'])
    .limit(2000)
  if (serr) throw new Error(`the posts that went: ${serr.message}`)
  const goneRows = (sched ?? []).filter((s) => s.state === 'published' || /^Sent as blotato:|social_piece_schedules_published_ref_check/.test(String(s.held_reason ?? '')))
  const pieceIds = [...new Set(goneRows.map((s) => s.piece_id as string))]
  // Every revision of those pieces, paged (no-silent-row-ceiling: a read with no bound stops at 1,000 rows and says nothing).
  const revs = pieceIds.length > 0
    ? await readEveryRow<{ piece_id: string; version: number; caption: string | null; versions: unknown }>('the captions that went', (from, to) =>
        db.from('social_piece_revisions').select('piece_id, version, caption, versions').in('piece_id', pieceIds).order('id', { ascending: true }).range(from, to),
      )
    : []
  // Every caption a piece ever carried on its platform, so a post is matched by the words it went with.
  const captionsOf = (pieceId: string, platform: string): string[] =>
    (revs ?? [])
      .filter((v) => v.piece_id === pieceId)
      .flatMap((v) => [String(v.caption ?? ''), String(((v.versions ?? {}) as Record<string, { caption?: string } | null>)[platform]?.caption ?? '')])
      .filter((c) => c.trim() !== '')
  const went: WentPost[] = goneRows.map((s) => ({
    pieceId: s.piece_id as string,
    platform: s.platform as Platform,
    postUrl: typeof s.published_ref === 'string' && /^https:/.test(s.published_ref) ? s.published_ref : null,
    wentAt: String(s.state === 'published' ? (s.published_at ?? s.go_at) : s.go_at),
    captions: captionsOf(s.piece_id as string, s.platform as string),
  }))
  const posts = [...(await list({ platform: 'instagram', since })), ...(await list({ platform: 'facebook', since }))]
  const m = matchBlotatoPosts(posts, went, now)
  if (m.rows.length > 0) {
    const { error } = await db.from('social_piece_figures').insert(
      m.rows.map((x) => ({ piece_id: x.pieceId, platform: x.platform, metric: x.metric, value: x.value, read_at: x.readAt, source: 'blotato', platform_post_id: x.platformPostId, post_url: x.postUrl })),
    )
    if (error) throw new Error(`the day's figures could not be kept: ${refusal(error.message)}`)
  }
  const { error: runErr } = await db.from('social_measure_runs').insert({ ran_at: now.toISOString(), kept: m.rows.length, matched: m.matched, unmatched: m.unmatched })
  if (runErr) throw new Error(`the day's read could not be kept: ${refusal(runErr.message)}`)
  return { state: 'read', written: m.rows.length, matched: m.matched, unmatched: m.unmatched }
}

/**
 * WHAT WORKED, FOR THE RESULTS CARD (car C, learn): the line learnFromFigures writes from the platforms' own figures of the
 * last 14 days, and the newest day's posts left unmatched, named (the PM's 23:09: never guessed).
 */
export async function readSocialLearning(db: Db, now: Date): Promise<{ line: string; ranAt: string | null; unmatched: Matched['unmatched'] }> {
  const since = new Date(now.getTime() - LEARN_DAYS * 86_400_000).toISOString()
  const { data: figs, error } = await db.from('social_piece_figures').select('piece_id, platform, metric, value, read_at, social_pieces(kind)').gte('read_at', since).limit(5000)
  if (error) throw new Error(`the platforms' figures: ${error.message}`)
  const figures: LearnFigure[] = (figs ?? []).map((f) => ({
    pieceId: f.piece_id as string,
    kind: String(((f.social_pieces ?? {}) as { kind?: string }).kind ?? 'unknown'),
    platform: f.platform as Platform,
    metric: f.metric as string,
    value: Number(f.value),
    readAt: f.read_at as string,
  }))
  const { data: runs } = await db.from('social_measure_runs').select('ran_at, unmatched').order('ran_at', { ascending: false }).limit(1)
  const run = (runs ?? [])[0] as { ran_at: string; unmatched: Matched['unmatched'] } | undefined
  return { line: learnFromFigures(figures, now).line, ranAt: run?.ran_at ?? null, unmatched: run?.unmatched ?? [] }
}

/** G4: a person's answer to one recommendation of a campaign's report, with the words and evidence shown now. */
export async function decideRecommendation(
  db: Db,
  input: { readonly campaignId: string; readonly rule: string; readonly decision: 'approved' | 'declined'; readonly by: string; readonly now: Date },
): Promise<WriteResult> {
  const { report } = await readSocialReport(db, { campaignId: input.campaignId, now: input.now })
  const rec = report?.recommendations.find((r) => r.rule === input.rule)
  if (rec === undefined) return { state: 'refused', reason: 'That recommendation is not in this week\'s report any more. Read the report again.' }
  const { error } = await db.from('social_report_decisions').insert({
    campaign_id: input.campaignId,
    rule: rec.rule,
    recommendation: rec.words,
    evidence: rec.evidence,
    decision: input.decision,
    decided_by: input.by,
  })
  if (error?.code === '23505') return { state: 'refused', reason: 'This recommendation has been answered already.' }
  return error ? { state: 'refused', reason: refusal(error.message) } : { state: 'kept' }
}
