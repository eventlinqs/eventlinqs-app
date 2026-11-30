-- THE ACTION LEDGER (WINDOW 5A, 30 November 2026; Lawal's directive of 11:52, sections 3, 4 and 10, and his seven points
-- of 12:21 through the PM's 12:22; the design: C:\dev\EVIDENCE\EL-30NOV\EL-OPS-INVENTORY-30NOV.md section 5).
--
-- Why: the ATDW reply Lawal approved on 28 November for Monday 09:07 was not sent at 09:07, because the send lived in a
-- Claude session that needed the laptop; nothing on production knew it was due. From this migration an approved action
-- is a production row bound to its exact words, audience, channel and time, and production's own run executes it
-- (src/lib/ops/actions/core.ts runDueActions; tests/unit/ops/actions, Tests A to H).
--
-- Three tables, granted to service_role only (the 21 October 2026 grant rule): ops_actions (one row per outward action,
-- the directive's eight states), ops_action_events (one row per change of state, written by the trigger, so the audit
-- cannot be skipped), ops_standing_rules (Lawal's standing approval of a recurring kind, off until his words are written).
-- One function claims a due action for one run (a row lock, so two runs never act on one action). One feature flag,
-- ops_actions_paused, off: a pause is a switch, never voided rows (failure F1 of 30 November).
--
-- Nothing existing is changed. Reversal: drop the function, the trigger functions and the three tables, and delete the
-- one flag row (no other object depends on them).

create table if not exists public.ops_standing_rules (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('email_reply', 'partner_mail', 'outreach_follow_up', 'social_post', 'weekly_whats_on')),
  channel text not null check (channel in ('email', 'instagram', 'facebook')),
  own_account text not null check (length(btrim(own_account)) > 0),
  approved_by text not null check (length(btrim(approved_by)) > 0),
  words text not null check (length(btrim(words)) > 0),
  approved_at timestamptz not null,
  is_on boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.ops_actions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('email_reply', 'partner_mail', 'outreach_follow_up', 'social_post', 'weekly_whats_on')),
  channel text not null check (channel in ('email', 'instagram', 'facebook')),
  -- Law 55's classes: official mail waits for Monday; social, transactional and urgent notices do not.
  category text not null check (category in ('official', 'social', 'transactional', 'urgent_notice')),
  state text not null default 'draft'
    check (state in ('draft', 'awaiting_approval', 'approved', 'scheduled', 'processing', 'sent', 'failed', 'cancelled')),
  audience text[] not null check (cardinality(audience) between 1 and 50),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  -- The provider's own handle for the thing to send: a Graph draft id, a social piece and its revision.
  provider_ref text not null check (length(btrim(provider_ref)) > 0),
  contact_id uuid,
  approved_by text,
  approval_words text,
  approved_at timestamptz,
  approved_content_sha256 text check (approved_content_sha256 is null or approved_content_sha256 ~ '^[0-9a-f]{64}$'),
  approved_audience_sha256 text check (approved_audience_sha256 is null or approved_audience_sha256 ~ '^[0-9a-f]{64}$'),
  approved_channel text check (approved_channel is null or approved_channel in ('email', 'instagram', 'facebook')),
  approval_scope text check (approval_scope is null or approval_scope in ('one', 'standing')),
  standing_rule_id uuid references public.ops_standing_rules (id),
  scheduled_for timestamptz,
  -- Relevance: never executed after this moment; a missed action past it is judged, never sent late.
  not_after timestamptz,
  series_key text,
  replies_to_inbound boolean not null default false,
  important_reason text,
  attempts integer not null default 0 check (attempts between 0 and 10),
  next_attempt_at timestamptz,
  claimed_until timestamptz,
  provider_message_id text,
  accepted_at timestamptz,
  reason text,
  carries_new_claim boolean not null default false,
  assets_cleared boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ops_actions_one_per_thing unique (kind, provider_ref),
  constraint ops_actions_approval_whole check (
    (approved_at is null) = (approved_by is null)
    and (approved_at is null) = (approval_words is null)
    and (approved_at is null) = (approved_content_sha256 is null)
    and (approved_at is null) = (approved_audience_sha256 is null)
    and (approved_at is null) = (approved_channel is null)
    and (approved_at is null) = (approval_scope is null)
  ),
  constraint ops_actions_executing_is_approved check (state not in ('approved', 'scheduled', 'processing', 'sent') or approved_at is not null),
  constraint ops_actions_scheduled_has_its_time check (state <> 'scheduled' or scheduled_for is not null),
  constraint ops_actions_sent_has_the_providers_word check (state <> 'sent' or (provider_message_id is not null and accepted_at is not null))
);

create index if not exists ops_actions_due on public.ops_actions (scheduled_for) where state = 'scheduled';
create index if not exists ops_actions_retry_due on public.ops_actions (next_attempt_at) where state = 'processing';

create table if not exists public.ops_action_events (
  id bigint generated always as identity primary key,
  action_id uuid not null references public.ops_actions (id),
  at timestamptz not null default now(),
  from_state text,
  to_state text not null,
  note text not null default ''
);
create index if not exists ops_action_events_by_action on public.ops_action_events (action_id, at);

-- The allowed changes of state. sent and cancelled are final; a failed action goes on only through a new approval.
create or replace function public.ops_actions_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.state is distinct from old.state then
    if not (
      (old.state = 'draft' and new.state in ('awaiting_approval', 'approved', 'scheduled', 'cancelled'))
      or (old.state = 'awaiting_approval' and new.state in ('draft', 'approved', 'scheduled', 'cancelled'))
      or (old.state = 'approved' and new.state in ('scheduled', 'awaiting_approval', 'cancelled'))
      or (old.state = 'scheduled' and new.state in ('processing', 'awaiting_approval', 'cancelled'))
      or (old.state = 'processing' and new.state in ('sent', 'failed', 'cancelled', 'awaiting_approval', 'scheduled'))
      or (old.state = 'failed' and new.state in ('awaiting_approval', 'cancelled'))
    ) then
      raise exception 'refused: an action never goes from % to %', old.state, new.state using errcode = '23514';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.state = 'sent' and new.provider_message_id is distinct from old.provider_message_id then
    raise exception 'refused: a sent action keeps the provider''s word' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function public.ops_actions_record()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.ops_action_events (action_id, from_state, to_state, note) values (new.id, null, new.state, coalesce(new.reason, ''));
  elsif new.state is distinct from old.state or new.attempts is distinct from old.attempts or new.scheduled_for is distinct from old.scheduled_for then
    -- A change of state, a retry, or a new time (a law 55 hold, a reschedule): each is a line of the record.
    insert into public.ops_action_events (action_id, from_state, to_state, note) values (new.id, old.state, new.state, coalesce(new.reason, ''));
  end if;
  return null;
end;
$$;

drop trigger if exists ops_actions_guard on public.ops_actions;
create trigger ops_actions_guard before insert or update on public.ops_actions for each row execute function public.ops_actions_guard();
drop trigger if exists ops_actions_record on public.ops_actions;
create trigger ops_actions_record after insert or update on public.ops_actions for each row execute function public.ops_actions_record();

-- One run claims one due action: a scheduled action whose time has come, or a processing one whose retry is due and
-- whose lease has lapsed. The row lock makes the claim atomic, so two runs never act on one action.
create or replace function public.claim_ops_action(p_id uuid, p_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_n integer;
begin
  if p_id is null or p_seconds is null or p_seconds < 1 or p_seconds > 900 then
    raise exception 'refused: a claim needs an action and between 1 and 900 seconds' using errcode = '23514';
  end if;
  update public.ops_actions
     set state = 'processing', claimed_until = now() + make_interval(secs => p_seconds)
   where id = p_id
     and (
       (state = 'scheduled' and scheduled_for <= now())
       or (state = 'processing' and next_attempt_at <= now() and coalesce(claimed_until, '-infinity'::timestamptz) <= now())
     );
  get diagnostics v_n = row_count;
  return v_n = 1;
end;
$$;

alter table public.ops_standing_rules enable row level security;
alter table public.ops_actions enable row level security;
alter table public.ops_action_events enable row level security;

revoke all on public.ops_standing_rules from public, anon, authenticated, service_role;
revoke all on public.ops_actions from public, anon, authenticated, service_role;
revoke all on public.ops_action_events from public, anon, authenticated, service_role;
grant select, insert, update on public.ops_standing_rules to service_role;
grant select, insert, update on public.ops_actions to service_role;
grant select, insert on public.ops_action_events to service_role;
grant usage on sequence public.ops_action_events_id_seq to service_role;

revoke all on function public.claim_ops_action(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_ops_action(uuid, integer) to service_role;

insert into public.feature_flags (flag, enabled, description)
values ('ops_actions_paused', false,
  'The action ledger''s pause: while on, the ops actions run claims nothing; every scheduled action stays scheduled and is judged for relevance when the pause ends, never sent as a backlog. A pause is this switch, never voided rows (30 November 2026).')
on conflict (flag) do nothing;
