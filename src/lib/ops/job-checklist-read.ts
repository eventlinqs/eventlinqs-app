import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import vercelConfig from '../../../vercel.json'
import { readEveryRow } from '@/lib/supabase/read-every-row'
import { buildJobChecklist, type JobChecklist, type JobRunRow } from './job-checklist'

/**
 * Reads the last 24 hours of cron_runs and the ledger's first row, and judges every job vercel.json schedules
 * (./job-checklist.ts). The schedules come from vercel.json itself, bundled at build, so the report judges exactly the
 * schedule the deployment runs. Throws when a read fails: the caller says "not read" and never prints a calm zero.
 */
export async function readJobChecklist(db: SupabaseClient, now: Date = new Date()): Promise<JobChecklist> {
  const windowStart = new Date(now.getTime() - 24 * 3600e3).toISOString()
  const first = await db.from('cron_runs').select('started_at').order('started_at', { ascending: true }).limit(1)
  if (first.error) throw new Error(`cron_runs could not be read: ${first.error.message}`)
  const ledgerSince = first.data?.[0]?.started_at ? new Date(first.data[0].started_at as string) : null
  const rows = await readEveryRow<JobRunRow>('the scheduled jobs\' runs', (from, to) =>
    db
      .from('cron_runs')
      .select('job, started_at, ok, summary')
      .gte('started_at', windowStart)
      .lt('started_at', now.toISOString())
      .order('started_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to) as unknown as PromiseLike<{ data: JobRunRow[] | null; error: { message: string } | null }>,
  )
  const crons = (vercelConfig as { crons?: { path: string; schedule: string }[] }).crons ?? []
  return buildJobChecklist({ crons, rows, ledgerSince, now })
}
