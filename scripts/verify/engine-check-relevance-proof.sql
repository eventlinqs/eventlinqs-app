-- THE ENGINE'S THIRD CONDITION WITHOUT A CITY (20261206010001; row 90, Lawal's 23:55 of 5 December 2026), proved on TEST
-- after the migration in the same transaction, which the closing raise rolls back: nothing stays. The constraint as the
-- migration leaves it on organiser_page_checks is copied, by its own definition, onto a temporary table, and each verdict
-- form is tried against it. Run by scripts/verify/engine-check-relevance-proof.mjs.
create function pg_temp.check(p_name text, p_got text, p_want text) returns text language sql as $f$
  select case when p_got is not distinct from p_want then ' | PASS ' || p_name else ' | FAIL ' || p_name || ': got ' || coalesce(p_got, 'null') || ', want ' || p_want end
$f$;
do $proof$
declare
  v_out text := '';
  v_def text;
  v_valid boolean;
  v_try text;
  v_forms jsonb := jsonb_build_array(
    jsonb_build_array('V1 a guide city, as before: accepted', '{"address_on_own_site": true, "no_statement_against_messages": true, "runs_events_in_its_city": true, "address_kind": "own domain"}', 'accepted'),
    jsonb_build_array('V2 no city, running events on the https page it was found on: accepted', '{"address_on_own_site": true, "no_statement_against_messages": true, "runs_events": true, "events_seen_on": "https://beat.com.au/gig-guide/bayside", "city": null}', 'accepted'),
    jsonb_build_array('V3 no city, an http page: refused', '{"address_on_own_site": true, "no_statement_against_messages": true, "runs_events": true, "events_seen_on": "http://beat.com.au/gig-guide/bayside"}', 'refused'),
    jsonb_build_array('V4 no city and no page: refused', '{"address_on_own_site": true, "no_statement_against_messages": true, "runs_events": true}', 'refused'),
    jsonb_build_array('V5 a page with a space in it: refused', '{"address_on_own_site": true, "no_statement_against_messages": true, "runs_events": true, "events_seen_on": "https://beat.com.au/gig guide"}', 'refused'),
    jsonb_build_array('V6 a page but runs_events not true: refused', '{"address_on_own_site": true, "no_statement_against_messages": true, "runs_events": false, "events_seen_on": "https://beat.com.au/gig-guide/bayside"}', 'refused'),
    jsonb_build_array('V7 neither relevance: refused', '{"address_on_own_site": true, "no_statement_against_messages": true}', 'refused'),
    jsonb_build_array('V8 the address not on its own site, with a page: refused', '{"address_on_own_site": false, "no_statement_against_messages": true, "runs_events": true, "events_seen_on": "https://beat.com.au/gig-guide/bayside"}', 'refused'),
    jsonb_build_array('V9 a statement against messages, in a guide city: refused', '{"address_on_own_site": true, "no_statement_against_messages": false, "runs_events_in_its_city": true}', 'refused'),
    jsonb_build_array('V10 the own site condition missing, in a guide city: refused', '{"no_statement_against_messages": true, "runs_events_in_its_city": true}', 'refused'),
    jsonb_build_array('V11 the messages condition missing, with a page: refused', '{"address_on_own_site": true, "runs_events": true, "events_seen_on": "https://beat.com.au/gig-guide/bayside"}', 'refused')
  );
  v_form jsonb;
begin
  select pg_get_constraintdef(c.oid), c.convalidated into v_def, v_valid
    from pg_constraint c where c.conrelid = 'public.organiser_page_checks'::regclass and c.conname = 'organiser_page_checks_verdict_check';
  v_out := v_out || pg_temp.check('V0 the one constraint is there and validated on every row TEST holds', coalesce(v_valid::text, 'missing'), 'true');
  execute format('create temp table proof_verdicts (verdict jsonb not null, constraint proof_verdict_check %s) on commit drop', v_def);
  for v_form in select * from jsonb_array_elements(v_forms) loop
    begin
      insert into proof_verdicts (verdict) values ((v_form ->> 1)::jsonb);
      v_try := 'accepted';
    exception when check_violation then
      v_try := 'refused';
    end;
    v_out := v_out || pg_temp.check(v_form ->> 0, v_try, v_form ->> 2);
  end loop;
  raise exception 'PROOF RESULT (rolled back):%', v_out;
end
$proof$;
