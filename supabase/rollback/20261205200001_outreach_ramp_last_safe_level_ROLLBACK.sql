-- ROLLBACK of 20261205200001_outreach_ramp_last_safe_level.sql: the cap and the pause trigger exactly as
-- 20261028213001_outreach_automation.sql wrote them, and the ramp's two functions removed. No row is touched.

begin;

create or replace function public.outreach_play_cap_today(p_play uuid)
returns integer
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $cap$
declare
  p public.outreach_plays;
  v_days integer;
  v_healthy boolean;
begin
  select * into p from public.outreach_plays where id = p_play;
  if p.id is null then
    return 0;
  end if;
  select count(distinct (sent_at at time zone 'Australia/Melbourne')::date) into v_days
    from public.outreach_touches
   where play_id = p_play and state = 'sent'
     and (sent_at at time zone 'Australia/Melbourne')::date < (now() at time zone 'Australia/Melbourne')::date;
  select healthy into v_healthy from public.outreach_play_health(p_play);
  if not v_healthy then
    v_days := greatest(v_days - 1, 0);
  end if;
  return least(p.cap_max, p.cap_start + p.cap_step * v_days);
end;
$cap$;

create or replace function public.outreach_delivery_event_pauses()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $pause$
declare
  v_play uuid;
  v_over text;
begin
  select play_id into v_play from public.outreach_touches where id = new.touch_id;
  if v_play is null then
    return new;
  end if;
  select over into v_over from public.outreach_play_health(v_play);
  if v_over is not null then
    update public.outreach_plays
       set state = 'paused', paused_at = now(), paused_reason = format('Paused automatically: %s.', v_over)
     where id = v_play and state = 'approved';
    update public.outreach_touches
       set state = 'void', void_reason = format('the play paused: %s', v_over)
     where play_id = v_play and state = 'queued';
  end if;
  return new;
end;
$pause$;

drop trigger if exists trg_outreach_delivery_event_pauses on public.outreach_delivery_events;
create trigger trg_outreach_delivery_event_pauses
  after insert on public.outreach_delivery_events
  for each row execute function public.outreach_delivery_event_pauses();

revoke all on function public.outreach_delivery_event_pauses() from public, anon, authenticated;
revoke all on function public.outreach_play_cap_today(uuid) from public, anon, authenticated;
grant execute on function public.outreach_play_cap_today(uuid) to service_role;

drop function if exists public.outreach_play_ramp(uuid);
drop function if exists public.outreach_ramp_walk(integer, integer, integer, date, date[], bigint[], bigint[], bigint[]);
drop function if exists public.outreach_ramp_over(bigint, bigint, bigint);

commit;
