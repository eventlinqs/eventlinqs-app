-- ============================================================================
-- THE RAMP FALLS BACK TO THE LAST SAFE LEVEL, 5 December 2026
--
-- THE ORDER (the organiser acquisition order of 5 December 2026, A5, on Lawal's 17:59 of that day), quoted: "A ramp, not
-- a quota: start at 20 a business day from hello@, raise by 20 every business day while hard bounces stay under 2
-- percent and complaints under 0.1 percent (Google's line for senders; 0.3 percent is its ceiling), fall back to the last
-- safe level the day either is crossed. Reversal condition: two days in a row over either line returns the ramp to 20
-- and raises it to Lawal in the 08:00 report."
--
-- WHAT WAS THERE (20261028213001). outreach_play_cap_today stepped up once for every earlier day the play sent and, when
-- the play's whole history was over either line, took back one step; the trigger outreach_delivery_event_pauses paused
-- the play outright on the first delivery event that put its whole history over a line and voided its queue, so a person
-- had to lift it. Production, read 5 December 2026 (EVIDENCE/EL-5DEC/acquisition/ramp-state-*.txt): every play has
-- ended, no hard bounce or complaint has ever been recorded, and no touch was ever voided by the pause. This changes
-- nothing that is sending today; it is the rule the next play sends under.
--
-- WHAT IT IS NOW. Each Melbourne day the play sent is judged on that day's own sends: over when the touches sent that
-- day that hard bounced are 2 percent of them or more, or those complained of are 0.1 percent or more (a touch counts
-- once, whatever number of events it drew). Walking the days in order from cap_start: a day under both lines makes its
-- level the last safe level and raises the next by cap_step, to cap_max; a day over either line sets the next to the last
-- safe level; a second day over in a row returns the ramp to cap_start, and so does every further one. Today's sends so
-- far are judged the same way the minute they cross: today's cap becomes the last safe level, so the claim that refuses
-- a send at the cap (20261029210001) stops the day there. Nothing is voided and nothing waits for a person: what is
-- queued waits for the next day's level. Sends are business days only (LAW 55), so a sending day is a business day.
--
-- The 08:00 report reads outreach_play_ramp for every approved play and raises a ramp returned to its start
-- (over_in_a_row of 2 or more) to Lawal (src/lib/admin/morning-report.ts).
--
-- REVERSAL. supabase/rollback/20261205200001_outreach_ramp_last_safe_level_ROLLBACK.sql restores the earlier cap and the
-- pause trigger exactly as 20261028213001 wrote them. Reversal condition: a day over either line whose next day's cap is
-- not the last safe level, or a ramp two days over that is not back at its start, on TEST or production.
-- ============================================================================

begin;

-- One day's judgement against the order's two lines; null when the day is under both. Pure.
create or replace function public.outreach_ramp_over(p_sends bigint, p_hard bigint, p_complained bigint)
returns text
language sql
immutable
set search_path = pg_temp
as $over$
  select case
    when p_sends > 0 and p_hard * 100 >= p_sends * 2
      then format('hard bounces %s of %s sends, not under 2 percent', p_hard, p_sends)
    when p_sends > 0 and p_complained * 1000 >= p_sends
      then format('complaints %s of %s sends, not under 0.1 percent', p_complained, p_sends)
  end
$over$;

-- The walk itself, over a play's sending days in date order (parallel arrays, one entry a day): today's cap, the last
-- safe level, the level before today's judgement, how many completed sending days in a row were over a line, and today's
-- crossing so far, if any. Pure, so its proof drives it with literal days (scripts/verify/outreach-ramp-proof.sql).
create or replace function public.outreach_ramp_walk(
  p_start integer, p_step integer, p_max integer, p_today date,
  p_days date[], p_sends bigint[], p_hard bigint[], p_complained bigint[])
returns table (cap_today integer, last_safe integer, level integer, over_in_a_row integer, today_over text)
language plpgsql
immutable
set search_path = public, pg_temp
as $walk$
declare
  i integer;
  v_level integer := least(p_max, p_start);
  v_safe integer := least(p_max, p_start);
  v_streak integer := 0;
  v_over text;
begin
  for i in 1 .. coalesce(array_length(p_days, 1), 0) loop
    v_over := public.outreach_ramp_over(p_sends[i], p_hard[i], p_complained[i]);
    if p_days[i] >= p_today then
      -- Today, judged on its sends so far: crossing a line brings today's cap down to the last safe level.
      if v_over is not null then
        return query select least(v_level, v_safe), v_safe, v_level, v_streak, v_over;
        return;
      end if;
      exit;
    end if;
    if v_over is null then
      v_safe := v_level;
      v_level := least(p_max, v_level + p_step);
      v_streak := 0;
    else
      v_streak := v_streak + 1;
      if v_streak >= 2 then
        v_level := least(p_max, p_start);
        v_safe := v_level;
      else
        v_level := v_safe;
      end if;
    end if;
  end loop;
  return query select v_level, v_safe, v_level, v_streak, null::text;
end;
$walk$;

-- The ramp of one play: its sending days read (a touch counted once, whatever number of events it drew) and walked.
create or replace function public.outreach_play_ramp(p_play uuid)
returns table (cap_today integer, last_safe integer, level integer, over_in_a_row integer, today_over text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $ramp$
declare
  p public.outreach_plays;
begin
  select * into p from public.outreach_plays where id = p_play;
  if p.id is null then
    return query select 0, 0, 0, 0, null::text;
    return;
  end if;
  return query
    with d as (
      select (t.sent_at at time zone 'Australia/Melbourne')::date as day,
             count(*) as sends,
             count(*) filter (where exists (select 1 from public.outreach_delivery_events e where e.touch_id = t.id and e.kind = 'bounce_hard')) as hard,
             count(*) filter (where exists (select 1 from public.outreach_delivery_events e where e.touch_id = t.id and e.kind = 'complaint')) as complained
        from public.outreach_touches t
       where t.play_id = p_play and t.state = 'sent' and t.sent_at is not null
       group by 1
    ), a as (
      select array_agg(d.day order by d.day) as days, array_agg(d.sends order by d.day) as sends,
             array_agg(d.hard order by d.day) as hard, array_agg(d.complained order by d.day) as complained
        from d
    )
    select w.cap_today, w.last_safe, w.level, w.over_in_a_row, w.today_over
      from a cross join lateral public.outreach_ramp_walk(p.cap_start, p.cap_step, p.cap_max,
                                   (now() at time zone 'Australia/Melbourne')::date, a.days, a.sends, a.hard, a.complained) w;
end;
$ramp$;

-- Today's cap, read from the ramp; every caller (the planner, the claim that refuses a send at the cap) is unchanged.
create or replace function public.outreach_play_cap_today(p_play uuid)
returns integer
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $cap$
begin
  return coalesce((select r.cap_today from public.outreach_play_ramp(p_play) r), 0);
end;
$cap$;

-- No pause a person must lift: the ramp's fall back replaces it.
drop trigger if exists trg_outreach_delivery_event_pauses on public.outreach_delivery_events;
drop function if exists public.outreach_delivery_event_pauses();

revoke all on function public.outreach_ramp_over(bigint, bigint, bigint) from public, anon, authenticated;
revoke all on function public.outreach_ramp_walk(integer, integer, integer, date, date[], bigint[], bigint[], bigint[]) from public, anon, authenticated;
revoke all on function public.outreach_play_ramp(uuid) from public, anon, authenticated;
revoke all on function public.outreach_play_cap_today(uuid) from public, anon, authenticated;
grant execute on function public.outreach_ramp_over(bigint, bigint, bigint) to service_role;
grant execute on function public.outreach_ramp_walk(integer, integer, integer, date, date[], bigint[], bigint[], bigint[]) to service_role;
grant execute on function public.outreach_play_ramp(uuid) to service_role;
grant execute on function public.outreach_play_cap_today(uuid) to service_role;

commit;
