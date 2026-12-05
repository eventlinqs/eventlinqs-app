-- THE LEGACY PROSPECT MARKS (WINDOW 5A, 30 November 2026; the PM's 21:56 point 1; MASTER-QUEUE amendment 21:55 point 6).
--
-- Lawal, 30 November 2026, 21:49 (C:\dev\START-16OCT\FOUNDER-DIRECTIVE-RESET-AND-RELEASE-30NOV-2149.md): "The previous
-- acquisition campaign is closed." "Suppress historical prospects from new marketing campaigns unless they
-- independently opt into the new campaign or there is another valid, documented basis for contacting them." "Do not
-- delete historical data indiscriminately."
--
-- WHY A TABLE OF ITS OWN. suppression_events is the person's own unsubscribe ledger (scope all_marketing is an
-- unsubscribe), and organisers.acquisition_state 'suppressed' is derived only from a stop, a bounce or an unsubscribe.
-- Writing either for a business decision would misstate what the person did. This is the business's own mark, beside
-- them, never instead of them.
--
-- WHAT IT DOES. One mark for every organiser that existed when the campaign closed (21:49 Melbourne, 10:49 UTC; 238 on
-- production, read 23:23). While its mark stands, outreach_contact_refusal_for refuses the cadence purpose (every
-- acquisition letter and follow up, judged again at the moment a touch is queued or sent by the lawful touch trigger,
-- and by the action ledger's send time check) for every contact of that organiser. A reply to someone who wrote to us,
-- a partner message after their yes, and every transactional or service message are untouched. A mark is lifted only
-- with its basis, an opt in to the new campaign or another documented basis, and a lifted mark stays as the record.
-- Marks are never deleted: no role is granted delete or truncate, and a trigger refuses delete and any change but the lift.
--
-- outreach_contact_refusal_for is changed in place from the definition in force on production (read 30 November 2026
-- 23:13), by one check at the top of its cadence branch; nothing else in it changes.
--
-- Additive: one new table, its guard, one replaced function. Reversal: the function's previous definition (production's,
-- kept in C:\dev\EVIDENCE\EL-30NOV\legacy-close\r7-refusalfor.json) put back; the marks stay as the record.

create table if not exists public.outreach_legacy_marks (
  organiser_id uuid primary key,
  marked_at timestamptz not null default now(),
  reason text not null,
  lifted_at timestamptz,
  lifted_basis text,
  lifted_by text,
  constraint outreach_legacy_marks_reason_check check (length(btrim(reason)) between 3 and 500),
  constraint outreach_legacy_marks_lift_is_whole check ((lifted_at is null) = (lifted_basis is null) and (lifted_at is null) = (lifted_by is null)),
  constraint outreach_legacy_marks_lift_basis_form check (lifted_basis is null or lifted_basis ~ '^(opt_in|documented_basis): .{10,}$'),
  constraint outreach_legacy_marks_lifted_by_check check (lifted_by is null or length(btrim(lifted_by)) between 2 and 120)
);

comment on table public.outreach_legacy_marks is
  'Lawal 30 Nov 2026 21:49: one mark per organiser that existed when the previous acquisition campaign closed. While it stands, outreach_contact_refusal_for refuses the cadence purpose for every contact of that organiser. Lifted only with its basis (opt_in: or documented_basis:), never deleted.';

create or replace function public.outreach_legacy_marks_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'refused: a legacy mark is the record and is never deleted; lift it with its basis.' using errcode = '42501';
  end if;
  if old.lifted_at is not null then
    raise exception 'refused: a lifted mark is final; a new decision is a new record.' using errcode = '42501';
  end if;
  if new.organiser_id <> old.organiser_id or new.marked_at <> old.marked_at or new.reason <> old.reason then
    raise exception 'refused: a mark keeps its organiser, its time and its reason; only its lift is written.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace trigger trg_outreach_legacy_marks_guard
  before update or delete on public.outreach_legacy_marks
  for each row execute function public.outreach_legacy_marks_guard();

alter table public.outreach_legacy_marks enable row level security;
revoke all on public.outreach_legacy_marks from public, anon, authenticated, service_role;
grant select, insert, update on public.outreach_legacy_marks to service_role;
revoke all on function public.outreach_legacy_marks_guard() from public, anon, authenticated;

insert into public.outreach_legacy_marks (organiser_id, reason)
select o.id, 'Lawal 30 Nov 2026 21:49: the previous acquisition campaign is closed; a historical prospect, suppressed from new marketing unless they opt in to the new campaign or another documented basis exists'
  from public.organisers o
 where o.created_at < timestamptz '2026-11-30 10:49:00+00'
on conflict (organiser_id) do nothing;

create or replace function public.outreach_contact_refusal_for(p_contact uuid, p_purpose text, p_template_key text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  c public.organiser_contacts;
  v_when timestamptz;
  v_reply public.outreach_replies;
  v_said_no public.outreach_replies;
  v_stop public.outreach_replies;
begin
  select * into c from public.organiser_contacts where id = p_contact;
  if c.id is null then
    return 'no such contact';
  end if;
  select min(u.created_at) into v_when
    from public.outreach_unsubscribes u
   where (c.channel = 'email' and u.email = c.address)
      or (c.hubspot_contact_id is not null and u.hubspot_contact_id = c.hubspot_contact_id);
  -- The one message that may reach a stopped address: the single confirmation that the stop or the take down is done.
  if v_when is not null and not (p_purpose = 'reply' and p_template_key in ('reply_stop', 'reply_take_down')
       and not exists (select 1 from public.outreach_touches t join public.outreach_templates tp on tp.id = t.template_id
                        where t.contact_id = p_contact and tp.key = p_template_key and t.state in ('sending', 'sent'))) then
    return format('%s asked to stop on %s', c.address, to_char(v_when at time zone 'Australia/Melbourne', 'DD Mon YYYY'));
  end if;
  -- A stop or a take down sent on ANY channel by ANY contact of this organiser ends every channel of theirs, for
  -- every purpose (V3 item 5, suppression across every campaign). The one message that may still go is the single
  -- confirmation to the contact who asked, as for an unsubscribed address above.
  select r.* into v_stop
    from public.outreach_replies r join public.organiser_contacts o on o.id = r.contact_id
   where o.organiser_id = c.organiser_id and r.outcome in ('stop', 'take_down')
   order by r.received_at asc limit 1;
  if v_stop.id is not null and not (p_contact = v_stop.contact_id and p_purpose = 'reply' and p_template_key in ('reply_stop', 'reply_take_down')
       and not exists (select 1 from public.outreach_touches t join public.outreach_templates tp on tp.id = t.template_id
                        where t.contact_id = p_contact and tp.key = p_template_key and t.state in ('sending', 'sent'))) then
    return format('the organiser asked to stop on %s (%s)', to_char(v_stop.received_at at time zone 'Australia/Melbourne', 'DD Mon YYYY'),
                  case when v_stop.contact_id = p_contact then 'this contact' else 'by another of their contacts' end);
  end if;
  select min(d.occurred_at) into v_when
    from public.outreach_delivery_events d join public.outreach_touches t on t.id = d.touch_id
   where t.contact_id = p_contact and d.kind = 'bounce_hard';
  if v_when is not null then
    return format('%s bounced on %s', c.address, to_char(v_when at time zone 'Australia/Melbourne', 'DD Mon YYYY'));
  end if;
  select r.* into v_reply from public.outreach_replies r where r.contact_id = p_contact order by r.received_at desc limit 1;
  select r.* into v_said_no
    from public.outreach_replies r join public.organiser_contacts o on o.id = r.contact_id
   where o.organiser_id = c.organiser_id and r.outcome = 'no'
   order by r.received_at desc limit 1;

  if p_purpose = 'cadence' then
    -- Lawal, 30 November 2026, 21:49: the previous acquisition campaign is closed; its historical prospects are
    -- suppressed from new marketing unless they opt in to the new campaign or another documented basis exists.
    if exists (select 1 from public.outreach_legacy_marks m
                where m.organiser_id = c.organiser_id and m.lifted_at is null) then
      return 'a historical prospect of the closed campaign (Lawal 30 Nov 2026 21:49): no new marketing without an opt in or a documented basis';
    end if;
    if c.basis = 'none' then
      return format('no lawful basis is recorded for %s', c.address);
    end if;
    if v_said_no.id is not null then
      return format('the organiser said no on %s', to_char(v_said_no.received_at at time zone 'Australia/Melbourne', 'DD Mon YYYY'));
    end if;
    if v_reply.id is not null then
      return format('%s replied on %s (%s); the cadence has stopped', c.address,
                    to_char(v_reply.received_at at time zone 'Australia/Melbourne', 'DD Mon YYYY'), v_reply.outcome);
    end if;
  elsif p_purpose = 'relationship' then
    if v_said_no.id is not null then
      return format('the organiser said no on %s', to_char(v_said_no.received_at at time zone 'Australia/Melbourne', 'DD Mon YYYY'));
    end if;
    if c.basis <> 'express_consent'
       and not exists (select 1 from public.outreach_replies r where r.contact_id = p_contact and r.outcome in ('yes', 'interested')) then
      return format('%s has not said yes; partner messages go only after their yes', c.address);
    end if;
  elsif p_purpose = 'reply' then
    if v_reply.id is null then
      return format('%s has not written to us; an answer needs something to answer', c.address);
    end if;
  else
    return format('no purpose %s', p_purpose);
  end if;
  return null;
end;
$function$;
