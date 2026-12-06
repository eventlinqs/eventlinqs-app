-- ROLLBACK of 20261206080201_outreach_one_contact_rule_in_the_database.sql: the one contact rule's block is taken out of
-- outreach_touch_is_lawful, in place from the function in force, so every other check, and any change made since,
-- stays. The block is found by its own first and last lines, whatever line ends it was written with, and must be there
-- exactly once; after it, the function must not hold it and must still hold every earlier refusal. The database then
-- lets a first letter go to an organiser's other address 30 days after a letter to the first, as before; the code's
-- contact policy (car 27) still holds it.

do $rollback$
declare
  v_def text;
  v_count int;
  v_start constant text := 'if coalesce(new.step, 1) = 1 then -- THE ONE CONTACT RULE (lessons register row 182)';
  v_end constant text := 'end if; -- THE ONE CONTACT RULE ENDS';
  v_from int;
  v_to int;
begin
  v_def := pg_get_functiondef('public.outreach_touch_is_lawful()'::regprocedure);
  v_count := (length(v_def) - length(replace(v_def, v_start, ''))) / length(v_start);
  if v_count = 0 then
    -- Not in force: nothing to take out.
    return;
  end if;
  if v_count <> 1 or (length(v_def) - length(replace(v_def, v_end, ''))) / length(v_end) <> 1 then
    raise exception 'the one contact rule is in the trigger % times, or its end is not there once; nothing changed', v_count;
  end if;
  v_from := position(v_start in v_def);
  -- Through the end line and the line end and indentation the migration put before the follow up check.
  v_to := position('if new.step > 1 then' in substr(v_def, position(v_end in v_def))) + position(v_end in v_def) - 1;
  if v_to <= position(v_end in v_def) then raise exception 'the follow up check does not follow the block; nothing changed'; end if;
  v_def := substr(v_def, 1, v_from - 1) || substr(v_def, v_to);
  execute v_def;
end
$rollback$;

do $post$
declare
  v_def text := pg_get_functiondef('public.outreach_touch_is_lawful()'::regprocedure);
  v_need text;
begin
  if position('THE ONE CONTACT RULE' in v_def) > 0 then
    raise exception 'post-condition: the one contact rule is still in the trigger';
  end if;
  foreach v_need in array array[
    'refused: this organiser is already being contacted through %.',
    'refused: step % comes after step %.',
    'refused: step % is due from day %, this is day %.',
    'refused: the play has sent its % for today.'
  ] loop
    if position(v_need in v_def) = 0 then
      raise exception 'post-condition: the trigger in force lacks: %', v_need;
    end if;
  end loop;
end
$post$;
