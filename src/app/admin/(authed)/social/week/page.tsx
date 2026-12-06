import { redirect } from 'next/navigation'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { readThreePosts } from '@/lib/social/three-posts'
import { PageHeader } from '@/components/admin/ui/admin-kit'
import { AdminToast } from '@/components/admin/ui/admin-toast'
import { PostsSection } from './posts-section'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata = {
  title: "This week's posts | EventLinqs Admin",
  robots: { index: false, follow: false },
}

/**
 * /admin/social/week: THIS WEEK'S THREE POSTS, MOVED WHOLE FROM TODAY (Lawal, 5 December 2026, 20:53, section 3; his
 * 11:11 of 13 November 2026, items 3 and 4): each post with its state, and the spotlight plan press, exactly as Today
 * showed them. Today keeps a count that links here. A read that fails says so.
 */
export default async function AdminSocialWeekPage({ searchParams }: { searchParams: Promise<{ said?: string; tone?: string }> }) {
  const { said, tone } = await searchParams
  const session = await requireAdminSession()
  if (!can(session, 'admin.network.manage')) redirect('/admin')
  await recordAuditEvent({ action: 'admin.social.week.view', session })

  const now = new Date()
  const view = await readThreePosts(createAdminClient(), now).then(
    (v) => ({ ok: true as const, v }),
    (err: unknown) => ({ ok: false as const, why: err instanceof Error ? err.message : String(err) }),
  )
  return (
    <div>
      <AdminToast said={said ?? null} tone={tone === 'refused' ? 'refused' : 'ok'} />
      <PageHeader eyebrow="Marketing" title="This week's posts" description="The week's three posts, each with its state, as the engine plans and publishes them." />
      <PostsSection view={view} />
    </div>
  )
}
