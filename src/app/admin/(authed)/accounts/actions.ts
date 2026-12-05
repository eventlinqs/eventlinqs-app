'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { REQUEST_KINDS, markBusinessMailHandled, recordPlatformRequest, type RequestKind } from '@/lib/comms/business-inbox'
import { PLATFORMS } from '@/lib/comms/business-mail'

/**
 * MARK A BUSINESS MAIL HANDLED (master order section 9): the person who did what it asked says so here, and nothing more
 * is sent about it; its task closes at its source on the next run. Kept on the message, never deleted. Role checked on
 * the server and written to the audit log (law 33 (f)).
 */
export async function markHandledAction(formData: FormData): Promise<void> {
  const session = await requireAdminSession()
  const back = (said: string) => redirect(`/admin/accounts?said=${encodeURIComponent(said)}`)
  if (!can(session, 'admin.network.manage')) back('Your role cannot mark business mail handled.')
  const id = String(formData.get('id') ?? '').trim()
  if (id.length < 3 || id.length > 998) back('Nothing was marked: no message was named.')
  const answer = await markBusinessMailHandled(createAdminClient(), { id, by: session.userId, now: new Date() })
  await recordAuditEvent({ action: 'admin.business_mail.handled', targetType: 'outreach_message_mailboxes', targetId: id, metadata: { answer }, session })
  revalidatePath('/admin/accounts')
  back(answer === 'handled' ? 'Marked handled. Nothing more is sent about it.' : 'Not marked: it was already handled, or it is not waiting.')
}

/**
 * RECORD A REQUEST TO A PLATFORM (master order section 9 amendment, 12:39 of 5 December 2026): written before a person
 * asks a platform for a code, a sign in or a reset, so the message that answers it within thirty minutes comes as a task
 * with its deadline, not flagged UNREQUESTED. Role checked on the server and written to the audit log; the record is
 * append only.
 */
export async function recordRequestAction(formData: FormData): Promise<void> {
  const session = await requireAdminSession()
  const back = (said: string) => redirect(`/admin/accounts?said=${encodeURIComponent(said)}`)
  if (!can(session, 'admin.network.manage')) back('Your role cannot record a request.')
  const platform = String(formData.get('platform') ?? '').trim()
  const what = String(formData.get('what') ?? '').trim()
  if (!PLATFORMS.some((p) => p.name === platform)) back('Nothing was recorded: choose one of our platforms.')
  if (!(REQUEST_KINDS as readonly string[]).includes(what)) back('Nothing was recorded: choose what you are asking for.')
  const note = String(formData.get('note') ?? '').trim() || null
  await recordPlatformRequest(createAdminClient(), { platform, what: what as RequestKind, by: session.userId, note, now: new Date() })
  await recordAuditEvent({ action: 'admin.platform_request.recorded', targetType: 'platform_requests', targetId: platform, metadata: { what }, session })
  revalidatePath('/admin/accounts')
  back(`Recorded. A ${platform} message for it in the next thirty minutes comes as a task.`)
}
