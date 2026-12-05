'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { requireAdminSession } from '@/lib/admin/auth'
import { can } from '@/lib/admin/rbac'
import { recordAuditEvent } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { markBusinessMailHandled } from '@/lib/comms/business-inbox'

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
