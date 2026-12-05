'use client'

import type { ReactNode } from 'react'
import { useFormStatus } from 'react-dom'
import { LoaderCircle } from 'lucide-react'

/** A button's own data attributes, carried through for the drives that press it (data-approve, data-approve-all). */
type DataAttributes = { readonly [key: `data-${string}`]: string | number | boolean | undefined }

/**
 * A form's submit button that shows it was pressed (Lawal, 15 November 2026, 20:52, item 2: "I should click a button and
 * obviously know what's happened"): while the form's action runs it is disabled, says what it is doing and turns a
 * spinner; the page then shows the result as a toast (admin-toast.tsx). It carries the button's own name and value, for a
 * form that reads which button was pressed. Every admin press in a form that runs an action is this or manages its own
 * pending state (scripts/guards/admin-presses-show-pending.mjs; his command of 5 December 2026, 10:14, section 27).
 */
export function PendingButton({
  children,
  pending,
  className,
  press,
  name,
  value,
  ...data
}: { children: ReactNode; pending: string; className: string; press?: string; name?: string; value?: string } & DataAttributes) {
  const { pending: busy } = useFormStatus()
  return (
    <button type="submit" data-press={press} name={name} value={value} {...data} disabled={busy} aria-busy={busy} className={className}>
      {busy ? <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" /> : null}
      {busy ? pending : children}
    </button>
  )
}
