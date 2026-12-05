import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import type { Fetcher } from '@/lib/listings/collect-run'
import { readPublishedPage, recheckRefusal } from './engine-recheck'

/**
 * THE PAGE IS READ AGAIN AT THE MINUTE A LETTER WOULD LEAVE (the organiser acquisition order of 5 December 2026, section
 * 2 and item A1, on Lawal's 17:59 of that day: "The engine reads the page again before each send ... and holds the
 * message if the address or the statement changed").
 *
 * A letter we send unasked to an address rests on Spam Act 2003 Schedule 2 clause 4: consent inferred from an address
 * conspicuously published, with no statement that its owner does not want messages. That was true when the address was
 * cleared, by the engine's page check or a person's; it must still be true when the letter leaves. So, on a live send to
 * an outside address, for every message that is not an answer to theirs, the sender asks here first:
 *
 *   clear       the page still publishes the address, at the organiser's own domain or a free mail provider, with no
 *               statement against messages: the letter goes, and the page's sha256 as read is reported;
 *   changed     the page no longer carries the basis (a statement against messages, quoted as it reads; the address gone;
 *               another body's domain; the page gone, barred by robots, or not https): the letter is voided with why and
 *               the address is unticked, so the engine's own turn (./engine-recheck.ts) reads it again and it waits until
 *               it clears;
 *   unread      the page could not be read this minute (no answer, a refusal to answer, a server fault): the letter stays
 *               queued and is asked again at the next run, never sent on a guess;
 *   not asked   the address rests on another basis (express consent), which no page carries.
 *
 * The organiser's city is not a property of the page and is not asked here.
 */

type Db = SupabaseClient<Database>

export type PageAtSend =
  | { readonly state: 'clear'; readonly pageSha256: string }
  | { readonly state: 'changed'; readonly why: string }
  | { readonly state: 'unread'; readonly why: string }
  | { readonly state: 'not asked' }

export async function pageAtSend(db: Db, fetcher: Fetcher, contactId: string, pauseMs = 1000): Promise<PageAtSend> {
  const { data, error } = await db
    .from('organiser_contacts')
    .select('id, organiser_id, address, basis, published_on_url, organisers(website_url)')
    .eq('id', contactId)
    .maybeSingle()
  if (error || !data) return { state: 'unread', why: `the address's record could not be read${error ? `: ${error.message}` : ''}` }
  const row = data as unknown as {
    id: string
    organiser_id: string
    address: string
    basis: string | null
    published_on_url: string | null
    organisers: { website_url: string | null } | null
  }
  if (row.basis !== 'conspicuous_publication') return { state: 'not asked' }
  if (!row.published_on_url) return { state: 'changed', why: 'no page is on record for the address it was cleared on' }
  const page = await readPublishedPage(fetcher, row.published_on_url, pauseMs)
  if ('why' in page) return page.lasting ? { state: 'changed', why: page.why } : { state: 'unread', why: page.why }
  const refusal = recheckRefusal(
    {
      contactId: row.id,
      organiserId: row.organiser_id,
      website: row.organisers?.website_url ?? null,
      address: String(row.address).toLowerCase(),
      pageUrl: row.published_on_url,
      inGuideCity: true,
    },
    page.html,
  )
  if (refusal) return { state: 'changed', why: refusal }
  return { state: 'clear', pageSha256: createHash('sha256').update(page.html, 'utf8').digest('hex') }
}

/** The words a voided letter and its unticked address carry. Pure. */
export function changedPageWords(why: string): string {
  return `its page was read again at send and no longer carries the basis: ${why}`.slice(0, 480)
}
