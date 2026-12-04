import vercelConfig from '../../../vercel.json'

/**
 * EVERY SCHEDULED JOB, WHAT IT IS FOR AND WHAT IT NEEDS (founder directive of 5 December 2026, sections 8 and 10: each
 * automation's purpose, trigger, schedule, dependencies). The schedule itself is vercel.json's and is never written here;
 * each purpose is the route's own header comment in a sentence, read on 5 December 2026. `needs` names the services a
 * run calls, so a failure can be traced to its dependency; `feeds` names what reads its result. Every job vercel.json
 * schedules has one entry, and no entry names a job it does not schedule (tests/unit/ops/job-catalogue.test.ts).
 */

export type JobArea = 'Ticketing' | 'Payments' | 'Event listings' | 'Social media' | 'Organiser outreach' | 'Email' | 'Monitoring' | 'Audience'

export type JobEntry = {
  readonly area: JobArea
  readonly purpose: string
  readonly needs: readonly string[]
  readonly feeds: string
}

const DB = 'Supabase database'

export const JOB_CATALOGUE: Readonly<Record<string, JobEntry>> = {
  'reservation-expire': { area: 'Ticketing', purpose: 'Releases ticket reservations whose hold has expired, so held seats return to sale, and records abandoned checkouts.', needs: [DB], feeds: 'ticket availability on every event page; the recovery sweep' },
  'publish-scheduled': { area: 'Event listings', purpose: 'Publishes events whose scheduled publish time has arrived, tells the organiser, and refreshes the event page.', needs: [DB, 'Resend email'], feeds: 'the public guides; the Just Announced alerts' },
  'waitlist-expire': { area: 'Ticketing', purpose: 'Returns expired waitlist offers to the queue and offers the freed places to the next people waiting.', needs: [DB, 'Resend email'], feeds: 'waitlisted buyers' },
  'squad-expire': { area: 'Ticketing', purpose: 'Expires group bookings that did not fill in time, releases their reservations and refunds paid members.', needs: [DB, 'Stripe'], feeds: 'ticket availability; refunds' },
  'payout-holds-release': { area: 'Payments', purpose: 'Releases reserve holds that have matured on payout-active organisations with no open chargeback.', needs: [DB, 'Stripe'], feeds: 'event disbursement' },
  'booking-link-check': { area: 'Event listings', purpose: 'Reads every booking link of an upcoming event (robots.txt first) and records whether it still reaches its seller and its price.', needs: [DB, 'the sellers’ websites'], feeds: 'the visitor sentinel; the morning report’s dead link line' },
  'organiser-reports': { area: 'Organiser outreach', purpose: 'Writes each public night’s report of what EventLinqs counted for it, two days after it ends.', needs: [DB], feeds: 'the organiser night report letters' },
  'growth-scorecard': { area: 'Monitoring', purpose: 'Keeps the day’s growth scorecard from production’s own counts.', needs: [DB], feeds: 'the morning report; /admin/growth' },
  'event-disbursement': { area: 'Payments', purpose: 'Pays each ended event’s held funds to its organiser, net of fee and reserve, once the buffer has passed.', needs: [DB, 'Stripe'], feeds: 'organiser payouts' },
  'notify-just-announced': { area: 'Audience', purpose: 'Alerts the followers of an organiser once when it publishes a new public event.', needs: [DB, 'Web push', 'Resend email'], feeds: 'followers’ notifications' },
  'weekly-digest': { area: 'Email', purpose: 'Sends each city’s newsletter edition, THE WEEK on Wednesday and THE WEEKEND on Friday, from 07:00 Melbourne time.', needs: [DB, 'Resend email'], feeds: 'subscribers’ inboxes; the newsletter figures' },
  'webhook-sentinel': { area: 'Monitoring', purpose: 'Checks the deployed payment webhook path and alerts the founder when payments could stall.', needs: ['Stripe', 'Resend email'], feeds: 'the founder’s alerts' },
  'health-sentinel': { area: 'Monitoring', purpose: 'Runs the platform’s full check battery (payments, database, email, storage, maps, push, pages, domain, settings) and routes critical faults to the founder.', needs: [DB, 'Stripe', 'Resend email'], feeds: 'health_sentinel_runs; the founder’s alerts; /admin/health' },
  'visitor-sentinel': { area: 'Monitoring', purpose: 'Reads the live home page and every guide city as a visitor would and fails on anything untrue a visitor would meet.', needs: ['the live site', DB], feeds: 'health_sentinel_runs; the morning report' },
  'health-heartbeat': { area: 'Monitoring', purpose: 'Sends the 08:00 morning report with every check, every scheduled job and the day’s numbers, so silence is never ambiguous.', needs: [DB, 'Resend email'], feeds: 'the founder’s 08:00 email' },
  'auth-sentinel': { area: 'Monitoring', purpose: 'Checks the sign in configuration (providers, mailer, site address) and alerts when a setting would break sign in.', needs: ['Supabase Auth', 'Resend email'], feeds: 'the founder’s alerts' },
  'sweep-kit-covers': { area: 'Event listings', purpose: 'Removes abandoned poster artwork from storage once its draft has expired.', needs: ['Supabase storage', 'Upstash Redis'], feeds: 'storage use' },
  'connect-reconcile': { area: 'Payments', purpose: 'Brings each organisation’s payout status back in line with its Stripe account.', needs: [DB, 'Stripe'], feeds: 'payouts; the divergence guard' },
  'connect-divergence': { area: 'Payments', purpose: 'Fails and reports when the platform’s payout columns disagree with Stripe for any connected organisation; never corrects.', needs: [DB, 'Stripe', 'Resend email'], feeds: 'the founder’s alerts' },
  'aggregate-reconcile': { area: 'Monitoring', purpose: 'Recounts every stored figure from the rows it summarises and records any drift.', needs: [DB], feeds: 'stored_aggregate_drift' },
  'platform-notify': { area: 'Email', purpose: 'Sends the owner’s notifications for the platform’s state changes, retrying failed ones.', needs: [DB, 'Resend email', 'Web push'], feeds: 'the owner’s inbox and devices' },
  'organiser-sales-digest': { area: 'Email', purpose: 'Sends each organiser on the daily setting its sales digest for the day before.', needs: [DB, 'Resend email'], feeds: 'organisers’ inboxes' },
  'queue-admit': { area: 'Ticketing', purpose: 'Admits the next people waiting in the queue of each high demand event whose queue is open.', needs: [DB], feeds: 'queued buyers' },
  'slot-close': { area: 'Ticketing', purpose: 'Writes each finished slot’s closing row: final sold, revenue, fill, scanned and no shows.', needs: [DB], feeds: 'organiser reporting' },
  'recovery-sweep': { area: 'Audience', purpose: 'Sends the consented abandoned checkout recovery messages that are due.', needs: [DB, 'Resend email'], feeds: 'recovered orders' },
  'attribution-backstop': { area: 'Monitoring', purpose: 'Gives every order missing its attribution decision exactly one.', needs: [DB], feeds: 'attribution reports' },
  'platform-settlement-reconcile': { area: 'Payments', purpose: 'Checks every charge settled on the platform balance against what the platform owes onward.', needs: [DB, 'Stripe', 'Resend email'], feeds: 'the founder’s alerts' },
  'walk-in-reminders': { area: 'Email', purpose: 'Sends the program updates and the day before reminders people asked for, each claimed before it is sent.', needs: [DB, 'Resend email'], feeds: 'attendees’ inboxes' },
  'listing-occurrences': { area: 'Event listings', purpose: 'Keeps each listed night’s next eight dates, aligns future ones with changes and takes ended nights off the guides.', needs: [DB], feeds: 'the public guides' },
  'collection-run': { area: 'Event listings', purpose: 'Reads every registered source due, lists partners’ nights by rule and holds the rest for a person; the late run also scouts new sites.', needs: [DB, 'the sources’ websites'], feeds: 'the public guides; the engine’s day line' },
  'big-event-hunt': { area: 'Event listings', purpose: 'Reads the headline venues’ own pages twice a day and lists their new ticketed nights by rule.', needs: [DB, 'the venues’ websites'], feeds: 'the public guides' },
  'outreach-run': { area: 'Organiser outreach', purpose: 'Checks the sending domain, sends approved letters from their queue, reads replies and records delivery.', needs: [DB, 'Microsoft Graph'], feeds: 'organisers’ inboxes; the CRM' },
  'social-image-sweep': { area: 'Social media', purpose: 'Withdraws from every unposted post an image no longer usable for its slot, within the hour.', needs: [DB], feeds: 'the social posts waiting to publish' },
  'social-publish': { area: 'Social media', purpose: 'Plans the week’s posts, draws again what the rules correct, and publishes each approved post at its moment.', needs: [DB, 'Blotato', 'Instagram and Facebook'], feeds: 'the social accounts; the social figures' },
}

/** The job's own name from its route ('/api/cron/social-publish' gives 'social-publish'). Pure. */
export function jobOfPath(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? path
}

/** Every job the deployment schedules, read from vercel.json as bundled at build: its name, route and UTC schedule. */
export const SCHEDULED_JOBS: readonly { readonly job: string; readonly path: string; readonly schedule: string }[] = (
  (vercelConfig as { crons?: { path: string; schedule: string }[] }).crons ?? []
).map((c) => ({ job: jobOfPath(c.path), path: c.path, schedule: c.schedule }))
