import { piecePlainState, postState, type PlainState } from '@/lib/social/post-state'
import { parseMomentKey } from '@/lib/social/lifecycle-plan'
import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { formatPlatformDateTime } from '@/lib/dates/event-time'
import { cadenceFor, lastPosted, readAssets, readCampaign, readImageRequests, readPosts, type AssetRow, type PieceRow, type PostRow } from '@/lib/social/store'
import { imageRightsLine, readImageRights, type ImageRightsReport } from '@/lib/media/image-rights'
import { readBlotatoTargets, type BlotatoTargets } from '@/lib/social/blotato-targets'
import { CHECK_ITEMS } from '@/lib/social/studio-check'
import { readStudioProofs, type StudioProof, type StudioProofs } from '@/lib/social/studio-proof'
import { readReliability, reliabilityLine, type Reliability } from '@/lib/social/scorecard'
import { CopyLinkButton } from '@/components/launch-kit/copy-link-button'
import { PendingButton } from '@/components/admin/ui/pending-button'
import { AdminToast } from '@/components/admin/ui/admin-toast'
import { FORMAT_NAME, cadenceLine, nextAllowed, type CadenceRule, type SocialFormat } from '@/lib/social/cadence'
import {
  addAssetAction,
  withdrawAssetAction,
  approveAction,
  approvePieceAction,
  approveWeekAction,
  decideAssetAction,
  editPieceAction,
  excludeNightAction,
  planWeekAction,
  recordPieceAction,
  recordPostedAction,
  regeneratePieceAction,
  rejectPieceAction,
  writeWordsAction,
} from './actions'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Social posts | EventLinqs Admin',
  robots: { index: false, follow: false },
}

/**
 * EVENTLINQS' OWN POSTS, PLANNED, APPROVED AND COUNTED (item 11, the social engine; docs/SOCIAL-ENGINE.md).
 *
 * First what the posts brought in the last 30 days: tickets and money, then people who arrived and pressed out to the
 * organiser's page, each through a post's own link. Then the week's posts by city, each a Launch Kit card with the
 * night's own photo and the kit's own words: change the words, approve the newest, post it on Instagram by hand, and
 * paste its address here. Then the posts that went, each with what it brought. Likes are never shown.
 */

const BUTTON =
  'inline-flex min-h-[44px] items-center rounded-full bg-[var(--brand-accent)] px-5 text-sm font-semibold text-[var(--color-navy-950)]'
const QUIET =
  'inline-flex min-h-[44px] items-center rounded-full border border-[var(--admin-line)] px-5 text-sm font-semibold text-[var(--admin-soft)] hover:border-[var(--admin-line-strong)] hover:text-[var(--admin-ink)]'
const FIELD = 'block w-full rounded-lg border border-[var(--admin-line)] bg-[var(--admin-tint)] p-3 text-[13px] text-[var(--admin-ink)]'

const money = (cents: number): string => new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' }).format(cents / 100)

function ruleLine(format: SocialFormat, rule: CadenceRule, next: Date, now: Date): string {
  const when = next.getTime() <= now.getTime() ? 'one may go now' : `the next may go ${formatPlatformDateTime(next.toISOString())}`
  return cadenceLine(format, rule, when)
}

function Results({ r }: { r: PostRow['result'] }) {
  return (
    <p className="text-sm text-[var(--admin-soft)]" data-result>
      {r.tickets} ticket{r.tickets === 1 ? '' : 's'}, {money(r.cents)}. {r.arrived} arrived, {r.pressedOut} pressed out to book.
    </p>
  )
}

function Post({ p }: { p: PostRow }) {
  const card = `/admin/social/card/${p.id}`
  return (
    <li id={`post-${p.id}`} data-post={p.id} data-format={p.format} className="scroll-mt-24 grid grid-cols-1 gap-4 rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4 md:grid-cols-[180px_minmax(0,1fr)]">
      {/* eslint-disable-next-line @next/next/no-img-element -- a staff preview of a rendered card, never a public image */}
      <img src={card} alt={`${FORMAT_NAME[p.format].one} for ${p.eventTitle}`} loading="lazy" className="w-full max-w-[180px] rounded-lg border border-[var(--admin-line)]" />
      <div className="min-w-0">
        <p className="text-[11px] uppercase tracking-[0.18em] text-[var(--admin-muted)]">
          Instagram {FORMAT_NAME[p.format].one.toLowerCase()}, {formatPlatformDateTime(p.eventStart)}
        </p>
        <h3 className="mt-1 font-display text-base font-semibold text-[var(--admin-ink)]">{p.eventTitle}</h3>
        {p.draft === null ? (
          <p data-state="no-words" className="mt-2 text-sm text-[var(--admin-soft)]">
            No words are kept for this post yet. Write them below.
          </p>
        ) : null}
        {p.postedAt === null ? (
          <>
            <form action={writeWordsAction} className="mt-3">
              <input type="hidden" name="post" value={p.id} />
              <label className="text-[11px] uppercase tracking-[0.18em] text-[var(--admin-muted)]" htmlFor={`words-${p.id}`}>
                The words{p.draft === null ? '' : `, version ${p.draft.version}${p.draft.writtenBy === 'kit' ? ', the Launch Kit’s' : ', yours'}`}
              </label>
              <textarea id={`words-${p.id}`} name="caption" data-words defaultValue={p.draft?.caption ?? `\n\n${p.link}`} rows={9} className={`mt-1 ${FIELD}`} />
              <p className="mt-1 text-xs text-[var(--admin-muted)]">Keep the link {p.link}. Every number must be one the listing holds.</p>
              <PendingButton press="words" pending="Keeping your words" className={`mt-2 ${QUIET}`}>
                Keep these words
              </PendingButton>
            </form>
            <div className="mt-3 flex flex-wrap gap-3">
              <a href={`${card}?download=1`} className={QUIET} data-press="download">
                Download the card
              </a>
              {p.draft !== null && p.approvedAt === null ? (
                <form action={approveAction}>
                  <input type="hidden" name="draft" value={p.draft.id} />
                  <PendingButton press="approve" pending="Approving" className={BUTTON}>
                    Approve version {p.draft.version}
                  </PendingButton>
                </form>
              ) : null}
            </div>
            {p.approvedAt !== null ? (
              <form action={recordPostedAction} className="mt-3 flex flex-wrap items-end gap-3">
                <input type="hidden" name="post" value={p.id} />
                <label className="min-w-0 flex-1 text-sm text-[var(--admin-soft)]">
                  Approved {formatPlatformDateTime(p.approvedAt)}. Posted? Paste its address
                  <input name="url" type="url" required placeholder="https://www.instagram.com/p/" data-posted-url className={`mt-1 ${FIELD}`} />
                </label>
                <PendingButton press="posted" pending="Recording" className={BUTTON}>
                  Record it
                </PendingButton>
              </form>
            ) : null}
          </>
        ) : (
          <div className="mt-2">
            <p className="text-sm text-[var(--admin-soft)]">
              Went {formatPlatformDateTime(p.postedAt)}.{' '}
              {p.postUrl === null ? null : (
                <a href={p.postUrl} target="_blank" rel="noopener noreferrer" className="underline decoration-[var(--admin-muted)] underline-offset-4 hover:decoration-[var(--admin-muted)]">
                  See the post
                </a>
              )}
            </p>
            <Results r={p.result} />
          </div>
        )}
      </div>
    </li>
  )
}

const KIND_NAME: Record<PieceRow['kind'], string> = {
  week_ahead: 'Monday · The week ahead',
  discovery_reel: 'Wednesday · Discovery Reel frames',
  weekend_carousel: 'Thursday · The weekend guide',
  venue_spotlight: 'Friday · Venue spotlight',
  organiser_campaign: 'Organiser campaign',
  partner_kit: 'Partner kit',
  brand_campaign: 'The weekend brand piece',
  tonight_tomorrow: 'Friday · Tonight and Tomorrow',
  category_spotlight: 'Category Spotlight',
  coming_up: 'Sunday · Coming up',
  daily_poster: 'Daily poster',
  free_week: 'Wednesday and Sunday · Free this week',
  tonight: 'Tonight · a story on its own evening',
  creative: 'Creative engine · a finished piece from the intake',
}
const AUDIENCE_NAME: Record<PieceRow['audience'], string> = { attendees: 'Attendees', organisers: 'Organisers and promoters', venues: 'Venues', partners: 'Community partners' }
const OBJECTIVE_NAME: Record<PieceRow['objective'], string> = { audience_growth: 'Audience growth', organiser_growth: 'Organiser growth' }
const MODE_NAME: Record<PieceRow['revision']['mode'], string> = {
  photo_led: "Treatment A, the owner's own photograph through an approved row",
  graphic_led: "Treatment C, EventLinqs' own art",
  type_led: 'Treatment B, editorial type, no image needed',
}
const STATE_NAME: Record<PieceRow['state'], string> = { drafted: 'Drafted', rejected: 'Rejected', approved: 'Approved', gone: 'Gone' }
/** A piece's state in plain words (post-state.ts piecePlainState; the PM's 16:40 of 21 November 2026, AV (f)). */
const PLAIN_NAME: Record<PlainState, string> = { planned: 'Planned', ready: 'Ready', scheduled: 'Scheduled', published: 'Published', blocked: 'Blocked', failed: 'Failed', expired: 'Expired' }
const melbourneToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const ASSET_STATE_NAME: Record<string, string> = {
  organiser_authorised: 'Organiser authorised',
  separately_licensed: 'Separately licensed',
  native_share: 'Native share of their own post',
  original_design: 'Original EventLinqs design',
}

/** What the phone shows (car Q, the PM's 17:00 of 27 November 2026; src/lib/social/studio-proof.ts): each slide as the
 * studio's phone view stored it, 390 px wide, and the ten item checklist's result, slide by slide. */
function StudioProofView({ proof }: { proof: StudioProof }) {
  return (
    <div data-phone-check={proof.passed ? 'passed' : 'not-passed'} className="mt-3">
      <p className="text-xs uppercase tracking-[0.14em] text-[var(--admin-muted)]">What the phone shows, 390 px wide</p>
      <ol className="relative mt-1 flex gap-3 overflow-x-auto pb-2" aria-label="Phone views">
        {proof.phoneViews.map((url, i) => (
          <li key={i} data-phone-view={i + 1} className="w-[390px] max-w-full shrink-0">
            {url ? (
              // eslint-disable-next-line @next/next/no-img-element -- the studio's stored phone view, shown at its own width, never resized by the optimiser
              <img src={url} alt={`Slide ${i + 1} as a phone shows it`} loading="lazy" className="w-full rounded-lg border border-[var(--admin-line)]" />
            ) : (
              <p className="rounded-lg border border-[var(--admin-line)] p-4 text-sm text-[var(--admin-soft)]">Slide {i + 1}: no phone view stored</p>
            )}
          </li>
        ))}
      </ol>
      <p data-check-line className="mt-2 text-sm text-[var(--admin-ink)]">
        {proof.line}
      </p>
      {proof.scores.some((s) => s.engine !== null || s.pm !== null) ? (
        <div data-scorecard className="mt-3 text-sm text-[var(--admin-ink)]">
          <p className="text-xs uppercase tracking-[0.14em] text-[var(--admin-muted)]">The scorecard, out of 10 (the floor is 9)</p>
          <ul className="mt-1 space-y-1">
            {proof.scores.map((s) => (
              <li key={s.key} data-measure={s.key} data-below={s.below ? 'yes' : 'no'}>
                <span className="font-semibold">{s.name}</span>
                {`: engine ${s.engine ?? 'not scored'}, PM ${s.pm ?? 'not scored'}${s.below ? ' (under the floor)' : ''}`}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {proof.rows.length === 0 ? null : (
        <details className="mt-1 text-sm text-[var(--admin-soft)]">
          <summary className="flex min-h-[44px] cursor-pointer items-center text-[var(--admin-ink)] underline">The ten items, slide by slide</summary>
          {proof.rows.map((slide) => (
            <div key={slide.slide} data-check-slide={slide.slide} className="mt-2">
              <p className="font-semibold text-[var(--admin-ink)]">Slide {slide.slide}</p>
              <ul className="mt-1 space-y-1">
                {slide.items.map((it) => (
                  <li key={it.item} data-check-item={it.item} data-pass={it.pass ? 'yes' : 'no'}>
                    {it.pass ? 'Pass' : 'NOT PASSED'} · {it.item}. {CHECK_ITEMS[it.item - 1] ?? 'an item outside the ten'}: {it.seen || 'nothing written on what was seen'}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </details>
      )}
    </div>
  )
}

/** One piece of the week's campaign, phone ready, with its picks, its history and every decision on it (A6, B4, K6, K7). */
/** What a press on this piece did (actions.ts pressAddress: ?at=<piece>), said at its top, where the page lands. */
type PressSaid = { readonly words: string; readonly tone: 'ok' | 'refused' }

function Piece({ p, proof, said }: { p: PieceRow; proof?: StudioProof; said?: PressSaid }) {
  const r = p.revision
  const plain = piecePlainState({
    state: p.state,
    postUrl: p.postUrl,
    schedule: p.schedule,
    rejectedReason: p.decisions.find((d) => d.revision === r.version && d.decision === 'rejected')?.reason ?? null,
    momentDay: parseMomentKey(p.momentKey ?? null)?.day ?? null,
    today: melbourneToday(),
  })
  return (
    <li id={`piece-${p.id}`} data-piece={p.id} data-kind={p.kind} data-state={p.state} data-version={r.version} className="scroll-mt-24 rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-base font-semibold text-[var(--admin-ink)]">
          {KIND_NAME[p.kind]}
          {p.partnerName ? `: ${p.partnerName}` : ''} <span className="text-[var(--admin-muted)]">· {p.city}</span>
        </h3>
        <span data-plain-state={plain.state} className="text-xs uppercase tracking-[0.14em] text-[var(--admin-soft)]">
          {PLAIN_NAME[plain.state]} · {STATE_NAME[p.state]} · version {r.version}
        </span>
      </div>
      <p data-plain-why className="mt-1 text-sm text-[var(--admin-soft)]">{plain.why}</p>
      {said ? (
        <p role={said.tone === 'ok' ? 'status' : 'alert'} data-piece-said={said.tone} className={said.tone === 'ok' ? 'mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-800' : 'mt-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-800'}>
          {said.words}
        </p>
      ) : null}
      {p.schedule.length > 0 && p.state !== 'gone' ? (
        <p data-schedule className="mt-2 text-sm text-[var(--admin-soft)]">
          {p.schedule
            .map((row) =>
              // Each post's state by its provider's own id (src/lib/social/post-state.ts): submitted is never called published.
              postState(row).state === 'scheduled'
                ? `${row.platform === 'instagram' ? 'Instagram' : 'Facebook'}: scheduled for ${formatPlatformDateTime(row.goAt)}`
                : `${row.platform === 'instagram' ? 'Instagram' : 'Facebook'}: ${postState(row).words}`,
            )
            .join('. ')}
          . A post goes by itself only while publishing is switched on, and is called published only once its public address is read back.
        </p>
      ) : null}
      <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-[150px_minmax(0,1fr)]">
        <dt className="text-[var(--admin-muted)]">Audience</dt>
        <dd data-audience className="text-[var(--admin-ink)]">{AUDIENCE_NAME[p.audience]}</dd>
        <dt className="text-[var(--admin-muted)]">Objective</dt>
        <dd data-objective className="text-[var(--admin-ink)]">{OBJECTIVE_NAME[p.objective]}</dd>
        <dt className="text-[var(--admin-muted)]">Purpose</dt>
        <dd className="text-[var(--admin-ink)]">{p.purpose}</dd>
        <dt className="text-[var(--admin-muted)]">Call to action</dt>
        <dd className="text-[var(--admin-ink)]">{p.nextStep}</dd>
        <dt className="text-[var(--admin-muted)]">Measured by</dt>
        <dd className="text-[var(--admin-ink)]">{p.outcome}</dd>
        <dt className="text-[var(--admin-muted)]">Look</dt>
        <dd data-mode={r.mode} className="text-[var(--admin-ink)]">{MODE_NAME[r.mode]}</dd>
      </dl>
      {r.picks.length === 0 ? null : (
        <div data-picks className="mt-3">
          <p className="text-xs uppercase tracking-[0.14em] text-[var(--admin-muted)]">Why each night is in it</p>
          <ul className="mt-1 space-y-2">
            {r.picks.map((pick) => (
              <li key={pick.eventId} data-pick={pick.eventId} className="flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--admin-ink)]">
                <span>{pick.reason}</span>
                {p.state === 'gone' ? null : (
                  <form action={excludeNightAction} className="flex items-center gap-2">
                    <input type="hidden" name="event" value={pick.eventId} />
                    <label className="sr-only" htmlFor={`out-${p.id}-${pick.eventId}`}>
                      Why leave it out
                    </label>
                    <input id={`out-${p.id}-${pick.eventId}`} name="reason" required minLength={3} placeholder="Why leave it out" className={`${FIELD} max-w-[180px]`} />
                    <PendingButton press="leave-out" pending="Leaving it out" className={QUIET}>
                      Leave out
                    </PendingButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <ol className="relative mt-4 flex gap-3 overflow-x-auto pb-2" aria-label="Slides">
        {r.slides.map((_, i) => (
          <li key={i} className="shrink-0">
            <a href={`/admin/social/piece/${p.id}/${i + 1}?download=1`} data-press="slide" className="block">
              {/* eslint-disable-next-line @next/next/no-img-element -- an admin route behind the session cookie, which the image optimiser cannot fetch */}
              <img src={`/admin/social/piece/${p.id}/${i + 1}?v=${r.version}`} alt={`Slide ${i + 1} of ${r.slides.length}`} loading="lazy" className="w-[120px] rounded-lg border border-[var(--admin-line)]" />
              <span className="mt-1 block text-center text-xs text-[var(--admin-soft)]">Download {i + 1}</span>
            </a>
            {p.format === 'feed' ? (
              <a href={`/admin/social/piece/${p.id}/${i + 1}?format=square&download=1`} data-press="slide-square" className="mt-1 flex min-h-[44px] items-center justify-center text-xs text-[var(--admin-soft)] underline">
                Square
              </a>
            ) : null}
          </li>
        ))}
      </ol>
      {proof ? <StudioProofView proof={proof} /> : null}
      {p.kind === 'discovery_reel' ? (
        <a href={`/admin/social/piece/${p.id}/reel?download=1&v=${r.version}`} className={`${QUIET} mt-2`} data-press="reel-mp4">
          Download the Reel (MP4)
        </a>
      ) : null}
      <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
        {(['instagram', 'facebook'] as const).map((platform) => (
          <form key={platform} action={editPieceAction} data-version={platform}>
            <input type="hidden" name="piece" value={p.id} />
            <input type="hidden" name="platform" value={platform} />
            <label className="text-xs uppercase tracking-[0.14em] text-[var(--admin-muted)]" htmlFor={`words-${p.id}-${platform}`}>
              {platform === 'instagram' ? 'Instagram' : 'Facebook'} · {r.versions[platform].crop}
            </label>
            <textarea id={`words-${p.id}-${platform}`} name="caption" rows={7} defaultValue={r.versions[platform].caption} className={`mt-1 ${FIELD}`} />
            <div className="mt-2 flex flex-wrap gap-2">
              <CopyLinkButton url={r.versions[platform].caption} label={`Copy the ${platform === 'instagram' ? 'Instagram' : 'Facebook'} words`} variant="dark" />
              {p.state === 'gone' ? null : (
                <PendingButton press="edit-words" pending="Keeping your edit" className={QUIET}>
                  Keep my edit
                </PendingButton>
              )}
            </div>
          </form>
        ))}
      </div>
      {r.message ? (
        <div className="mt-4" data-message>
          <p className="text-xs uppercase tracking-[0.14em] text-[var(--admin-muted)]">The message to send {p.partnerName}</p>
          <textarea readOnly rows={9} defaultValue={r.message} className={`mt-1 ${FIELD}`} aria-label={`Message to ${p.partnerName}`} />
          <div className="mt-2">
            <CopyLinkButton url={r.message} label="Copy the message" variant="dark" />
          </div>
        </div>
      ) : p.kind === 'partner_kit' ? (
        <p data-message="waiting" className="mt-4 text-sm text-[var(--admin-soft)]">
          The message to {p.partnerName} waits for the project manager&apos;s words in your own voice. Their story card and their own link are ready.
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <a href={p.link} target="_blank" rel="noopener" data-press="open" className={QUIET}>
          Open its page
        </a>
        {p.state === 'drafted' ? (
          <form action={approvePieceAction}>
            <input type="hidden" name="piece" value={p.id} />
            <PendingButton press="approve-piece" pending="Checking and approving" className={BUTTON}>
              Check and approve
            </PendingButton>
          </form>
        ) : null}
        {p.state === 'approved' ? (
          <form action={recordPieceAction} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="piece" value={p.id} />
            {p.kind === 'partner_kit' ? (
              <>
                <input type="hidden" name="url" value="sent" />
                <PendingButton press="sent" pending="Recording" className={BUTTON}>
                  I sent it
                </PendingButton>
              </>
            ) : (
              <>
                <label className="sr-only" htmlFor={`gone-${p.id}`}>
                  The post&apos;s address
                </label>
                <input id={`gone-${p.id}`} name="url" type="url" required placeholder="https://www.instagram.com/p/" className={`${FIELD} max-w-xs`} />
                <PendingButton press="piece-posted" pending="Recording" className={BUTTON}>
                  Record it
                </PendingButton>
              </>
            )}
          </form>
        ) : null}
        {p.state === 'gone' && p.postUrl ? <span className="text-sm text-[var(--admin-soft)]">{p.postUrl === 'sent' ? 'Sent.' : p.postUrl}</span> : null}
      </div>
      {p.state === 'gone' ? null : (
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {([
            [rejectPieceAction, 'reject-piece', 'Reject', 'Why reject it'],
            [regeneratePieceAction, 'regenerate-piece', 'Regenerate', 'Why regenerate it'],
          ] as const).map(([action, press, label, placeholder]) => (
            <form key={press} action={action} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="piece" value={p.id} />
              <label className="sr-only" htmlFor={`${press}-${p.id}`}>
                {placeholder}
              </label>
              <input id={`${press}-${p.id}`} name="reason" required minLength={3} placeholder={placeholder} className={`${FIELD} max-w-[220px]`} />
              <PendingButton press={press} pending={press === 'reject-piece' ? 'Rejecting' : 'Regenerating'} className={QUIET}>
                {label}
              </PendingButton>
            </form>
          ))}
        </div>
      )}
      {p.history.length > 1 || p.decisions.length > 0 ? (
        <details data-history className="mt-3 text-sm text-[var(--admin-soft)]">
          <summary className="cursor-pointer">History</summary>
          <ul className="mt-2 space-y-1">
            {p.history.map((h) => (
              <li key={`v${h.version}`}>
                Version {h.version}: {h.madeBy === 'planner' ? 'planned' : h.madeBy === 'edit' ? 'edited' : 'regenerated'}, {formatPlatformDateTime(h.madeAt)}
              </li>
            ))}
            {p.decisions.map((d) => (
              <li key={`${d.at}${d.decision}`}>
                Version {d.revision}: {d.decision}, &ldquo;{d.reason}&rdquo;
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  )
}

function CampaignSection({
  campaign,
  requests,
  studio,
  pressed,
}: {
  campaign: { weekStart: string; pieces: PieceRow[]; excluded: string[] } | null
  requests: { eventTitle: string; hostName: string; message: string | null }[]
  studio: StudioProofs & { readonly unread?: string }
  pressed: (PressSaid & { readonly piece: string }) | null
}) {
  return (
    <section data-section="campaign" className="mb-8">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-display text-lg font-semibold text-[var(--admin-ink)]">This week&apos;s campaign</h2>
        <div className="flex flex-wrap items-center gap-2">
          <form action={planWeekAction}>
            <PendingButton press="plan-campaign" pending="Planning the week" className={QUIET}>
              Plan this week
            </PendingButton>
          </form>
          {campaign !== null && campaign.pieces.some((p) => p.state === 'drafted') ? (
            <form action={approveWeekAction}>
              <PendingButton press="approve-week" pending="Checking and approving" className={BUTTON}>
                Check and approve every piece waiting
              </PendingButton>
            </form>
          ) : null}
        </div>
      </div>
      <p className="mb-4 max-w-2xl text-sm text-[var(--admin-soft)]">
        One campaign a week: the week ahead and the weekend guide for each city, a Discovery Reel, a venue spotlight, the organiser campaign, and a
        partner kit for every organiser featured. Each piece says why each night is in it. A night is always told in original EventLinqs design; an
        image of someone else&apos;s is used only where it is approved below. Nothing is approved until its nights, links, admission, images and
        page are checked again, and nothing goes until you post it.
      </p>
      {campaign === null || campaign.pieces.length === 0 ? (
        <p data-state="no-campaign" className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-6 text-sm text-[var(--admin-soft)]">
          No campaign for this week yet. Plan this week to build it from the published nights.
        </p>
      ) : (
        <ul className="space-y-4">
          {campaign.pieces.map((p) => (
            <Piece key={p.id} p={p} proof={studio.byPiece.get(p.id)} said={pressed?.piece === p.id ? pressed : undefined} />
          ))}
        </ul>
      )}
      {studio.unread ? (
        <p data-studio-unread className="mt-4 text-sm text-[var(--admin-soft)]">
          The studio&apos;s phone checks could not be read: {studio.unread}
        </p>
      ) : null}
      {studio.held.length === 0 ? null : (
        <div data-section="studio-held" className="mt-6">
          <h3 className="mb-3 font-display text-base font-semibold text-[var(--admin-ink)]">Studio pieces the phone check holds</h3>
          <ul className="space-y-2">
            {studio.held.map((h) => (
              <li key={h.pieceKey} data-held={h.pieceKey} className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4 text-sm text-[var(--admin-ink)]">
                <span className="font-semibold">{h.pieceKey}</span>: {h.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      {requests.length === 0 ? null : (
        <div data-section="image-requests" className="mt-6">
          <h3 className="mb-3 font-display text-base font-semibold text-[var(--admin-ink)]">Nights to ask organisers an image for</h3>
          <ul className="space-y-4">
            {/* One ask per show (the admin sweep of 15 November 2026: a weekly night, 'Laugh Lab' at La La Land CBD, was listed
                once per session under one React key, so its organiser would have been asked twice). */}
            {[...new Map(requests.map((q) => [`${q.hostName} | ${q.eventTitle}`, q])).values()].map((q) => (
              <li key={`${q.hostName} | ${q.eventTitle}`} className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4">
                <p className="text-sm text-[var(--admin-ink)]">
                  {q.eventTitle} <span className="text-[var(--admin-muted)]">· {q.hostName}</span>
                </p>
                {q.message ? (
                  <>
                    <textarea readOnly rows={7} defaultValue={q.message} className={`mt-2 ${FIELD}`} aria-label={`Image request to ${q.hostName}`} />
                    <div className="mt-2">
                      <CopyLinkButton url={q.message} label="Copy the request" variant="dark" />
                    </div>
                  </>
                ) : (
                  <p className="mt-1 text-sm text-[var(--admin-soft)]">Shown in EventLinqs design until they send an image. The words to ask wait for the project manager&apos;s text in your own voice.</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function RegisterSection({ assets }: { assets: AssetRow[] }) {
  return (
    <section data-section="asset-register" className="mt-10">
      <h2 className="mb-2 font-display text-lg font-semibold text-[var(--admin-ink)]">Images and their rights</h2>
      <p className="mb-4 max-w-2xl text-sm text-[var(--admin-soft)]">
        Talking about a night needs no permission; using someone else&apos;s image does. An image is used only from an approved row here: organiser
        authorised, separately licensed, or a native share of their own post, with its source, rights holder, credit, scope, and any expiry or
        restriction. Being public, credited or redesigned is never permission.
      </p>
      <form action={addAssetAction} className="mb-6 grid grid-cols-1 gap-3 rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4 md:grid-cols-2">
        <label className="text-sm text-[var(--admin-soft)]">
          Its state
          <select name="assetState" defaultValue="organiser_authorised" className={`mt-1 ${FIELD}`}>
            <option value="organiser_authorised">Organiser authorised</option>
            <option value="separately_licensed">Separately licensed</option>
            <option value="native_share">Native share of their own post</option>
          </select>
        </label>
        <label className="text-sm text-[var(--admin-soft)]">
          Its type
          <select name="assetType" defaultValue="photo" className={`mt-1 ${FIELD}`}>
            <option value="photo">Photo</option>
            <option value="artwork">Artwork</option>
            <option value="video">Video</option>
            <option value="post">Their post</option>
          </select>
        </label>
        {([
          ['assetUrl', 'The stored asset, or their post (https)', 'url', true],
          ['sourceUrl', 'Where it came from (https or mailto)', 'text', true],
          ['rightsHolder', 'Who holds the rights', 'text', true],
          ['attributionText', 'The credit it needs', 'text', true],
          ['eventSlug', 'The night it belongs to (its address)', 'text', false],
          ['evidenceFile', 'Where the evidence is kept', 'text', false],
          ['expiresAt', 'Expires on (optional)', 'date', false],
          ['restrictions', 'Restrictions (optional)', 'text', false],
          ['originalFile', 'The original file as they sent it (its name or where it is kept)', 'text', false],
          ['receivedOn', 'The day they sent it', 'date', false],
          ['permittedUses', 'What they allowed it to be used for, in plain words', 'text', false],
          ['focalX', 'Where the subject is across, 0 to 100 (optional)', 'number', false],
          ['focalY', 'Where the subject is down, 0 to 100 (optional)', 'number', false],
          ['leadRank', 'Which leads for its night, 1 first (optional)', 'number', false],
        ] as const).map(([name, label, type, required]) => (
          <label key={name} className="text-sm text-[var(--admin-soft)]">
            {label}
            <input name={name} type={type} required={required} className={`mt-1 ${FIELD}`} />
          </label>
        ))}
        <label className="text-sm text-[var(--admin-soft)] md:col-span-2">
          The permission or licence, in its own words (needed unless it is a native share)
          <textarea name="permissionEvidence" rows={3} className={`mt-1 ${FIELD}`} />
        </label>
        <label className="text-sm text-[var(--admin-soft)]">
          Where it may be used
          <select name="scope" defaultValue="social" className={`mt-1 ${FIELD}`}>
            <option value="social">Social posts</option>
            <option value="site">The site only</option>
            <option value="both">Both</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-[var(--admin-soft)]">
          <input name="archival" type="checkbox" value="yes" /> An earlier edition&apos;s image (labelled archival)
        </label>
        <div className="md:col-span-2">
          <PendingButton press="add-asset" pending="Adding" className={BUTTON}>
            Keep as pending
          </PendingButton>
        </div>
      </form>
      {assets.length === 0 ? (
        <p className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-6 text-sm text-[var(--admin-soft)]">No images recorded yet, so every night is told in original EventLinqs design.</p>
      ) : (
        <ul className="space-y-3">
          {assets.map((a) => (
            <li key={a.id} data-asset={a.id} data-status={a.approvalStatus} className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4 text-sm text-[var(--admin-ink)]">
              <p className="text-[var(--admin-ink)]">
                {a.eventTitle ?? 'Any night'} · {ASSET_STATE_NAME[a.assetState] ?? a.assetState} · {a.assetType} · {a.rightsHolder} ·{' '}
                <span className="uppercase tracking-[0.12em] text-[var(--admin-soft)]">{a.approvalStatus}</span>
              </p>
              <p className="mt-1">
                Credit: {a.attributionText}. Scope: {a.scope}
                {a.archival ? ', archival' : ''}
                {a.expiresAt ? `, until ${formatPlatformDateTime(a.expiresAt)}` : ''}
                {a.restrictions ? `. Restrictions: ${a.restrictions}` : ''}.
              </p>
              {a.permissionEvidence ? <p className="mt-1 text-[var(--admin-soft)]">&ldquo;{a.permissionEvidence}&rdquo;</p> : null}
              <p className="mt-1 text-[var(--admin-soft)]">
                {a.originalFile ? `Original: ${a.originalFile}. ` : ''}
                {a.receivedOn ? `Received ${a.receivedOn}. ` : ''}
                {a.permittedUses ? `Allowed: ${a.permittedUses} ` : ''}
                {a.size ? `${a.size.width} by ${a.size.height} pixels.` : ''}
              </p>
              {a.withdrawalStatus !== 'current' ? (
                <p className="mt-1 text-[var(--admin-ink)]" data-withdrawn={a.withdrawalStatus}>
                  {a.withdrawalStatus === 'withdrawn' ? 'Withdrawn' : 'Replaced'}: {a.withdrawalReason}. Used for nothing.
                </p>
              ) : (
                <form action={withdrawAssetAction} className="mt-3 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="asset" value={a.id} />
                  <label className="text-xs text-[var(--admin-soft)]">
                    Why it is withdrawn
                    <input name="reason" required minLength={3} className={`mt-1 ${FIELD}`} />
                  </label>
                  <label className="text-xs text-[var(--admin-soft)]">
                    Replaced by (optional)
                    <select name="replacement" defaultValue="" className={`mt-1 ${FIELD}`}>
                      <option value="">Not replaced</option>
                      {assets
                        .filter((o) => o.id !== a.id && o.eventId === a.eventId && o.withdrawalStatus === 'current')
                        .map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.attributionText}, {o.assetUrl.split('/').pop()}
                          </option>
                        ))}
                    </select>
                  </label>
                  <PendingButton press="asset-withdraw" pending="Withdrawing" className={QUIET}>
                    Withdraw
                  </PendingButton>
                </form>
              )}
              {a.approvalStatus === 'pending' ? (
                <div className="mt-3 flex gap-2">
                  {(['approved', 'refused'] as const).map((d) => (
                    <form key={d} action={decideAssetAction}>
                      <input type="hidden" name="asset" value={a.id} />
                      <input type="hidden" name="decision" value={d} />
                      <PendingButton press={`asset-${d}`} pending={d === 'approved' ? 'Approving' : 'Refusing'} className={d === 'approved' ? BUTTON : QUIET}>
                        {d === 'approved' ? 'Approve' : 'Refuse'}
                      </PendingButton>
                    </form>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/*
 * Every image a public night shows, with its rights (Lawal's master mandate of 29 October 2026, section 5). The
 * database derives the rows; this says what needs the founder: an image whose rights are not on record, or a library
 * photograph standing on a night it is not of.
 */
const RIGHTS_WORDS = { platform_library: 'Library photograph, not of this night', unrecorded: 'Rights not on record' } as const

/**
 * WHERE THE WEEK POSTS (the PM's 20:50 of 17 November 2026, item 3): the Facebook Page and the Instagram account the
 * publisher would post to, read from Blotato with this deployment's own key at each visit, before Approve week.
 */
function TargetsSection({ targets }: { targets: BlotatoTargets }) {
  return (
    <section data-section="posts-to" className="mb-8 rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-6">
      <h2 className="font-display text-lg font-semibold text-[var(--admin-ink)]">Where the week posts</h2>
      {targets.state === 'no-key' ? (
        <p data-state="no-key" className="mt-2 text-sm text-[var(--admin-soft)]">
          This deployment holds no Blotato key, so nothing can post. A key stored in Vercel takes effect with the next deploy.
        </p>
      ) : targets.state === 'failed' ? (
        <p data-state="failed" className="mt-2 text-sm text-[var(--admin-soft)]">
          Blotato could not be read just now: {targets.words}
        </p>
      ) : (
        <>
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
            <dt className="text-[var(--admin-soft)]">Facebook Page</dt>
            <dd data-posts-to="facebook" className="font-semibold text-[var(--admin-ink)]">
              {targets.postsTo.facebook ?? 'None the publisher would use'}
            </dd>
            <dt className="text-[var(--admin-soft)]">Instagram</dt>
            <dd data-posts-to="instagram" className="font-semibold text-[var(--admin-ink)]">
              {targets.postsTo.instagram ?? 'None connected'}
            </dd>
          </dl>
          {targets.refusal === null ? null : (
            <p data-state="refusal" className="mt-3 text-sm text-[var(--admin-ink)]">
              {targets.refusal}
            </p>
          )}
          <details className="mt-4 text-xs text-[var(--admin-soft)]">
            <summary className="cursor-pointer">
              What Blotato holds: {targets.accounts.length} account{targets.accounts.length === 1 ? '' : 's'}
              {targets.facebookPages === null ? '' : `, ${targets.facebookPages.length} Facebook Page${targets.facebookPages.length === 1 ? '' : 's'}`}
            </summary>
            <ul className="mt-2 space-y-1">
              {[...targets.accounts, ...(targets.facebookPages ?? [])].map((t, i) => (
                <li key={`${i}|${t.platform}|${t.id}`} data-blotato={t.platform}>
                  {t.platform}: {t.fields || t.label}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  )
}

function ImageRightsSection({ report }: { report: ImageRightsReport }) {
  return (
    <section data-section="image-rights" className="mb-8 rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-6">
      <h2 className="font-display text-lg font-semibold text-[var(--admin-ink)]">Images on public nights</h2>
      <p data-image-rights-line className="mt-2 text-sm text-[var(--admin-ink)]">
        {imageRightsLine(report.counts)}
      </p>
      {report.exceptionsTotal === 0 ? null : (
        <>
          <p className="mt-4 text-sm text-[var(--admin-soft)]">
            {report.exceptions.length < report.exceptionsTotal
              ? `The first ${report.exceptions.length} of ${report.exceptionsTotal}, soonest night first.`
              : `All ${report.exceptionsTotal}, soonest night first.`}{' '}
            Each one is replaced by its typographic cover, or kept once its owner&apos;s permission is recorded in the media register above.
          </p>
          <ul className="mt-3 space-y-2 text-sm">
            {report.exceptions.map((e, i) => (
              <li key={`${i}|${e.slug}|${e.role}`} data-image-exception={e.state} className="text-[var(--admin-ink)]">
                <a href={`/events/${e.slug}`} className="font-semibold text-[var(--admin-ink)] underline-offset-2 hover:underline">
                  {e.title}
                </a>{' '}
                <span className="text-[var(--admin-soft)]">
                  ({e.role}): {RIGHTS_WORDS[e.state as keyof typeof RIGHTS_WORDS] ?? e.state}. {e.provenance}.
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

export default async function AdminSocialPage({ searchParams }: { searchParams: Promise<{ said?: string; tone?: string; at?: string }> }) {
  const session = await requireAdminSession()
  if (!can(session, 'admin.network.manage')) redirect('/admin')
  await recordAuditEvent({ action: 'admin.social.view', session })
  const { said, tone: toneParam, at } = await searchParams
  // The press's tone (actions.ts pressAddress): a refusal is said as one; an address without a tone is the older form.
  const tone: 'ok' | 'refused' = toneParam === 'refused' ? 'refused' : 'ok'
  const pressed = said !== undefined && typeof at === 'string' && /^[0-9a-f-]{36}$/i.test(at) ? { piece: at, words: said, tone } : null

  const db = createAdminClient()
  const now = new Date()
  // EVERY READ AT ONCE (law 41, the speed train of 20 November 2026): the posts, the five reads and the two cadence
  // rules were awaited in turn, and each rule's two reads one after the other; none depends on another.
  const [posts, [campaign, requests, assets, imageRights, targets, studio, reliability], rules] = await Promise.all([
    readPosts(db, now),
    Promise.all([
      readCampaign(db, now),
      readImageRequests(db, now),
      readAssets(db),
      readImageRights(db),
      readBlotatoTargets(process.env),
      // The studio's phone checks (car Q): contained, so a failed read is said on the page and never breaks it.
      readStudioProofs(db, now).catch((e: unknown): StudioProofs & { readonly unread: string } => ({ byPiece: new Map(), held: [], unread: e instanceof Error ? e.message : String(e) })),
      // The publishing reliability count (car U, U4): contained, a failed read said on the page.
      readReliability(db, now).catch((e: unknown): Reliability | string => (e instanceof Error ? e.message : String(e))),
    ]),
    Promise.all(
      (['feed', 'story'] as const).map(async (format) => {
        const [rule, last] = await Promise.all([cadenceFor(db, 'instagram', format, now), lastPosted(db, 'instagram', format)])
        return { format, rule, next: nextAllowed(rule, last, now) }
      }),
    ),
  ])
  const gone = posts.filter((p) => p.postedAt !== null).sort((a, b) => (b.postedAt ?? '').localeCompare(a.postedAt ?? ''))
  const waiting = posts.filter((p) => p.postedAt === null).sort((a, b) => a.eventStart.localeCompare(b.eventStart) || a.format.localeCompare(b.format))
  const total = gone.reduce(
    (t, p) => ({ tickets: t.tickets + p.result.tickets, cents: t.cents + p.result.cents, arrived: t.arrived + p.result.arrived, pressedOut: t.pressedOut + p.result.pressedOut }),
    { tickets: 0, cents: 0, arrived: 0, pressedOut: 0 },
  )
  const cities = [...new Set(waiting.map((p) => p.city ?? 'Elsewhere'))]

  return (
    <div>
      <header className="mb-8">
        <p className="font-display text-[11px] uppercase tracking-[0.2em] text-[var(--admin-muted)]">Growth</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">Social posts</h1>
        <p className="mt-2 max-w-2xl text-sm text-[var(--admin-soft)]">
          Our own Instagram posts: this week&apos;s campaign, and one feed card and one story for each night, made from the night&apos;s own details,
          with a photo only where its rights are approved. Each carries its own link, so the tickets it sells and the people it sends are counted as
          its own.
        </p>
      </header>

      <AdminToast said={toneParam ? (said ?? null) : null} tone={tone} />
      {said === undefined ? null : (
        <p role={tone === 'ok' ? 'status' : 'alert'} data-said={tone} className={tone === 'ok' ? 'mb-6 max-w-2xl rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-800' : 'mb-6 max-w-2xl rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-800'}>
          {said}
        </p>
      )}

      <p data-reliability className="mb-6 max-w-2xl text-sm text-[var(--admin-ink)]">
        {typeof reliability === 'string' ? `The publishing reliability count could not be read: ${reliability}` : reliabilityLine(reliability)}
      </p>

      <TargetsSection targets={targets} />

      <CampaignSection campaign={campaign} requests={requests} studio={studio} pressed={pressed} />

      <ImageRightsSection report={imageRights} />

      <section data-section="brought" className="mb-8 rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-6">
        <h2 className="font-display text-lg font-semibold text-[var(--admin-ink)]">What our posts brought</h2>
        {gone.length === 0 ? (
          <p data-state="none-gone" className="mt-2 text-sm text-[var(--admin-soft)]">
            No post has gone yet, so nothing is counted. The first one you record starts the count.
          </p>
        ) : (
          <p data-total className="mt-2 text-sm text-[var(--admin-ink)]">
            {total.tickets} ticket{total.tickets === 1 ? '' : 's'} sold, {money(total.cents)}, from {gone.length} post{gone.length === 1 ? '' : 's'}.{' '}
            <span className="text-[var(--admin-soft)]">
              {total.arrived} arrivals through them and {total.pressedOut} presses on to book with the organiser.
            </span>
          </p>
        )}
        <ul className="mt-4 space-y-1 text-sm text-[var(--admin-soft)]">
          {rules.map((r) => (
            <li key={r.format} data-rule={r.format} data-basis={r.rule.basis}>
              {ruleLine(r.format, r.rule, r.next, now)}
            </li>
          ))}
        </ul>
      </section>

      <section data-section="to-post" className="mb-8">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-[var(--admin-ink)]">To post this week</h2>
          <form action={planWeekAction}>
            <PendingButton press="plan" pending="Planning" className={QUIET}>
              Plan this week&apos;s posts
            </PendingButton>
          </form>
        </div>
        {waiting.length === 0 ? (
          <p data-state="none-waiting" className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-6 text-sm text-[var(--admin-soft)]">
            Nothing is waiting. Plan this week&apos;s posts to make one for every published night in the next seven days.
          </p>
        ) : (
          cities.map((city) => (
            <div key={city} data-city={city} className="mb-6">
              <h3 className="mb-3 text-[11px] uppercase tracking-[0.18em] text-[var(--admin-muted)]">{city}</h3>
              <ul className="space-y-4">
                {waiting
                  .filter((p) => (p.city ?? 'Elsewhere') === city)
                  .map((p) => (
                    <Post key={p.id} p={p} />
                  ))}
              </ul>
            </div>
          ))
        )}
      </section>

      <section data-section="gone">
        <h2 className="mb-4 font-display text-lg font-semibold text-[var(--admin-ink)]">Gone, and what each brought</h2>
        {gone.length === 0 ? (
          <p className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-6 text-sm text-[var(--admin-soft)]">None yet.</p>
        ) : (
          <ul className="space-y-4">
            {gone.map((p) => (
              <Post key={p.id} p={p} />
            ))}
          </ul>
        )}
      </section>

      <RegisterSection assets={assets} />
    </div>
  )
}
