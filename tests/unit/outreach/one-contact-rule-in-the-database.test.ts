import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { classify } from '../../../scripts/ops/pipeline-migrations.mjs'

/*
 * THE ONE CONTACT RULE IN THE DATABASE (lessons register row 182, its class search; Lawal's 15:37 of 6 December 2026,
 * (5): "The 30-day interval is not automatic permission to contact an organiser again"). outreach_touch_is_lawful, the
 * database's own check of every message, let a first letter go to an organiser's other address 30 days after a letter
 * to the first ("or (t.state = 'sent' and t.sent_at > now() - interval '30 days')"), and never looked at the same
 * address. The migration adds one check, in place from the function in force, before the follow up check: a first
 * letter is refused while any address of the organiser, this one included, holds an unsolicited letter sent at any
 * time and has not replied. Proved on TEST in one rolled back block, before, after and rolled back:
 * EVIDENCE/EL-5DEC/acquisition/car30-proof-on-test-r1.sql and its answer.
 */
const NAME = '20261206080201_outreach_one_contact_rule_in_the_database'
const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n')
// Read where it may be missing as empty, so each case fails on its own expectation, never the file's load.
const readOr = (p: string) => {
  try {
    return read(p)
  } catch {
    return ''
  }
}
const migration = readOr(`supabase/migrations/${NAME}.sql`)
const rollback = readOr(`supabase/rollback/${NAME}_ROLLBACK.sql`)
const constant = (sql: string, name: string) => {
  const m = sql.match(new RegExp(`${name} constant text := '((?:[^']|'')*)';`))
  return m ? m[1].replace(/''/g, "'") : `(${name} not found)`
}
const block = constant(migration, 'v_block')
const anchor = constant(migration, 'v_anchor')

describe('the database holds the one contact rule', () => {
  it('in place from the function in force, never a whole new function, and a second run changes nothing', () => {
    expect(migration).toContain("v_def := pg_get_functiondef('public.outreach_touch_is_lawful()'::regprocedure);")
    expect(migration).toContain('execute v_def;')
    expect(migration).not.toMatch(/create or replace function public\.outreach_touch_is_lawful/i)
    expect(migration).toContain("if position('-- THE ONE CONTACT RULE (lessons register row 182)' in v_def) > 0 then")
    expect(migration).toContain('if v_count <> 1 then raise exception')
    expect(migration.match(/v_def := replace\(/g)).toHaveLength(1)
    expect(migration).toContain('v_def := replace(v_def, v_anchor, v_block || v_anchor);')
  })

  it("the anchor is one line, the follow up check's opening that 20261123020001 wrote, so CRLF and LF texts both hold it", () => {
    expect(anchor).toBe('if new.step > 1 then')
    expect(anchor).not.toMatch(/\n/)
    expect(read('supabase/migrations/20261123020001_outreach_touches_one_per_purpose_context_step.sql')).toContain("v_new_open constant text := 'if new.step > 1 then")
  })

  it('a first letter is refused while any address of the organiser, this one included, was ever sent an unsolicited letter and has not replied', () => {
    expect(block.startsWith('if coalesce(new.step, 1) = 1 then -- THE ONE CONTACT RULE (lessons register row 182)')).toBe(true)
    expect(block).toContain("where o.organiser_id = c.organiser_id and t.purpose = 'cadence' and t.state = 'sent' and t.id is distinct from new.id")
    expect(block).toContain('and not exists (select 1 from public.outreach_replies r where r.contact_id = o.id)')
    expect(block).toContain("raise exception 'refused: this organiser was already written to unsolicited through %, and under the one contact rule it is never sent another first letter.', v_other using errcode = '23514';")
    // However long ago, and this address too.
    expect(block).not.toMatch(/interval|now\(\)|sent_at/)
    expect(block).not.toMatch(/o\.id <> c\.id/)
    expect(block.trimEnd().endsWith('end if; -- THE ONE CONTACT RULE ENDS')).toBe(true)
  })

  it('every earlier refusal is still demanded after it, word for word', () => {
    for (const words of [
      'refused: this organiser is already being contacted through %.',
      'refused: step % comes after step %.',
      'refused: step % is sent only after step % is sent.',
      'refused: step % is due from day %, this is day %.',
      'refused: the play has sent its % for today.',
      'refused: a cadence message is sent automatically only inside an approved play.',
    ]) expect(migration).toContain(`'${words}'`)
  })

  it('is not destructive, so the pipeline applies it with the code it was written beside', () => {
    expect(migration).toContain('do $migrate$')
    expect(classify(migration)).toMatchObject({ destructive: false, losesData: false, refused: [] })
  })

  it('the rollback takes out exactly the block, in place, whatever line ends it was written with', () => {
    expect(rollback).toContain("v_def := pg_get_functiondef('public.outreach_touch_is_lawful()'::regprocedure);")
    expect(rollback).toContain('execute v_def;')
    expect(rollback).not.toMatch(/create or replace function public\.outreach_touch_is_lawful/i)
    const start = constant(rollback, 'v_start')
    const end = constant(rollback, 'v_end')
    expect(block.startsWith(start)).toBe(true)
    expect(block.trimEnd().endsWith(end)).toBe(true)
    expect(rollback).toContain("if position('THE ONE CONTACT RULE' in v_def) > 0 then")
    // The rollback's own cut, on a function text before and after the migration's replacement.
    const before = "    end if;\n    if new.step > 1 then\n      -- The follow up's category\n"
    const after = before.replace(anchor, block + anchor)
    const from = after.indexOf(start)
    const endAt = after.indexOf(end)
    const to = endAt + after.slice(endAt).indexOf(anchor)
    expect(after.slice(0, from) + after.slice(to)).toBe(before)
  })
})
