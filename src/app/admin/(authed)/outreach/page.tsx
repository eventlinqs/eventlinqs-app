import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { readSentRecently, readTwentyView } from '@/lib/outreach/twenty-view'
import { PageHeader } from '@/components/admin/ui/admin-kit'
import { AdminToast } from '@/components/admin/ui/admin-toast'
import { SentRecentlySection, TwentySection } from './twenty-section'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: 'Outreach letters | EventLinqs Admin',
  robots: { index: false, follow: false },
}

/**
 * /admin/outreach: THE DAY'S LETTERS AND WHAT CAME BACK, MOVED WHOLE FROM TODAY (Lawal, 5 December 2026, 20:53,
 * section 3: organiser correspondence records belong on their own page, not the daily overview). Tomorrow's twenty with
 * their basis and draft, and the replies to each message sent, exactly as Today showed them (Lawal's 11:11 of
 * 13 November 2026); Today keeps one line that links here. Each read that can fail says so in its own section.
 */
export default async function AdminOutreachPage({ searchParams }: { searchParams: Promise<{ said?: string; tone?: string }> }) {
  const { said, tone } = await searchParams
  const session = await requireAdminSession()
  if (!can(session, 'admin.network.manage')) redirect('/admin')
  await recordAuditEvent({ action: 'admin.outreach.view', session })

  const now = new Date()
  const failed = (err: unknown) => ({ ok: false as const, why: err instanceof Error ? err.message : String(err) })
  const twentyP = readTwentyView(createAdminClient(), now).then((v) => ({ ok: true as const, v }), failed)
  const sentRecentlyP = readSentRecently(createAdminClient(), now).then((v) => ({ ok: true as const, v }), failed)

  return (
    <div>
      <AdminToast said={tone ? (said ?? null) : null} tone={tone === 'refused' ? 'refused' : 'ok'} />
      <PageHeader
        eyebrow="Communications"
        title="Outreach letters"
        description="The engine's letters for the next send window, each with its lawful basis and draft, and what came back on every message sent."
      />
      {said !== undefined && !tone ? (
        <p role="status" data-said className="mb-4 max-w-2xl rounded-lg border border-[var(--admin-line)] bg-[var(--admin-paper)] p-4 text-sm text-[var(--admin-ink)]">
          {said}
        </p>
      ) : null}
      <Suspense fallback={<div aria-busy="true" className="mb-8 h-48 animate-pulse rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)]" />}>
        <Twenty twentyP={twentyP} />
      </Suspense>
      <Suspense fallback={<div aria-busy="true" className="mb-8 h-32 animate-pulse rounded-xl border border-[var(--admin-line)] bg-[var(--admin-paper)]" />}>
        <Sent sentRecentlyP={sentRecentlyP} />
      </Suspense>
    </div>
  )
}

async function Twenty({ twentyP }: { twentyP: Promise<Parameters<typeof TwentySection>[0]['view']> }) {
  return <TwentySection view={await twentyP} />
}

async function Sent({ sentRecentlyP }: { sentRecentlyP: Promise<Parameters<typeof SentRecentlySection>[0]['view']> }) {
  return <SentRecentlySection view={await sentRecentlyP} />
}
