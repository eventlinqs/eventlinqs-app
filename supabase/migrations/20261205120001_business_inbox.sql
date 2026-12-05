-- ============================================================================
-- THE BUSINESS INBOX: every received message classed, its deadline, and the
-- founder's notices, 5 December 2026
--
-- Lawal's master order, section 9 (5 December 2026, 12:26): "Every inbound
-- message is read and classed ... Anything with a deadline or an account at
-- stake becomes a task with its due time and owner ... What only Lawal can do
-- goes to him at once through the existing notification channel ... and again
-- before the deadline if still open ... a missed deadline raises an exception."
-- The incident (lessons register row 49): TikTok for Business wrote to hello@
-- on 4 December at 21:18 Melbourne with a code valid for 48 hours; the inbox
-- run kept it on this table as unmatched and nothing else happened.
--
-- outreach_message_mailboxes already keeps every received message the inbox
-- run reads (src/lib/outreach/replies.ts). Its row now carries the message's
-- class (src/lib/comms/business-mail.ts), its deadline, the step, the link to
-- the message in Outlook on the web, and the three founder notices, each
-- claimed on the row before it is sent so no run sends one twice; a person
-- marks it handled. growth_tasks gains the due TIME beside its due date.
--
-- Additive only: new nullable columns, no default rewrite, no existing row
-- changed. service_role keeps select and insert on the table and is granted
-- update on the new columns alone (a message's identity stays as written);
-- anon and authenticated nothing, as before.
-- ROLLBACK: supabase/rollback/20261205120001_business_inbox_ROLLBACK.sql
-- ============================================================================

alter table public.outreach_message_mailboxes
  add column if not exists inbox_class text check (
    inbox_class is null or inbox_class in (
      'account_action', 'unrequested', 'legal', 'customer', 'organiser_or_partner', 'enquiry',
      'supplier', 'platform_notice', 'own_system', 'suspicious', 'noise'
    )
  ),
  add column if not exists inbox_from text check (inbox_from is null or length(btrim(inbox_from)) between 2 and 80),
  add column if not exists inbox_why text check (inbox_why is null or length(btrim(inbox_why)) between 2 and 300),
  add column if not exists deadline_at timestamptz,
  add column if not exists deadline_stated boolean,
  add column if not exists only_lawal boolean,
  add column if not exists step text check (step is null or length(btrim(step)) between 2 and 500),
  add column if not exists sender_verified boolean,
  add column if not exists web_link text check (
    web_link is null or (length(web_link) <= 2000 and web_link ~ '^https://outlook\.(office365|office|live)\.com/')
  ),
  add column if not exists classed_at timestamptz,
  add column if not exists founder_told_at timestamptz,
  add column if not exists founder_reminded_at timestamptz,
  add column if not exists founder_missed_at timestamptz,
  add column if not exists handled_at timestamptz,
  add column if not exists handled_by uuid references auth.users (id) on delete set null;

grant update (
  inbox_class, inbox_from, inbox_why, deadline_at, deadline_stated, only_lawal, step, sender_verified, web_link,
  classed_at, founder_told_at, founder_reminded_at, founder_missed_at, handled_at, handled_by
) on public.outreach_message_mailboxes to service_role;

-- What waits for a person, soonest deadline first (the admin, the 08:00 report and the notice run read it).
create index if not exists outreach_message_mailboxes_open_deadline
  on public.outreach_message_mailboxes (deadline_at)
  where handled_at is null and inbox_class is not null;

comment on column public.outreach_message_mailboxes.inbox_class is 'The class of a received message no contact of ours wrote (src/lib/comms/business-mail.ts; master order section 9, 5 December 2026).';
comment on column public.outreach_message_mailboxes.deadline_at is 'The deadline the message states, else its class''s approved answer time (COMMUNICATION-RESPONSE-TIMES-25NOV.md).';
comment on column public.outreach_message_mailboxes.only_lawal is 'Only Lawal can do it: a sign in, a verification code, a payment, accepting terms, a legal answer.';
comment on column public.outreach_message_mailboxes.founder_told_at is 'The first notice to Lawal, claimed before it is sent; founder_reminded_at and founder_missed_at likewise.';
comment on column public.outreach_message_mailboxes.handled_at is 'When a person marked it handled in /admin/accounts; nothing more is sent about it.';

alter table public.growth_tasks add column if not exists due_at timestamptz;
comment on column public.growth_tasks.due_at is 'The due time, when the item states one (a business mail deadline); due_on stays its Melbourne date.';

-- OUR OWN RECORD OF REQUESTS TO PLATFORMS (master order section 9 amendment,
-- 12:39 of 5 December 2026, on Lawal's 12:31: "Before any verification code,
-- sign in alert, password reset or account confirmation is shown to Lawal, the
-- engine matches it against its own record of who requested it ... Matched: a
-- task with its deadline ... Unmatched: reported to Lawal at once as
-- UNREQUESTED ... Never presented as a task."). A person, or a window acting
-- for EventLinqs, writes a row in /admin/accounts before asking a platform for
-- a code, a sign in or a reset; the inbox run reads the last day's rows. Append
-- only: rows are never updated or deleted, so the record stays the record.
-- Server only: row level security on with no policy; service_role select and
-- insert; anon and authenticated nothing.
create table if not exists public.platform_requests (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (length(btrim(platform)) between 2 and 40),
  what text not null check (what in ('code', 'sign_in', 'reset', 'confirmation')),
  requested_at timestamptz not null default now(),
  requested_by uuid references auth.users (id) on delete set null,
  note text check (note is null or length(btrim(note)) between 2 and 300)
);

alter table public.platform_requests enable row level security;
revoke all on public.platform_requests from anon, authenticated, service_role;
grant select, insert on public.platform_requests to service_role;

create index if not exists platform_requests_recent on public.platform_requests (platform, requested_at desc);

comment on table public.platform_requests is 'Our own record of requests to platforms for a code, a sign in, a reset or a confirmation; the business inbox matches their messages against it (src/lib/comms/business-mail.ts).';
