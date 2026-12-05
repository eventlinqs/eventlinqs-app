import type { ReactNode } from 'react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { melbourneDay } from '@/lib/listings/discovery-day'
import { calendarHref, melbourneStamp } from '@/lib/admin/ops-day'
import { PageHeader, StatusChip, type ChipTone } from '@/components/admin/ui/admin-kit'
import { readEnteredPieceFigures, type EnteredPieceFigure } from '@/lib/growth/social-report'
import { kitWentAt, readKitTouchesSent } from '@/lib/social/kit-sent'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Social post | EventLinqs Admin',
  robots: { index: false, follow: false },
}

/**
 * /admin/social/piece/[pieceId], ONE SOCIAL POST IN FULL (founder directive of 5 December 2026, section 8): its creative
 * as drawn now, its caption, where it leads, its nights and campaign, its platforms with each one's scheduled time and
 * publishing state, its approvals, the platforms' own evidence that it went, and the figures read back from them. The
 * approve, edit and download presses stay where they are, on /admin/social, linked from here. Read only.
 */

const LINE = 'border-[var(--admin-line)]'
type Slide = { readonly headline?: string }

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className={`grid grid-cols-1 gap-1 border-b ${LINE} py-3 last:border-b-0 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4`}>
      <dt className="text-sm font-semibold text-[var(--admin-ink)]">{term}</dt>
      <dd className="min-w-0 break-words text-sm text-[var(--admin-soft)]">{children}</dd>
    </div>
  )
}

const STATE_TONE: Record<string, ChipTone> = { published: 'ok', scheduled: 'waits', held: 'fault', expired: 'off' }
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1).replace(/_/g, ' ') : s)

export default async function SocialPiecePage({ params }: { params: Promise<{ pieceId: string }> }) {
  const session = await requireAdminSession()
  if (!can(session, 'admin.network.manage')) redirect('/admin')
  const { pieceId } = await params
  if (!/^[0-9a-f-]{36}$/i.test(pieceId)) notFound()
  const db = createAdminClient()
  const today = melbourneDay(new Date())

  const failed = (err: unknown) => (err instanceof Error ? err.message : String(err))
  const [pieceRead, revisionRead, schedulesRead, approvalsRead, postingsRead, figuresRead] = await Promise.all([
    db.from('social_pieces').select('id, kind, city, format, purpose, objective, audience, link, campaign_id, planned_at, next_step, outcome').eq('id', pieceId).maybeSingle(),
    db.from('social_piece_revisions').select('version, caption, slides, event_ids, made_at, made_by, message').eq('piece_id', pieceId).order('version', { ascending: false }).limit(1).maybeSingle(),
    db.from('social_piece_schedules').select('id, platform, state, go_at, published_at, published_ref, held_reason, created_at').eq('piece_id', pieceId).order('go_at', { ascending: true }),
    db.from('social_piece_approvals').select('id, revision, approved_at').eq('piece_id', pieceId).order('approved_at', { ascending: false }),
    db.from('social_piece_postings').select('id, platform, post_url, posted_at').eq('piece_id', pieceId).order('posted_at', { ascending: false }),
    readEnteredPieceFigures(db, pieceId).then(
      (rows) => ({ rows, error: null as string | null }),
      (err: unknown) => ({ rows: [] as EnteredPieceFigure[], error: failed(err) }),
    ),
  ])
  if (pieceRead.error) throw new Error(`the post could not be read: ${pieceRead.error.message}`)
  const piece = pieceRead.data
  if (!piece) notFound()
  await recordAuditEvent({ action: 'admin.social.piece.view', targetType: 'social_piece', targetId: pieceId, session })

  // A failed read of the newest version is said on the page (unread below), never shown as a post with no caption.
  const revision = revisionRead.error ? null : revisionRead.data
  const rawSlides: unknown = revision?.slides
  const rawEvents: unknown = revision?.event_ids
  const slides: Slide[] = Array.isArray(rawSlides) ? (rawSlides as Slide[]) : []
  const eventIds: string[] = Array.isArray(rawEvents) ? rawEvents.filter((x): x is string => typeof x === 'string') : []
  const events = eventIds.length > 0 ? await db.from('events').select('id, title, start_date').in('id', eventIds.slice(0, 20)) : { data: [], error: null }
  const schedules = schedulesRead.error ? [] : (schedulesRead.data ?? [])
  const approvals = approvalsRead.error ? [] : (approvalsRead.data ?? [])
  const allPostings = postingsRead.error ? [] : (postingsRead.data ?? [])
  // The platforms' own posts. A partner kit marked sent by hand is a posting with post_url 'sent': not a post.
  const postings = allPostings.filter((p) => p.post_url !== 'sent')
  // Whether a partner kit went is decided in src/lib/social/kit-sent.ts: by hand or by the email Lawal sent, the earlier.
  const isKit = piece.kind === 'partner_kit'
  const kitLink = piece.link ? String(piece.link) : null
  let kitWent: string | null = null
  let kitUnread: string | null = null
  if (isKit && !postingsRead.error) {
    const handSentAt = allPostings.filter((p) => p.post_url === 'sent').map((p) => String(p.posted_at)).sort()[0] ?? null
    try {
      const touches = await readKitTouchesSent(db, [kitLink])
      kitWent = kitWentAt(handSentAt, kitLink ? (touches.get(kitLink) ?? null) : null)
    } catch (err) {
      kitUnread = failed(err)
    }
  }
  // The newest figure of each platform and measure a person entered from the platform's insights (K14: never a count).
  const figures = figuresRead.rows
  const approvedNewest = revision ? approvals.some((a) => a.revision === revision.version) : false
  const unread = [
    ...[revisionRead, schedulesRead, approvalsRead, postingsRead, events].map((r) => r.error?.message),
    figuresRead.error,
    kitUnread ? `whether the kit went: ${kitUnread}` : null,
  ].filter(Boolean)
  const title = `${cap(String(piece.kind ?? 'post'))}${piece.city ? ` for ${cap(String(piece.city))}` : ''}`
  const firstDue = schedules[0]?.go_at ? melbourneDay(new Date(schedules[0].go_at)) : today

  return (
    <div>
      <nav aria-label="Where this page sits" className="mb-4 text-sm text-[var(--admin-muted)]">
        <ol className="flex flex-wrap items-center gap-1">
          <li>
            <Link prefetch={false} href={`${calendarHref({ day: firstDue, tab: 'social' })}&src=due`} className="underline-offset-2 hover:underline">
              Social posts, calendar
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li aria-current="page" className="font-semibold text-[var(--admin-ink)]">
            {title}
          </li>
        </ol>
      </nav>
      <PageHeader
        eyebrow="Social post"
        title={title}
        description={piece.purpose ? String(piece.purpose) : undefined}
        action={
          <Link prefetch={false} href={`/admin/social#piece-${pieceId}`} className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--admin-line-strong)] px-5 text-sm font-semibold text-[var(--admin-ink)] hover:bg-[var(--admin-tint-strong)]">
            Approve, edit or download
          </Link>
        }
      />
      {unread.length > 0 ? (
        <p role="status" className="mb-6 rounded-xl border border-rose-300/60 bg-rose-50 p-4 text-sm text-rose-900">
          Not read: {unread.join('; ')}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <section aria-labelledby="piece-creative">
          <h2 id="piece-creative" className="mb-3 font-display text-base font-semibold text-[var(--admin-ink)]">
            The creative{revision ? `, drawing ${revision.version}` : ''}
          </h2>
          {slides.length > 0 ? (
            <ol className="grid grid-cols-2 gap-3">
              {slides.map((s, i) => (
                <li key={i}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- an admin route behind the session cookie, which the image optimiser cannot fetch */}
                  <img src={`/admin/social/piece/${pieceId}/${i + 1}?v=${revision?.version ?? 0}`} alt={`Slide ${i + 1} of ${slides.length}${s.headline ? `: ${s.headline}` : ''}`} loading="lazy" className={`w-full rounded-lg border ${LINE}`} />
                </li>
              ))}
            </ol>
          ) : (
            <p className={`rounded-xl border border-dashed ${LINE} p-6 text-sm text-[var(--admin-soft)]`}>This post has no drawing recorded.</p>
          )}
          <h3 className="mb-2 mt-6 text-sm font-semibold text-[var(--admin-ink)]">Caption</h3>
          <p className={`whitespace-pre-line rounded-xl border ${LINE} bg-[var(--admin-paper)] p-4 text-sm text-[var(--admin-soft)]`}>{revision?.caption ? String(revision.caption) : 'No caption recorded.'}</p>
        </section>

        <div className="space-y-8">
          <section aria-labelledby="piece-facts" className={`rounded-xl border ${LINE} bg-[var(--admin-paper)] px-5`}>
            <h2 id="piece-facts" className="sr-only">
              The post
            </h2>
            <dl>
              <Row term="Approval">{approvals.length === 0 ? 'Not approved' : approvedNewest ? `Approved ${melbourneStamp(approvals[0].approved_at, today)} (this drawing)` : `An earlier drawing was approved ${melbourneStamp(approvals[0].approved_at, today)}; this drawing is not`}</Row>
              <Row term="Destination">{piece.link ? <a href={String(piece.link)} className="underline underline-offset-2" rel="noopener noreferrer" target="_blank">{String(piece.link)}</a> : 'none'}</Row>
              <Row term="Nights">
                {(events.data ?? []).length > 0 ? (
                  <ul className="space-y-1">
                    {((events.data ?? []) as { id: string; title: string; start_date: string }[]).map((e) => (
                      <li key={e.id}>
                        <Link prefetch={false} href={`/admin/events/${e.id}`} className="underline underline-offset-2">
                          {e.title}
                        </Link>{' '}
                        <span className="text-xs">({melbourneStamp(e.start_date, today)})</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  'none recorded'
                )}
              </Row>
              {isKit ? <Row term="Partner kit">{kitWent ? `Sent ${melbourneStamp(kitWent, today)}` : kitUnread ? 'not read' : 'Not sent yet'}</Row> : null}
              <Row term="Campaign">{piece.campaign_id ? `the social week ${String(piece.campaign_id).slice(0, 8)}` : 'none'}</Row>
              <Row term="Format and audience">{[piece.format, piece.audience, piece.objective].filter(Boolean).map(String).map(cap).join(', ') || 'not recorded'}</Row>
              <Row term="Planned">{piece.planned_at ? melbourneStamp(String(piece.planned_at), today) : 'not recorded'}</Row>
              <Row term="Drawn">{revision ? `${melbourneStamp(String(revision.made_at), today)} by the ${String(revision.made_by)}` : 'not recorded'}</Row>
            </dl>
          </section>

          <section aria-labelledby="piece-platforms">
            <h2 id="piece-platforms" className="mb-3 font-display text-base font-semibold text-[var(--admin-ink)]">
              Platforms and publishing
            </h2>
            {schedules.length === 0 ? (
              <p className={`rounded-xl border border-dashed ${LINE} p-6 text-sm text-[var(--admin-soft)]`}>Not scheduled on any platform yet.</p>
            ) : (
              <ul className={`divide-y divide-[var(--admin-line)] rounded-xl border ${LINE} bg-[var(--admin-paper)]`}>
                {schedules.map((s) => (
                  <li key={s.id} className="px-4 py-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--admin-ink)]">{cap(String(s.platform))}</span>
                      <StatusChip tone={STATE_TONE[String(s.state)] ?? 'info'}>{cap(String(s.state))}</StatusChip>
                    </div>
                    <p className="mt-1 text-[var(--admin-soft)]">
                      Due {melbourneStamp(String(s.go_at), today)}
                      {s.published_at ? `, published ${melbourneStamp(String(s.published_at), today)}` : ''}
                      {s.published_ref ? `, reference ${String(s.published_ref)}` : ''}
                    </p>
                    {s.held_reason ? <p className="mt-1 text-xs text-rose-800">Held: {String(s.held_reason)}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="piece-evidence">
            <h2 id="piece-evidence" className="mb-3 font-display text-base font-semibold text-[var(--admin-ink)]">
              Evidence and figures
            </h2>
            {postings.length === 0 && figures.length === 0 ? (
              <p className={`rounded-xl border border-dashed ${LINE} p-6 text-sm text-[var(--admin-soft)]`}>No posting recorded and no figures read back yet.</p>
            ) : (
              <div className="space-y-3">
                {postings.map((p) => (
                  <p key={p.id} className="text-sm text-[var(--admin-soft)]">
                    {cap(String(p.platform))}, posted {melbourneStamp(String(p.posted_at), today)}:{' '}
                    <a href={String(p.post_url)} className="underline underline-offset-2" rel="noopener noreferrer" target="_blank">
                      the post
                    </a>
                  </p>
                ))}
                {figures.length > 0 ? (
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--admin-ink)]">The platforms’ own figures</h3>
                    <p className="text-xs text-[var(--admin-muted)]">Entered by a person from each platform’s insights, the newest of each; never added to what EventLinqs counted.</p>
                    <ul className={`mt-2 divide-y divide-[var(--admin-line)] rounded-xl border ${LINE} bg-[var(--admin-paper)]`}>
                      {figures.map((f) => (
                        <li key={`${f.platform}:${f.metric}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2 text-sm">
                          <span className="text-[var(--admin-ink)]">
                            {cap(f.platform)} {f.metric.replace(/_/g, ' ')}: <span className="font-semibold tabular-nums">{f.value}</span>
                          </span>
                          <span className="text-xs text-[var(--admin-muted)]">read {melbourneStamp(f.readAt, today)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
