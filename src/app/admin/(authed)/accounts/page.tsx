import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { formatPlatformDateTime } from '@/lib/dates/event-time'
import { readOpenBusinessMail, readPlatformAccounts } from '@/lib/comms/business-inbox'
import { markHandledAction } from './actions'
import { PendingButton } from '@/components/admin/ui/pending-button'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Business inbox and accounts | EventLinqs Admin',
  robots: { index: false, follow: false },
}

/**
 * THE BUSINESS INBOX AND THE PLATFORM ACCOUNTS (master order section 9, Lawal 12:26 of 5 December 2026). What waits for a
 * person in hello@ and lawal@, soonest deadline first, each with its step and a link to the message in Outlook on the web;
 * Mark handled stops every notice about it. Then the register of EventLinqs' platform accounts, built from the mail itself:
 * the mailbox each platform writes to, its newest message, and what is open with its soonest deadline.
 */
const BUTTON =
  'inline-flex min-h-[44px] items-center rounded-full border border-[var(--admin-line)] px-5 text-sm font-semibold text-[var(--admin-ink)] hover:border-[var(--admin-ink)]'
const CLASS_WORDS: Readonly<Record<string, string>> = {
  account_action: 'Account',
  legal: 'Legal',
  customer: 'Buyer',
  organiser_or_partner: 'Organiser or partner',
  enquiry: 'Enquiry',
  suspicious: 'Suspicious',
}

export default async function AdminAccountsPage({ searchParams }: { searchParams: Promise<{ said?: string }> }) {
  const session = await requireAdminSession()
  if (!can(session, 'admin.network.manage')) redirect('/admin')
  await recordAuditEvent({ action: 'admin.accounts.view', session })
  const { said } = await searchParams
  const db = createAdminClient()
  const now = new Date()
  const settle = <T,>(p: Promise<T>) => p.then((r) => ({ ok: true as const, r }), (e: unknown) => ({ ok: false as const, why: e instanceof Error ? e.message : String(e) }))
  const [open, accounts] = await Promise.all([settle(readOpenBusinessMail(db, now)), settle(readPlatformAccounts(db, now))])
  return (
    <div>
      <header className="mb-8">
        <p className="font-display text-[11px] uppercase tracking-[0.2em] text-[var(--admin-muted)]">Email and outreach</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">Business inbox and accounts</h1>
        <p className="mt-2 max-w-2xl text-sm text-[var(--admin-soft)]">
          Every message in hello@ and lawal@ that no contact of ours wrote is read and classed every fifteen minutes. What waits
          for a person is below, soonest deadline first; what only Lawal can do is also sent to him, and once more before its
          deadline. Mark it handled when it is done.
        </p>
      </header>
      {said === undefined ? null : (
        <p role="status" data-said className="mb-6 max-w-2xl rounded-lg border border-[var(--admin-line)] bg-[var(--admin-tint)] p-4 text-sm text-[var(--admin-ink)]">
          {said}
        </p>
      )}
      <section aria-labelledby="waiting" className="mb-12">
        <h2 id="waiting" className="mb-4 font-display text-xl font-semibold text-[var(--admin-ink)]">
          Waiting for a person
        </h2>
        {!open.ok ? (
          <p data-state="unread" className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-6 text-sm text-[var(--admin-soft)]">
            The business mail could not be read: {open.why}
          </p>
        ) : open.r.length === 0 ? (
          <p data-state="empty" className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-6 text-sm text-[var(--admin-soft)]">
            Nothing waits. Read {formatPlatformDateTime(now.toISOString())}.
          </p>
        ) : (
          <ul className="space-y-4">
            {open.r.map((m) => (
              <li key={m.id} data-mail className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h3 className="font-display text-lg font-semibold text-[var(--admin-ink)]">
                    {m.from ?? 'A person'}: {m.subject ?? '(no subject)'}
                  </h3>
                  <span className="text-sm text-[var(--admin-soft)]">{CLASS_WORDS[m.klass] ?? m.klass}</span>
                </div>
                <p className="mt-2 text-sm text-[var(--admin-ink)]">
                  {m.onlyLawal ? <strong>Only Lawal can do this. </strong> : null}
                  {m.step}
                </p>
                <p className="mt-1 text-sm text-[var(--admin-soft)]">
                  {m.deadlineAt ? (
                    <span data-state={m.missed ? 'missed' : 'due'}>
                      {m.missed ? 'Deadline passed ' : 'Due '}
                      {formatPlatformDateTime(m.deadlineAt)}
                      {m.deadlineStated ? ', as the message states' : ', our answer time'}
                    </span>
                  ) : (
                    'No deadline'
                  )}
                  {' · '}
                  {m.mailbox}
                  {m.receivedAt ? ` · received ${formatPlatformDateTime(m.receivedAt)}` : ''}
                  {m.toldAt ? ` · Lawal told ${formatPlatformDateTime(m.toldAt)}` : ''}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  {m.webLink ? (
                    <a href={m.webLink} rel="noopener noreferrer" target="_blank" className={BUTTON}>
                      Open the message
                    </a>
                  ) : null}
                  <form action={markHandledAction}>
                    <input type="hidden" name="id" value={m.id} />
                    <PendingButton pending="Marking" className={BUTTON}>
                      Mark handled
                    </PendingButton>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="accounts">
        <h2 id="accounts" className="mb-2 font-display text-xl font-semibold text-[var(--admin-ink)]">
          Platform accounts
        </h2>
        <p className="mb-4 max-w-2xl text-sm text-[var(--admin-soft)]">
          Built from the last ninety days of mail, never guessed: the mailbox each platform writes to, its newest message, and
          what is open. A renewal date shows only when a message states it, as an open deadline above.
        </p>
        {!accounts.ok ? (
          <p data-state="unread" className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-6 text-sm text-[var(--admin-soft)]">
            The platform accounts could not be read: {accounts.why}
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {accounts.r.map((a) => (
              <li key={a.name} data-account={a.name} className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="font-display text-base font-semibold text-[var(--admin-ink)]">{a.name}</h3>
                  <span data-state={a.status} className="text-sm text-[var(--admin-soft)]">
                    {a.status === 'action open' ? `${a.open} open` : a.status === 'clear' ? 'Clear' : 'No mail read yet'}
                  </span>
                </div>
                <p className="mt-1 text-sm text-[var(--admin-soft)]">
                  {a.ownerEmail ?? 'No mailbox seen'}
                  {a.lastMessageAt ? ` · newest ${formatPlatformDateTime(a.lastMessageAt)}` : ''}
                  {a.messages90d > 0 ? ` · ${a.messages90d} in ninety days` : ''}
                  {a.soonestDeadline ? ` · soonest deadline ${formatPlatformDateTime(a.soonestDeadline)}` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
