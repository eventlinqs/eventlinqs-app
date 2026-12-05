/**
 * THE ENGINEERING LESSONS REGISTER, READ BY MACHINE (LAW 57 as refined by the founder on 5 December 2026, 08:47, rule
 * 3: "a guard in each repository (scripts/guards/lessons-register.mjs) fails the guard set and the release if a row
 * applicable to that repository at QUALIFIED or later names a test or guard that does not exist, or if a row says
 * RESOLVED without its production evidence line"). Pure: the guard reads the file and the disk, this judges.
 *
 * A row is one numbered line under the register's rows, led by its classification. The fields read from it:
 *   Status: OPEN | CORRECTION COMMITTED | QUALIFIED | VERIFIED IN PRODUCTION | RESOLVED   (the last one in the row)
 *   Applies: <who>                       all, all development, EventLinqs or BookedProof
 *   Regression test: <path>[, <path>]    or Regression test (EventLinqs): ... for this repository's own
 *   Guard: <path>  or  Release check: <path>, likewise scoped with (EventLinqs)
 *   Production evidence: <what was observed on the deployed version>
 * A row with no Applies applies to every repository unless its classification is marked (BookedProof).
 */

export const CLASSIFICATIONS = ['CONFIRMED INCIDENT', 'CONFIRMED DEFECT', 'ARCHITECTURAL WEAKNESS', 'PREVENTIVE LESSON', 'SUSPECTED RISK']
export const STATUSES = ['OPEN', 'CORRECTION COMMITTED', 'QUALIFIED', 'VERIFIED IN PRODUCTION', 'RESOLVED']
const QUALIFIED_RANK = STATUSES.indexOf('QUALIFIED')
const PRODUCTION_RANK = STATUSES.indexOf('VERIFIED IN PRODUCTION')
// The extension must end the name (\b): an alternation stops at its first match, and `ts` before `tsx`, `js` before `json`
// read tests/component/claim-link-on-listing.test.tsx as a .ts file that does not exist (lessons register row 81).
const PATH = /(?:^|[\s,(])((?:src|scripts|tests|supabase|docs|\.github)\/[\w./@()[\]-]+\.(?:tsx|ts|mjs|cjs|json|js|sql|sh|ps1|yaml|yml|md)\b)/g

/**
 * @typedef {{ number: number, classification: string | null, text: string, status: string | null, applies: string | null,
 *   tests: string[], guards: string[], productionEvidence: string | null }} LessonRow
 */

/** The text of one field, scoped to a repository when the row scopes it, else the plain field. */
function field(text, names, repo) {
  for (const scoped of [true, false]) {
    for (const name of names) {
      const label = scoped ? `${name} \\(${repo}\\)` : name
      const m = new RegExp(`${label}:\\s*([^;]*?)(?:;|\\.\\s|\\.$|$)`, 'i').exec(text)
      if (m) return m[1].trim()
    }
  }
  return null
}

const pathsIn = (s) => (s ? [...s.matchAll(PATH)].map((m) => m[1].replace(/[.)]+$/, '')) : [])

/** Every numbered row under the rows heading. */
export function parseRows(markdown, repo = 'EventLinqs') {
  const lines = markdown.split(/\r?\n/)
  const start = lines.findIndex((l) => /^##\s+Rows\b/i.test(l))
  if (start < 0) return []
  const rows = []
  for (const line of lines.slice(start + 1)) {
    if (/^##\s/.test(line)) break
    const m = /^(\d+)\.\s+(.*)$/.exec(line)
    if (!m) continue
    const text = m[2]
    const classification = CLASSIFICATIONS.find((c) => text.startsWith(c)) ?? null
    const statuses = [...text.matchAll(/Status:\s*(OPEN|CORRECTION COMMITTED|QUALIFIED|VERIFIED IN PRODUCTION|RESOLVED)\b/g)].map((x) => x[1])
    rows.push({
      number: Number(m[1]),
      classification,
      text,
      status: statuses.at(-1) ?? null,
      applies: field(text, ['Applies'], repo),
      tests: pathsIn(field(text, ['Regression tests?'], repo)),
      guards: pathsIn(field(text, ['Guard', 'Release check'], repo)),
      productionEvidence: field(text, ['Production evidence'], repo),
    })
  }
  return rows
}

/** Does the row apply to this repository? */
export function appliesTo(row, repo = 'EventLinqs') {
  if (row.applies) return /\ball\b/i.test(row.applies) || row.applies.toLowerCase().includes(repo.toLowerCase())
  const qualifier = /^[A-Z ]+\(([^)]+)\)/.exec(row.text)?.[1] ?? ''
  const other = repo === 'EventLinqs' ? 'BookedProof' : 'EventLinqs'
  return !qualifier.toLowerCase().includes(other.toLowerCase())
}

/**
 * The faults, and the paths not judged because the upload stripped them. `stateOf(path)` answers 'present',
 * 'stripped' or 'deleted' (./stripped-or-deleted.mjs).
 * @param {LessonRow[]} rows
 * @param {(path: string) => 'present' | 'stripped' | 'deleted'} stateOf
 */
export function judgeRows(rows, stateOf, repo = 'EventLinqs') {
  const faults = []
  const notJudged = []
  let judged = 0
  for (const row of rows) {
    if (!row.classification) faults.push(`row ${row.number}: no classification of the five (${CLASSIFICATIONS.join(', ')})`)
    if (!row.status) {
      faults.push(`row ${row.number}: no status of the five (${STATUSES.join(', ')})`)
      continue
    }
    if (!appliesTo(row, repo)) continue
    const rank = STATUSES.indexOf(row.status)
    if (rank < QUALIFIED_RANK) continue
    judged++
    if (row.tests.length === 0) faults.push(`row ${row.number} (${row.status}): names no regression test by path`)
    if (row.guards.length === 0) faults.push(`row ${row.number} (${row.status}): names no guard or release check by path`)
    for (const p of [...row.tests, ...row.guards]) {
      const state = stateOf(p)
      if (state === 'deleted') faults.push(`row ${row.number} (${row.status}): ${p} does not exist`)
      else if (state === 'stripped') notJudged.push(`row ${row.number}: ${p} (stripped by the upload)`)
    }
    if (rank >= PRODUCTION_RANK && !row.productionEvidence) faults.push(`row ${row.number} (${row.status}): no 'Production evidence:' line`)
  }
  return { faults, notJudged, judged }
}

/**
 * A path a sparse checkout leaves out on purpose is held by git, not deleted (EL COMPLETION, 5 December 2026: every
 * EventLinqs window worktree runs sparse, leaving out docs/ but for the paths its list names, scripts/lib/sparse-checkout.mjs).
 * `isLeftOut(path)` answers whether git marks the path skip-worktree here; such a path counts as present, and any other
 * state is kept as `stateOf` gave it. Pure.
 * @param {(path: string) => 'present' | 'stripped' | 'deleted'} stateOf
 * @param {(path: string) => boolean} isLeftOut
 * @returns {(path: string) => 'present' | 'stripped' | 'deleted'}
 */
export function sparseAware(stateOf, isLeftOut) {
  return (p) => {
    const state = stateOf(p)
    return state === 'deleted' && isLeftOut(p) ? 'present' : state
  }
}
