-- ============================================================================
-- THE ONE CONTACT RULE IN THE DATABASE: AN ORGANISER ALREADY WRITTEN TO UNSOLICITED IS NEVER SENT ANOTHER FIRST LETTER,
-- HOWEVER LONG AGO, AT ANY OF ITS ADDRESSES, 6 December 2026
--
-- THE ORDER. Lawal's 15:37 of 6 December 2026, (5): "The 30-day interval is not automatic permission to contact an
-- organiser again. Preserve the established one-contact rule, suppression requirements and lawful communication
-- authority." The PM's 15:38: "a contacted organiser is never sent a second cold letter; a reply, a requested follow up
-- or a new lawful basis the organiser gives is the only way on; suppression always wins". Lessons register row 182, its
-- class search: the code's instance is cured by car 27 (src/lib/outreach/contact-policy.ts, its step 4, merged in
-- 3a98e8b47); this is the database's.
--
-- WHAT WAS THERE. outreach_touch_is_lawful, read from production at 07:57 UTC on 6 December 2026
-- (EVIDENCE/EL-5DEC/acquisition/lawful-fn-production-6dec.sql), lines 79 and 84:
--   "-- One live cadence per organiser: another contact written to in the last 30 days who has not replied."
--   "and (t.state in ('held', 'queued', 'sending') or (t.state = 'sent' and t.sent_at > now() - interval '30 days'))"
-- So the database let an unsolicited first letter go to an organiser's other address once 30 days had passed since a
-- letter to the first, and never looked at the same address: a second first letter to it about another night or of
-- another category was not its question (the keys hold one per contact, category, context and step).
--
-- WHAT IT IS NOW. Every check stays as it was, word for word. One check is added, for a first letter (step 1, or no
-- step) of a cadence: refused while any address of the same organiser, this one included, holds an unsolicited letter
-- sent at any time, unless that address has replied. A reply opens the way here as it did (the code holds a replied
-- organiser out of cold letters altogether, src/lib/outreach/contact-policy.ts step 2); an account and a contact's own
-- consent go by their own flows, never a cadence (its step 3). A sequence's own follow up (step 2 and 3) is not a first
-- letter and is untouched. Nothing is loosened: every message refused before is refused now.
--
-- IN PLACE FROM THE FUNCTION IN FORCE (law 14 (z)), as 20261123020001 did: the function is read, the one anchor line it
-- has exactly once is found and the block is put before it, then the function is executed. The anchor is a single line,
-- since production's text carries CRLF line ends and TEST's LF (read 6 December 2026: equal without the carriage
-- returns). A second run changes nothing.
--
-- EXISTING ROWS. The trigger reads a row only when it is written; no sent or void row is ever written again (the
-- function refuses it), and a held letter that would now be refused is refused only when it is queued or sent, where the
-- code's contact policy already holds it. Not destructive: no row, column or table changes.
--
-- Reversal: supabase/rollback/20261206080201_outreach_one_contact_rule_in_the_database_ROLLBACK.sql takes the block
-- out of the function in force, in place, and checks it is gone.

do $migrate$
declare
  v_def text;
  v_count int;
  v_anchor constant text := 'if new.step > 1 then';
  v_block constant text := 'if coalesce(new.step, 1) = 1 then -- THE ONE CONTACT RULE (lessons register row 182)
      -- An organiser already written to unsolicited, at any of its addresses, however long ago, is never sent another
      -- first letter (Lawal''s 15:37 of 6 December 2026, (5)); only a reply from that address opens a way here.
      select o.address into v_other
        from public.outreach_touches t
        join public.organiser_contacts o on o.id = t.contact_id
       where o.organiser_id = c.organiser_id and t.purpose = ''cadence'' and t.state = ''sent'' and t.id is distinct from new.id
         and not exists (select 1 from public.outreach_replies r where r.contact_id = o.id)
       limit 1;
      if v_other is not null then
        raise exception ''refused: this organiser was already written to unsolicited through %, and under the one contact rule it is never sent another first letter.'', v_other using errcode = ''23514'';
      end if;
    end if; -- THE ONE CONTACT RULE ENDS
    ';
begin
  v_def := pg_get_functiondef('public.outreach_touch_is_lawful()'::regprocedure);
  if position('-- THE ONE CONTACT RULE (lessons register row 182)' in v_def) > 0 then
    -- Already in force: a second run changes nothing.
    return;
  end if;
  v_count := (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor);
  if v_count <> 1 then raise exception 'the lawful-touch trigger in force opens its follow up check % times, not once; nothing changed', v_count; end if;
  v_def := replace(v_def, v_anchor, v_block || v_anchor);
  execute v_def;
end
$migrate$;

-- ---------------------------------------------------------------------------
-- POST-CONDITIONS: the new check in force, every earlier refusal still there.
-- ---------------------------------------------------------------------------
do $post$
declare
  v_def text := pg_get_functiondef('public.outreach_touch_is_lawful()'::regprocedure);
  v_needs text[] := array[
    '-- THE ONE CONTACT RULE (lessons register row 182)',
    'if coalesce(new.step, 1) = 1 then',
    'where o.organiser_id = c.organiser_id and t.purpose = ''cadence'' and t.state = ''sent'' and t.id is distinct from new.id',
    'refused: this organiser was already written to unsolicited through %, and under the one contact rule it is never sent another first letter.',
    'end if; -- THE ONE CONTACT RULE ENDS',
    'refused: this organiser is already being contacted through %.',
    'refused: step % comes after step %.',
    'refused: step % is sent only after step % is sent.',
    'refused: step % is due from day %, this is day %.',
    'refused: the play has sent its % for today.',
    'refused: a cadence message is sent automatically only inside an approved play.'
  ];
  v_need text;
begin
  foreach v_need in array v_needs loop
    if position(v_need in v_def) = 0 then
      raise exception 'post-condition: the trigger in force lacks: %', v_need;
    end if;
  end loop;
  if (length(v_def) - length(replace(v_def, '-- THE ONE CONTACT RULE (lessons register row 182)', ''))) / length('-- THE ONE CONTACT RULE (lessons register row 182)') <> 1 then
    raise exception 'post-condition: the one contact rule is in the trigger more than once';
  end if;
end
$post$;
