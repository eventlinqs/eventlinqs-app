import Link from 'next/link'
import type { JobOfDay } from '@/lib/admin/ops-day-read'
import type { JobVerdict } from '@/lib/ops/cron-schedule'
import { melbourneStamp } from '@/lib/admin/ops-day'
import { StatusChip, type ChipTone } from '@/components/admin/ui/admin-kit'
import { ADMIN_CELL, ADMIN_CELL_LABEL, ADMIN_CELL_NAME, ADMIN_ROW, ADMIN_ROW_CONTROL, ADMIN_TABLE, ADMIN_TABLE_WRAP, ADMIN_TBODY, ADMIN_THEAD } from '@/components/admin/table-card'

/**
 * Every scheduled job in one table: its verdict (src/lib/ops/cron-schedule.ts classifyJob), due runs against recorded
 * runs, failures and its newest run, each job's name leading to its own page. Used by /admin/calendar's automation tab
 * (one day) and /admin/automation/jobs (the last 24 hours). Server component.
 */

const VERDICT_TONE: Record<JobVerdict, ChipTone> = { PASS: 'ok', FAIL: 'fault', PARTIAL: 'waits', NOT_DUE: 'off', NO_ELIGIBLE_INPUT: 'off', BLOCKED_EXTERNAL: 'waits', BLOCKED_AUTHORITY: 'waits', UNVERIFIED: 'info' }

export function JobsTable({ jobs, caption, day }: { jobs: readonly JobOfDay[]; caption: string; day: string }) {
  return (
    <div className={`relative ${ADMIN_TABLE_WRAP}`}>
      <table className={ADMIN_TABLE}>
        <caption className="sr-only">{caption}</caption>
        <thead className={ADMIN_THEAD}>
          <tr>
            <th scope="col" className="px-4 py-3 font-semibold">Job</th>
            <th scope="col" className="px-4 py-3 font-semibold">Result</th>
            <th scope="col" className="px-4 py-3 text-right font-semibold">Due</th>
            <th scope="col" className="px-4 py-3 text-right font-semibold">Ran</th>
            <th scope="col" className="px-4 py-3 text-right font-semibold">Failed</th>
            <th scope="col" className="px-4 py-3 font-semibold">Newest run</th>
          </tr>
        </thead>
        <tbody className={ADMIN_TBODY}>
          {jobs.map((j) => (
            <tr key={j.job} className={ADMIN_ROW} data-job={j.job} data-verdict={j.verdict}>
              <td className={ADMIN_CELL_NAME}>
                <Link prefetch={false} href={`/admin/automation/jobs/${encodeURIComponent(j.job)}?date=${day}`} className={`${ADMIN_ROW_CONTROL} font-semibold text-[var(--admin-ink)] underline-offset-2 hover:underline`}>
                  {j.job}
                </Link>
                <p className="text-xs text-[var(--admin-muted)]">{j.area}</p>
              </td>
              <td className={ADMIN_CELL}>
                <StatusChip tone={VERDICT_TONE[j.verdict]}>{j.verdict}</StatusChip>
              </td>
              <td className={`${ADMIN_CELL} tabular-nums lg:text-right`}>
                <span className={ADMIN_CELL_LABEL}>Due</span>
                {j.due}
              </td>
              <td className={`${ADMIN_CELL} tabular-nums lg:text-right`}>
                <span className={ADMIN_CELL_LABEL}>Ran</span>
                {j.runs}
              </td>
              <td className={`${ADMIN_CELL} tabular-nums lg:text-right ${j.failed > 0 ? 'font-semibold text-rose-700' : ''}`}>
                <span className={ADMIN_CELL_LABEL}>Failed</span>
                {j.failed}
              </td>
              <td className={`${ADMIN_CELL} text-xs text-[var(--admin-soft)]`}>
                <span className={ADMIN_CELL_LABEL}>Newest</span>
                {j.lastAt ? `${melbourneStamp(j.lastAt, day)}${j.lastOk === false ? ', failed' : ''}` : 'none recorded'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
