-- RESEND'S DELIVERY WEBHOOK, ITS REGISTRATION KEPT BY PRODUCTION (WINDOW 5A, 30 November 2026; the readiness gate,
-- area 15: C:\dev\EVIDENCE\EL-30NOV\EL-READINESS-GATE-30NOV.md).
--
-- Why: on 30 November 2026 at 23:45:07 production's /api/webhooks/resend answered 503 "not configured": the signing
-- secret was never set and the webhook never registered, so email_delivery_events held 0 rows ever and no bounce or
-- complaint had ever reached suppression. Production holds the Resend key but no Vercel token, so it cannot store the
-- secret as an environment variable; it registers the webhook itself (src/lib/email/resend-webhook-registration.ts,
-- run by the daily heartbeat) and keeps the registration here. The route verifies with RESEND_WEBHOOK_SECRET when set
-- and with this row otherwise.
--
-- One row (id is always true). Granted to service_role only, select, insert and update (the 21 October 2026 grant
-- rule); no role may delete it. Row level security is on with no policy, so no signed in or anonymous caller reaches it.
-- Additive. Reversal: unset nothing; drop the table only after the route stops reading it.

create table if not exists public.resend_webhook_registrations (
  id boolean primary key default true check (id),
  webhook_id text not null check (length(btrim(webhook_id)) > 0),
  endpoint text not null check (endpoint ~ '^https://'),
  signing_secret text not null check (length(signing_secret) >= 10),
  registered_at timestamptz not null default now()
);

comment on table public.resend_webhook_registrations is
  'The one Resend delivery webhook production registered for itself, with its signing secret; read by POST /api/webhooks/resend when RESEND_WEBHOOK_SECRET is unset. service_role only; never returned by any route.';

alter table public.resend_webhook_registrations enable row level security;
revoke all on public.resend_webhook_registrations from public, anon, authenticated, service_role;
grant select, insert, update on public.resend_webhook_registrations to service_role;
