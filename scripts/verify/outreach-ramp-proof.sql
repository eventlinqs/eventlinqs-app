-- THE RAMP FALLS BACK TO THE LAST SAFE LEVEL (20261205200001; the organiser acquisition order of 5 December 2026, A5),
-- proved on TEST after the migration in the same transaction, which the closing raise rolls back: nothing stays.
-- Run by scripts/verify/outreach-ramp-proof.mjs. Start 20, step 20, cap 200, today 10 December 2026 unless named.
create function pg_temp.walk(p_days date[], p_sends bigint[], p_hard bigint[], p_complained bigint[], p_today date default '2026-12-10', p_max integer default 200)
returns text language sql as $f$
  select w.cap_today || '/' || w.last_safe || '/' || w.over_in_a_row || '/' || coalesce(w.today_over, '-')
    from public.outreach_ramp_walk(20, 20, p_max, p_today, p_days, p_sends, p_hard, p_complained) w
$f$;
create function pg_temp.check(p_name text, p_got text, p_want text) returns text language sql as $f$
  select case when p_got is not distinct from p_want then ' | PASS ' || p_name else ' | FAIL ' || p_name || ': got ' || coalesce(p_got, 'null') || ', want ' || p_want end
$f$;
do $proof$
declare v_out text := ''; v_cap integer; v_ramp integer; v_play uuid;
begin
  v_out := v_out || pg_temp.check('R1 no sending day yet: the start', pg_temp.walk('{}', '{}', '{}', '{}'), '20/20/0/-');
  v_out := v_out || pg_temp.check('R2 three days under both lines: up 20 a day', pg_temp.walk('{2026-12-01,2026-12-02,2026-12-03}', '{20,40,60}', '{0,0,0}', '{0,0,0}'), '80/60/0/-');
  v_out := v_out || pg_temp.check('R3 a day over: back to the last safe level', pg_temp.walk('{2026-12-01,2026-12-02,2026-12-03}', '{20,40,40}', '{0,0,1}', '{0,0,0}'), '40/40/1/-');
  v_out := v_out || pg_temp.check('R4 two days in a row over: back to 20', pg_temp.walk('{2026-12-01,2026-12-02,2026-12-03,2026-12-04}', '{20,40,40,40}', '{0,0,1,1}', '{0,0,0,0}'), '20/20/2/-');
  v_out := v_out || pg_temp.check('R5 three in a row over from a safe level of 60: back to 20, never to 60', pg_temp.walk('{2026-12-01,2026-12-02,2026-12-03,2026-12-04,2026-12-07,2026-12-08}', '{20,40,60,80,60,20}', '{0,0,0,2,2,1}', '{0,0,0,0,0,0}'), '20/20/3/-');
  v_out := v_out || pg_temp.check('R6 over then under: the ramp climbs again from the safe level', pg_temp.walk('{2026-12-01,2026-12-02,2026-12-03}', '{20,40,20}', '{0,1,0}', '{0,0,0}'), '40/20/0/-');
  v_out := v_out || pg_temp.check('R7 after a return to 20, a day under climbs to 40', pg_temp.walk('{2026-12-01,2026-12-02,2026-12-03,2026-12-04,2026-12-07}', '{20,40,40,40,20}', '{0,0,1,1,0}', '{0,0,0,0,0}'), '40/20/0/-');
  v_out := v_out || pg_temp.check('R8 exactly 2 percent hard bounces is not under the line', pg_temp.walk('{2026-12-01}', '{50}', '{1}', '{0}'), '20/20/1/-');
  v_out := v_out || pg_temp.check('R9 just under 2 percent is under', pg_temp.walk('{2026-12-01}', '{51}', '{1}', '{0}'), '40/20/0/-');
  v_out := v_out || pg_temp.check('R10 a complaint at 0.1 percent is over', pg_temp.walk('{2026-12-01}', '{1000}', '{0}', '{1}'), '20/20/1/-');
  v_out := v_out || pg_temp.check('R11 a complaint just under 0.1 percent is under', pg_temp.walk('{2026-12-01}', '{1001}', '{0}', '{1}'), '40/20/0/-');
  v_out := v_out || pg_temp.check('R12 today crosses a line: today''s cap is the last safe level, the minute it crosses', pg_temp.walk('{2026-12-01,2026-12-10}', '{20,20}', '{0,1}', '{0,0}'), '20/20/0/hard bounces 1 of 20 sends, not under 2 percent');
  v_out := v_out || pg_temp.check('R13 today under so far: today''s level stands', pg_temp.walk('{2026-12-01,2026-12-10}', '{20,10}', '{0,0}', '{0,0}'), '40/20/0/-');
  v_out := v_out || pg_temp.check('R14 the ceiling holds', pg_temp.walk('{2026-12-01,2026-12-02,2026-12-03}', '{20,40,50}', '{0,0,0}', '{0,0,0}', '2026-12-10', 50), '50/50/0/-');
  v_out := v_out || pg_temp.check('R15 complaints are named when bounces are under', public.outreach_ramp_over(1000, 0, 1), 'complaints 1 of 1000 sends, not under 0.1 percent');

  -- The play's own ramp equals its cap, on a play TEST holds (none: the start of a play that does not exist, 0).
  select id into v_play from public.outreach_plays order by created_at limit 1;
  v_cap := public.outreach_play_cap_today(coalesce(v_play, gen_random_uuid()));
  select r.cap_today into v_ramp from public.outreach_play_ramp(coalesce(v_play, gen_random_uuid())) r;
  v_out := v_out || pg_temp.check('R16 outreach_play_cap_today reads the ramp' || case when v_play is null then ' (no play on TEST)' else '' end, v_cap::text, v_ramp::text);
  v_out := v_out || pg_temp.check('R17 a play that does not exist has no cap', public.outreach_play_cap_today(gen_random_uuid())::text, '0');

  -- No pause a person must lift: the trigger and its function are gone.
  v_out := v_out || pg_temp.check('R18 the pause trigger is gone',
    (select count(*)::text from pg_trigger where tgname = 'trg_outreach_delivery_event_pauses'), '0');
  v_out := v_out || pg_temp.check('R19 the pause function is gone',
    (select count(*)::text from pg_proc where proname = 'outreach_delivery_event_pauses'), '0');

  -- Served to the server only.
  v_out := v_out || pg_temp.check('R20 a visitor cannot run the ramp',
    has_function_privilege('anon', 'public.outreach_play_ramp(uuid)', 'execute')::text || '/' || has_function_privilege('authenticated', 'public.outreach_play_ramp(uuid)', 'execute')::text, 'false/false');
  v_out := v_out || pg_temp.check('R21 the server role can',
    has_function_privilege('service_role', 'public.outreach_play_ramp(uuid)', 'execute')::text || '/' || has_function_privilege('service_role', 'public.outreach_play_cap_today(uuid)', 'execute')::text, 'true/true');

  raise exception 'PROOF RESULT (rolled back):%', v_out;
end
$proof$;
