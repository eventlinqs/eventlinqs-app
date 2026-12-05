'use client'

import { useRef } from 'react'
import { useFormStatus } from 'react-dom'
import { LoaderCircle } from 'lucide-react'

/**
 * Submit button that requires a native confirm before posting its form.
 *
 * Used for destructive admin actions (suspend, reject, cancel) where an
 * accidental click is costly. The form is still a plain server-action
 * form, so the action runs server-side with no client logic beyond the
 * confirmation gate. If the user cancels, the submit is blocked.
 *
 * While its form's action runs it is disabled and turns a spinner, so a
 * second press never goes in and the press is seen to have worked (Lawal,
 * 15 November 2026, 20:52; his command of 5 December 2026, 10:14, section
 * 27; scripts/guards/admin-presses-show-pending.mjs). A button that sits
 * outside its form (the form prop) cannot read that form's state and is
 * guarded by the confirm alone.
 */
export function ConfirmSubmitButton({
  children,
  confirmMessage,
  className,
  form,
}: {
  children: React.ReactNode
  confirmMessage: string
  className?: string
  /** Associate with a form by id when the button sits outside it. */
  form?: string
}) {
  const blocked = useRef(false)
  const { pending: busy } = useFormStatus()
  return (
    <button
      type="submit"
      form={form}
      disabled={busy}
      aria-busy={busy}
      className={className}
      onClick={(e) => {
        if (!window.confirm(confirmMessage)) {
          e.preventDefault()
          blocked.current = true
        }
      }}
    >
      {busy ? <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" /> : null}
      {children}
    </button>
  )
}
