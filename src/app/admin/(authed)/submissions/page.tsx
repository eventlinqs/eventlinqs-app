import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { waitingSubmissions, type Submission } from '@/lib/listings/submission-store'
import { SUBMISSION_CITY_WORDS, SUBMISSION_ENTRY_WORDS, SUBMISSION_ROLE_WORDS } from '@/lib/listings/submission'
import { formatMoneyDisplay } from '@/lib/money/format'
import { acceptSubmissionAction, refuseSubmissionAction } from './actions'
import { AdminToast } from '@/components/admin/ui/admin-toast'
import { PageHeader, SECONDARY } from '@/components/admin/ui/admin-kit'
import { SUBMISSION_REFUSALS } from './reasons'
import { dayTime } from '@/lib/dates/admin-dates'
import { PendingButton } from '@/components/admin/ui/pending-button'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Submitted events | EventLinqs Admin',
  robots: { index: false, follow: false },
}

// Every admin date reads as the list and the event page read it, 'Wed 9 Dec, 7:30 pm' (src/lib/dates/admin-dates.ts; the PM's
// 02:45 fix 4, its class: this page wrote 'Sat, 28 Nov, 2:48 am' with its own formatter until ADMIN 2).
const WHEN = { format: (d: Date) => dayTime(d.toISOString()) }

const NOTICES: Record<string, { tone: 'ok' | 'warn'; text: string }> = {
  accepted: { tone: 'ok', text: 'Accepted. Add it to the next checked listings file; the import publishes it.' },
  refused: { tone: 'ok', text: 'Refused, with its reason kept.' },
  gone: { tone: 'warn', text: 'That one was already reviewed. The list below is current.' },
  invalid: { tone: 'warn', text: 'That review was not valid. Refresh and try again.' },
  error: { tone: 'warn', text: 'The review could not be written. Nothing changed; try again.' },
}

const CONTROL = 'inline-flex min-h-[44px] items-center'

/**
 * WHAT ORGANISERS SENT FROM /submit-event, FOR A PERSON TO REVIEW (release checklist H1). Each with its photo, its
 * booking page and the permission line in the words they agreed to. Nothing here is live until it is accepted and
 * goes out with the import.
 */
export default async function AdminSubmissionsPage({ searchParams }: { searchParams: Promise<{ status?: string; said?: string; tone?: string }> }) {
  const session = await requireAdminSession()
  if (!can(session, 'admin.events.manage')) redirect('/admin')
  await recordAuditEvent({ action: 'admin.submissions.view', session })

  const { status, said, tone } = await searchParams
  let waiting: Submission[] = []
  let unreadable = false
  try {
    waiting = await waitingSubmissions(createAdminClient())
  } catch {
    unreadable = true
  }
  const notice = status ? NOTICES[status] : undefined

  return (
    <div>
      <AdminToast said={tone ? (said ?? null) : null} tone={tone === 'ok' ? 'ok' : 'refused'} />
      <PageHeader
        eyebrow="Events"
        title="Submitted events"
        description="Events organisers sent from List your event, each with their permission and any photo they say they own. Most go live by themselves; these wait for you. Publish now puts one live at once with its photo, and its organiser is told."
        action={<Link prefetch={false} href="/submit-event" className={SECONDARY}>Open the form organisers use</Link>}
      />

      {notice && (
        <div
          role={notice.tone === 'ok' ? 'status' : 'alert'}
          className={
            notice.tone === 'ok'
              ? 'mb-6 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800'
              : 'mb-6 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800'
          }
        >
          {notice.text}
        </div>
      )}

      {/* A count only when the list was read (the PM's 02:45 fix 5: '(0)' beside 'could not be read' contradicted itself). */}
      <h2 className="mb-3 font-display text-lg font-semibold">{unreadable ? 'Waiting for review' : `Waiting for review (${waiting.length})`}</h2>
      {unreadable ? (
        <p role="alert" className="rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-6 text-sm text-amber-800">
          The submissions could not be read just now. Refresh in a minute.
        </p>
      ) : waiting.length === 0 ? (
        <p className="rounded-md border border-[var(--admin-line)] bg-[var(--admin-tint)] px-4 py-6 text-sm text-[var(--admin-soft)]">Nothing is waiting.</p>
      ) : (
        <ul className="space-y-4">
          {waiting.map((s) => (
            <li key={s.id} data-submission={s.id} className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-tint)] p-4 sm:p-5">
              <div className="flex flex-col gap-4 md:flex-row">
                {s.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a staff preview through a ten minute signed address to a private bucket, never a public image
                  <img src={s.photoUrl} alt={`The photo sent with ${s.title}`} className="h-40 w-full rounded-lg bg-black/30 object-contain md:w-56" />
                ) : (
                  <p data-no-photo className="flex h-40 w-full items-center justify-center rounded-lg border border-[var(--admin-line)] px-3 text-center text-xs text-[var(--admin-muted)] md:w-56">
                    {s.photoSent ? 'The photo could not be shown' : 'No photo sent. Design it from the details.'}
                  </p>
                )}
                <div className="min-w-0 flex-1 text-sm text-[var(--admin-soft)]">
                  <h3 className="font-display text-lg font-semibold text-[var(--admin-ink)]">{s.title}</h3>
                  {s.heldBecause ? (
                    <p data-held className="mt-1 font-medium text-amber-800">
                      Held by the self-listing checks: {s.heldBecause}
                    </p>
                  ) : null}
                  <p className="mt-1">
                    {WHEN.format(new Date(s.startsAt))}
                    {s.endsAt ? ` to ${WHEN.format(new Date(s.endsAt))}` : ''}
                  </p>
                  <p className="mt-1">
                    {s.venueName}, {s.venueAddress} ({SUBMISSION_CITY_WORDS[s.city] ?? s.city})
                  </p>
                  <p className="mt-1">
                    {SUBMISSION_ENTRY_WORDS[s.entry]}
                    {s.priceFromCents !== null ? `, from ${formatMoneyDisplay(s.priceFromCents, 'AUD')}` : ''}
                  </p>
                  <p className="mt-1 break-all">
                    <a href={s.bookingUrl} target="_blank" rel="noopener noreferrer" className={`${CONTROL} underline underline-offset-2 hover:text-[var(--admin-ink)]`}>
                      {s.bookingUrl}
                    </a>
                  </p>
                  {s.description && <p className="mt-2 whitespace-pre-line text-[var(--admin-soft)]">{s.description}</p>}
                  <p className="mt-3 text-xs text-[var(--admin-muted)]">
                    From {s.name} ({SUBMISSION_ROLE_WORDS[s.role]}),{' '}
                    <a href={`mailto:${s.email}`} className="underline underline-offset-2">
                      {s.email}
                    </a>
                    , {WHEN.format(new Date(s.createdAt))}. They confirmed they can give permission, and agreed at {WHEN.format(new Date(s.permissionGivenAt))}: &ldquo;{s.permissionWords}&rdquo;
                  </p>
                </div>
                <div className="flex flex-col gap-2 md:w-48">
                  <form action={acceptSubmissionAction}>
                    <input type="hidden" name="id" value={s.id} />
                    <PendingButton pending="Publishing"
                      className={`${CONTROL} w-full justify-center rounded-md border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-800 transition hover:border-emerald-300/60`}
                    >
                      Publish now
                    </PendingButton>
                  </form>
                  <form action={refuseSubmissionAction} className="flex flex-col gap-2">
                    <input type="hidden" name="id" value={s.id} />
                    <label className="sr-only" htmlFor={`reason-${s.id}`}>
                      Why it is refused
                    </label>
                    <select
                      id={`reason-${s.id}`}
                      name="reason"
                      className="min-h-[44px] rounded-md border border-[var(--admin-line)] bg-[var(--admin-paper)] px-2 text-xs text-[var(--admin-ink)]"
                      defaultValue={SUBMISSION_REFUSALS[0]}
                    >
                      {SUBMISSION_REFUSALS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <PendingButton pending="Refusing"
                      className={`${CONTROL} w-full justify-center rounded-md border border-[var(--admin-line)] bg-[var(--admin-tint-strong)] px-3 py-2 text-xs font-medium text-[var(--admin-ink)] transition hover:border-amber-300/40 hover:text-amber-800`}
                    >
                      Refuse
                    </PendingButton>
                  </form>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
