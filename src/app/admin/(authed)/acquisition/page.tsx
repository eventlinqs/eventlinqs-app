import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { readOrganiserScores } from '@/lib/outreach/organiser-score-read'
import { readPlatformOrganiserIds, withoutPlatformOrganisers } from '@/lib/growth/platform-organiser'
import { PARTS, WEIGHTS, type Part } from '@/lib/outreach/organiser-score'
import { COHORT_SIZE, pickCohort } from '@/lib/outreach/cohort-pick'
import { ACQUISITION_STATES, STATE_WORDS, isAcquisitionState, type AcquisitionState } from '@/lib/outreach/acquisition-states'
import { readDailyQueue } from '@/lib/outreach/daily-queue'
import { CHANNEL_WORDS, nextStepWords, notReady, openInApp, stepWords, type QueueChannel } from '@/lib/outreach/daily-queue-math'
import { markSentAction, sendAllClearedAction, sendHeldAction } from './actions'
import { FIRST_LETTER_MANUAL_ON } from '@/lib/outreach/first-letter-flags'
import { DailyQueueItem } from './daily-queue-item'
import { PipelineBoardView } from './pipeline-board-view'
import { PilotSection } from './pilot-section'
import { readVoicePolicy } from '@/lib/outreach/voice-gate'
import { ADMIN_CELL, ADMIN_CELL_LABEL, ADMIN_CELL_NAME, ADMIN_ROW, ADMIN_ROW_CONTROL, ADMIN_TABLE, ADMIN_TABLE_WRAP, ADMIN_TBODY, ADMIN_THEAD } from '@/components/admin/table-card'
import { PendingButton } from '@/components/admin/ui/pending-button'

/**
 * THE ORGANISER PIPELINE, IN ADMIN (window 6, 30 October 2026; the growth blueprint's rulings 3, 4 and 5). Every
 * organiser in the CRM with its acquisition state (decided by the database from its proof, migration 20261030034001),
 * its score out of 100 with each part and the reason for it (src/lib/outreach/organiser-score.ts), and whether the first
 * cohort picks it, by email or another route (src/lib/outreach/cohort-pick.ts). Figures only: what waits for Lawal is
 * on /admin/today. Staff only, never indexed. Above them, Lawal's daily outreach queue (the PROJECT MANAGER's 05:00 of
 * 31 October 2026, src/lib/outreach/daily-queue-math.ts): the one write here is his press of Sent, which records a
 * message he sent by hand (./actions.ts). Nothing here sends.
 */

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Organiser pipeline | EventLinqs Admin',
  robots: { index: false, follow: false },
}

const PART_LABEL: Record<Part, string> = {
  frequency: 'Frequency',
  fit: 'Fit',
  value: 'Value',
  readiness: 'Readiness',
  completeness: 'Detail',
  partnership: 'Partnership',
}

const OPEN_LABEL = { instagram: 'Open in Instagram', facebook: 'Open their Page', website_form: 'Open the form', email: 'Open in mail' } as const

export default async function AdminAcquisitionPage({ searchParams }: { searchParams: Promise<{ said?: string; view?: string }> }) {
  const { said, view } = await searchParams
  const session = await requireAdminSession()
  if (!can(session, 'admin.network.manage')) redirect('/admin')
  // THE BOARD VIEW (the CRM standard of 19 November 2026, section 2 item 3): the same pipeline by Lawal's stages.
  if (view === 'board') {
    await recordAuditEvent({ action: 'admin.acquisition.board.view', session })
    return <PipelineBoardView />
  }
  await recordAuditEvent({ action: 'admin.acquisition.view', session })

  const db = createAdminClient()
  const now = new Date()
  // EVERY READ AT ONCE (law 41, the speed train of 20 November 2026): these four were awaited one after another.
  // A queue that could not be read is said so, never shown as an empty day.
  const queueRead = (async (): Promise<{ queue: QueueChannel[] | null; policyVersion: string }> => {
    let version = ''
    try {
      version = readVoicePolicy().version
      return { queue: await readDailyQueue(db, now), policyVersion: version }
    } catch (err) {
      console.warn('[admin/acquisition] the daily queue could not be read', err instanceof Error ? err.message : String(err))
      return { queue: null, policyVersion: version }
    }
  })()
  const [rows, states, platformIds, { queue, policyVersion }] = await Promise.all([
    readOrganiserScores(db, now),
    db.from('organisers').select('id, acquisition_state'),
    readPlatformOrganiserIds(db),
    queueRead,
  ])
  if (states.error) throw new Error(`organisers: ${states.error.message}`)
  const stateOf = new Map<string, AcquisitionState>()
  // The platform's own listings organisation is not an organiser in the state counts (src/lib/growth/platform-organiser.ts).
  for (const s of withoutPlatformOrganisers(states.data ?? [], platformIds)) if (isAcquisitionState(s.acquisition_state)) stateOf.set(s.id, s.acquisition_state)

  const scored = rows.flatMap((r) => (r.state === 'scored' ? [r] : []))
  const cohort = pickCohort(scored.map((r) => ({ id: r.id, city: r.city, score: r.score, writableEmail: r.writableEmail })))
  const byEmail = new Set(cohort.email.map((c) => c.id))
  const byOther = new Set(cohort.otherRoutes.map((c) => c.id))
  const counts = ACQUISITION_STATES.map((s) => ({ state: s, n: [...stateOf.values()].filter((v) => v === s).length })).filter((c) => c.n > 0)

  return (
    <div>
      <header className="mb-8">
        <p className="font-display text-[11px] uppercase tracking-[0.2em] text-[var(--admin-muted)]">Growth</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">Organiser pipeline</h1>
        <p className="mt-2 max-w-2xl text-sm text-[var(--admin-soft)]">
          Each organiser&apos;s acquisition state, as its own records prove it, and its score out of 100: frequency {WEIGHTS.frequency}, fit {WEIGHTS.fit}, value{' '}
          {WEIGHTS.value}, readiness {WEIGHTS.readiness}, detail {WEIGHTS.completeness}, partnership {WEIGHTS.partnership}. The score sets who is asked first;
          it predicts nothing.
        </p>
        <p className="mt-2 text-sm">
          <Link prefetch={false} href="/admin/acquisition?view=board" className="underline underline-offset-2">
            The pipeline as a board, by Lawal&apos;s stages
          </Link>
        </p>
      </header>

      {said === undefined ? null : (
        <p role="status" data-said className="mb-6 max-w-2xl rounded-lg border border-[var(--admin-line)] bg-[var(--admin-tint)] p-4 text-sm text-[var(--admin-ink)]">
          {said}
        </p>
      )}

      <section id="queue" data-daily-queue aria-label="Today's queue" className="mb-8">
        <h2 className="font-display text-[11px] uppercase tracking-[0.18em] text-[var(--admin-muted)]">Today&apos;s queue</h2>
        <p className="mt-2 max-w-2xl text-sm text-[var(--admin-soft)]">
          {FIRST_LETTER_MANUAL_ON
            ? 'Each message you send by hand, channel by channel, never more in a day than the channel allows. Copy it, open where it goes, send it there, then press Sent. Nothing here sends anything.'
            : 'Read each first letter, tick that their page says nothing against messages, then press Send, or Send all cleared for the day. Each goes from lawal@ through every check again at the press, never more in a day than the channel allows.'}
        </p>
        {queue === null ? (
          <p className="mt-4 text-sm text-[var(--admin-ink)]">The queue could not be read just now. Reload in a minute; nothing has been lost.</p>
        ) : (
          <div className="mt-4 space-y-4">
            {queue.map((c) => (
              <div key={c.channel} data-channel={c.channel} className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4">
                <h3 className="text-sm font-semibold text-[var(--admin-ink)]">{CHANNEL_WORDS[c.channel]}</h3>
                <p className="mt-1 text-xs text-[var(--admin-soft)]">
                  {c.sentToday} of {c.cap} sent today, {c.left} left
                  {c.waiting > 0 ? `; ${c.waiting} more ${c.waiting === 1 ? 'waits' : 'wait'} for another day` : ''}
                </p>
                {/* SEND ALL CLEARED (train AK): every ready first letter on this channel, one at a time, each checked again. */}
                {!FIRST_LETTER_MANUAL_ON && c.channel === 'email' && c.today.some((t) => t.step === 1 && notReady(t).length === 0) ? (
                  <form action={sendAllClearedAction} data-send-all className="mt-3 flex w-full flex-wrap items-center gap-2">
                    {c.today
                      .filter((t) => t.step === 1 && notReady(t).length === 0)
                      .map((t) => (
                        <span key={t.touchId} hidden>
                          <input type="hidden" name="touch" value={t.touchId} />
                          <input type="hidden" name="contentHash" value={t.contentHash} />
                          <input type="hidden" name="policyVersion" value={policyVersion} />
                        </span>
                      ))}
                    <label className="flex min-h-[44px] w-full cursor-pointer items-center gap-3 text-sm text-[var(--admin-ink)]">
                      <input type="checkbox" name="checked" required className="h-5 w-5 shrink-0" />
                      I opened each of these pages and none says anything against messages.
                    </label>
                    <PendingButton pending="Sending" className="inline-flex min-h-[44px] items-center rounded-full bg-[var(--brand-accent)] px-5 text-sm font-semibold text-[var(--color-navy-950)]">
                      Send all cleared ({c.today.filter((t) => t.step === 1 && notReady(t).length === 0).length})
                    </PendingButton>
                    <p className="w-full text-xs text-[var(--admin-muted)]">One at a time, one every 20 seconds, each checked again at its own moment; every answer is shown here.</p>
                  </form>
                ) : null}
                {c.today.length === 0 ? (
                  <p className="mt-3 text-sm text-[var(--admin-soft)]">{c.left === 0 ? 'Done for today on this channel.' : 'Nothing is waiting on this channel.'}</p>
                ) : (
                  <ul className="mt-3 divide-y divide-[var(--admin-line)]">
                    {c.today.map((t) => {
                      const why = notReady(t)
                      const href = openInApp(t.channel, t.address, t.subject)
                      return (
                        <li key={t.touchId} data-touch={t.touchId} className="py-4">
                          <p className="text-sm font-semibold text-[var(--admin-ink)]">
                            {t.organiserName} <span className="font-normal text-[var(--admin-soft)]">| {stepWords(t)}</span>
                          </p>
                          {t.subject ? <p className="mt-1 text-xs text-[var(--admin-soft)]">Subject: {t.subject}</p> : null}
                          <p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-[var(--admin-ink)]">{t.body}</p>
                          {why.length > 0 || href === null ? (
                            <p className="mt-3 text-sm text-[var(--admin-ink)]">Not ready: {why.join('; ')}.</p>
                          ) : (
                            <>
                              <DailyQueueItem
                                touchId={t.touchId}
                                contentHash={t.contentHash}
                                policyVersion={policyVersion}
                                body={t.body}
                                openHref={href}
                                openLabel={OPEN_LABEL[t.channel]}
                                action={markSentAction}
                                firstLetter={t.channel === 'email' && t.step === 1}
                                sendAction={sendHeldAction}
                              />
                              <p className="mt-2 text-xs text-[var(--admin-muted)]">{nextStepWords(t.step)}</p>
                            </>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <PilotSection />

      <section className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4">
          <h2 className="font-display text-[11px] uppercase tracking-[0.18em] text-[var(--admin-muted)]">By state</h2>
          <ul className="mt-3 space-y-1 text-sm text-[var(--admin-soft)]">
            {counts.map((c) => (
              <li key={c.state}>
                <span className="font-semibold text-[var(--admin-ink)]">{c.n}</span> {STATE_WORDS[c.state]}
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4">
          <h2 className="font-display text-[11px] uppercase tracking-[0.18em] text-[var(--admin-muted)]">First cohort</h2>
          <p className="mt-3 text-sm text-[var(--admin-soft)]">
            <span className="font-semibold text-[var(--admin-ink)]">{cohort.total}</span> of {COHORT_SIZE} picked: {cohort.email.length} by email, {cohort.otherRoutes.length} by
            inbound, partnership or in person.
          </p>
          <ul className="mt-2 space-y-1 text-sm text-[var(--admin-soft)]">
            {Object.entries(cohort.quota).map(([city, quota]) => (
              <li key={city} className="capitalize">
                {city}: {cohort.byCity[city as keyof typeof cohort.byCity].length} of {quota}
                {cohort.short[city as keyof typeof cohort.short] > 0 ? `, ${cohort.short[city as keyof typeof cohort.short]} short` : ''}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-[var(--admin-muted)]">{cohort.outside} outside the four cities or with no city on record.</p>
        </div>
      </section>

      <div className={ADMIN_TABLE_WRAP}>
        <table className={`${ADMIN_TABLE} lg:min-w-[720px]`}>
          <thead className={ADMIN_THEAD}>
            <tr>
              <th className="px-4 py-3">Organiser</th>
              <th className="px-4 py-3">State</th>
              <th className="px-4 py-3">Score</th>
              {PARTS.map((p) => (
                <th key={p} className="px-4 py-3">
                  {PART_LABEL[p]}
                </th>
              ))}
              <th className="px-4 py-3">Cohort</th>
            </tr>
          </thead>
          <tbody className={ADMIN_TBODY}>
            {rows.map((r) => {
              const state = stateOf.get(r.id)
              return (
                <tr key={r.id} className={`${ADMIN_ROW} align-top`}>
                  <td className={`${ADMIN_CELL_NAME} text-[var(--admin-ink)]`}>
                    {/* The organiser's whole record: everything that happened, pending and next (Growth OS, Release 1). */}
                    <Link prefetch={false} href={`/admin/crm/organisers/${r.id}`} className={`${ADMIN_ROW_CONTROL} underline-offset-2 hover:underline`}>{r.name}</Link>
                    <span className="block text-xs text-[var(--admin-muted)]">
                      {r.city ? `${r.city.replace(/-/g, ' ')}${r.citySource === 'source_file' ? ' (from its source file)' : ''}` : 'No city on record'}
                    </span>
                  </td>
                  <td className={`${ADMIN_CELL} text-[var(--admin-soft)]`}>
                    <span className={ADMIN_CELL_LABEL}>State</span>
                    {state ? STATE_WORDS[state] : 'Not yet read'}
                  </td>
                  {r.state === 'scored' ? (
                    <>
                      <td className={`${ADMIN_CELL} font-semibold text-[var(--admin-ink)]`}>
                        <span className={ADMIN_CELL_LABEL}>Score</span>
                        {r.score}
                      </td>
                      {PARTS.map((p) => (
                        <td key={p} className={`${ADMIN_CELL} text-[var(--admin-soft)]`} title={r.why[p]}>
                          <span className={ADMIN_CELL_LABEL}>{PART_LABEL[p]}</span>
                          {r.parts[p]}
                          <span className="block text-xs text-[var(--admin-muted)]">{r.why[p]}</span>
                        </td>
                      ))}
                    </>
                  ) : (
                    <td className={`${ADMIN_CELL} text-[var(--admin-soft)]`} colSpan={PARTS.length + 1}>
                      Not scored: they said no or stop.
                    </td>
                  )}
                  <td className={`${ADMIN_CELL} text-[var(--admin-soft)]`}>
                    <span className={ADMIN_CELL_LABEL}>Cohort</span>
                    {byEmail.has(r.id) ? 'By email' : byOther.has(r.id) ? 'Another route' : 'Not picked'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
