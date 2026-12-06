import type { Queue, QueueItem } from './today-math'

/**
 * DECISIONS, NOT A QUEUE (Lawal, 5 December 2026, 20:53, section 8: engine owned work, work that recovers by itself,
 * legitimate holds until a stated moment, external blockers, genuine owner decisions and completed or expired
 * responsibilities, each told apart; "Do not transfer ordinary engine failures to the founder. Group related failures by their underlying
 * cause while preserving individual record traceability ... Do not simply hide unresolved exceptions").
 *
 * Every item the queue reads (src/lib/admin/today.ts) is kept, with its own record and link; each is placed in exactly
 * one class by the source it comes from (its id's prefix), with the reason it belongs there and where it is handled.
 * Only the first class counts as waiting for Lawal. An item from a source this table does not know is shown as an owner
 * decision, never hidden, until it is placed. Pure.
 */
export type DecisionClass = 'owner' | 'external' | 'hold' | 'recovering' | 'engine' | 'done'

export const CLASS_ORDER: readonly DecisionClass[] = ['owner', 'external', 'hold', 'recovering', 'engine', 'done']

/**
 * The classes shown open when the page loads: what waits on a person (an owner decision, or someone outside
 * EventLinqs). The engine's own classes (holds, recovering, engine owned, completed) fold behind one control, so the
 * page ends at what needs attention; each count stays on its card and every item is one click away.
 */
const OPEN_BY_DEFAULT: ReadonlySet<DecisionClass> = new Set<DecisionClass>(['owner', 'external'])
export const opensByDefault = (k: DecisionClass): boolean => OPEN_BY_DEFAULT.has(k)

export const CLASS_LABEL: Readonly<Record<DecisionClass, string>> = {
  owner: 'Genuine owner decisions',
  external: 'External blockers',
  hold: 'Temporary holds',
  recovering: 'Recovering',
  engine: 'Engine owned',
  done: 'Completed or expired',
}

export const CLASS_NOTE: Readonly<Record<DecisionClass, string>> = {
  owner: 'Only these wait for you: a judgement the law or the operating model reserves to a person.',
  external: 'Waiting on someone outside EventLinqs; the engine acts the moment it clears.',
  hold: 'Held by a stated rule until the rule clears; nothing for you to do.',
  recovering: 'A run that failed and is being retried or repaired by the engine on its own schedule.',
  engine: "The engine's own work, done on its own path; the controls here are optional.",
  done: 'A record of what the engine already did; kept for the evidence, never waiting.',
}

export interface Cause {
  key: string
  klass: DecisionClass
  /** The cause in plain words: the group's heading. */
  label: string
  /** Why it is in this class and where it is handled. */
  why: string
}

/** The cause of each source, by the item id's prefix (the ids are written in src/lib/admin/today.ts and today-math.ts). */
const CAUSES: readonly (Cause & { prefix: string })[] = [
  { prefix: 'claim:', key: 'claims', klass: 'owner', label: 'Organisers claiming a listing', why: 'Who owns a listing is a judgement for a person, decided on its claim.' },
  { prefix: 'removal:', key: 'removals', klass: 'owner', label: 'Requests to take a listing down', why: 'A takedown request is a legal judgement, made by a person.' },
  { prefix: 'photo:', key: 'photos', klass: 'owner', label: 'Organiser photos with a concern', why: 'Law 32: only a concrete concern holds an image, and that look is a person\'s.' },
  { prefix: 'letter:', key: 'letters', klass: 'owner', label: 'First letters waiting for a yes', why: 'Law 30: the platform sends a first letter on the owner\'s Approve and Send.' },
  { prefix: 'play:', key: 'plays', klass: 'owner', label: 'Outreach plays to approve', why: 'A new play is a commercial commitment the owner approves.' },
  { prefix: 'reply:', key: 'replies', klass: 'owner', label: 'Replies the engine could not read', why: 'A reply the engine cannot read is read once by a person, then the engine answers.' },
  { prefix: 'held-unpayable:', key: 'unpayable', klass: 'external', label: 'Sales held for organisers with no payout account', why: 'The organiser connects a payout account; the payout runs on the day it is connected.' },
  { prefix: 'held:', key: 'held', klass: 'hold', label: 'Drafts held by a messages rule', why: 'A rule of the messages file holds the draft until it is drawn again within the rule.' },
  { prefix: 'paused:', key: 'paused', klass: 'hold', label: 'Plays paused for a stated reason', why: 'A paused play resumes when its reason clears.' },
  { prefix: 'submission:', key: 'submissions', klass: 'recovering', label: 'Organiser events not live after an hour', why: 'The publish path is the engine\'s; it retries and finishes the listing.' },
  { prefix: 'source:', key: 'sources', klass: 'recovering', label: 'Collection sources failing their run', why: 'The collector retries each turn; repairing a failing source is the engine\'s work (EL COMPLETION).' },
  { prefix: 'swept:', key: 'swept', klass: 'recovering', label: 'Posts drawn again after an image was withdrawn', why: 'The engine redraws the post and publishes it under the standing policy.' },
  { prefix: 'piece:', key: 'pieces', klass: 'engine', label: 'Posts outside the standing policy', why: 'Law 31: posts in policy publish themselves; a piece the policy refused is the engine\'s to redraw (EL COMPLETION car 23). Approve stays as an optional control.' },
  { prefix: 'report:', key: 'reports', klass: 'engine', label: 'After the night reports not kept', why: 'The report sweep runs hourly; a missing report is the engine\'s to finish.' },
  { prefix: 'collected:waiting', key: 'collected', klass: 'engine', label: 'Collected events waiting for review', why: 'The listings engine publishes by its one publish gate (law 22); a review here is optional.' },
  { prefix: 'collected:rule-published', key: 'rule-published', klass: 'done', label: 'Nights the rule published since yesterday', why: 'Already published by the engine; listed as the record of what it did.' },
  { prefix: 'discovery:day-line', key: 'discovery-day', klass: 'done', label: "The discovery engine's day", why: 'A record of the day\'s run.' },
  { prefix: 'outreach:pool-found', key: 'pool-found', klass: 'done', label: 'Addresses the pool recorded since yesterday', why: 'A record of what the engine found.' },
]

const UNPLACED: Cause = { key: 'unplaced', klass: 'owner', label: 'Not yet placed', why: 'A kind of item this table does not know yet: shown to the owner, never hidden, until it is placed.' }

export function causeOf(item: Pick<QueueItem, 'id'>): Cause {
  const hit = CAUSES.find((c) => item.id.startsWith(c.prefix))
  return hit ? { key: hit.key, klass: hit.klass, label: hit.label, why: hit.why } : UNPLACED
}

export interface CauseGroup {
  cause: Cause
  items: QueueItem[]
}

export interface Decisions {
  /** Each class with its cause groups, in CLASS_ORDER; a class with nothing is kept with no groups. */
  classes: { klass: DecisionClass; groups: CauseGroup[]; count: number }[]
  /** The items waiting for the owner: the owner class's count. */
  waitingForOwner: number
  /** Every item read, once: the classes' counts add up to it. */
  total: number
  /** Sources that could not be read, in words: failed reads and sources never kept as records, together. */
  unread: string[]
  /** Reads that failed just now: the counts may be short. */
  failed: string[]
  /** Sources this database never keeps as records, said plainly and never as a failure (section 11 (d)). */
  neverKept: string[]
}

/** The queue sorted into the six classes, grouped by cause, oldest first in each group, every item once. */
export function sortDecisions(queue: Pick<Queue, 'sections'>): Decisions {
  const seen = new Set<string>()
  const byCause = new Map<string, CauseGroup>()
  for (const section of queue.sections) {
    for (const item of section.items) {
      if (seen.has(item.id)) continue
      seen.add(item.id)
      const cause = causeOf(item)
      const group = byCause.get(cause.key) ?? { cause, items: [] }
      group.items.push(item)
      byCause.set(cause.key, group)
    }
  }
  for (const g of byCause.values()) g.items.sort((a, b) => Date.parse(a.since) - Date.parse(b.since) || a.id.localeCompare(b.id))
  const classes = CLASS_ORDER.map((klass) => {
    const groups = [...byCause.values()].filter((g) => g.cause.klass === klass).sort((a, b) => b.items.length - a.items.length || a.cause.label.localeCompare(b.cause.label))
    return { klass, groups, count: groups.reduce((n, g) => n + g.items.length, 0) }
  })
  const unread = queue.sections.flatMap((s) => s.unread)
  const failed = queue.sections.flatMap((s) => s.failed)
  const neverKept = queue.sections.flatMap((s) => s.unread.filter((line) => !s.failed.includes(line)))
  return { classes, waitingForOwner: classes.find((c) => c.klass === 'owner')?.count ?? 0, total: seen.size, unread, failed, neverKept }
}
