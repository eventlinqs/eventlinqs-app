-- ============================================================
-- 20261205130003_a_lapsed_lease_is_recovered_ROLLBACK.sql
-- ============================================================
-- Reverse of supabase/migrations/20261205130003_a_lapsed_lease_is_recovered.sql. Run ONLY if
-- the forward apply fails or must be backed out. Not a migration.
--
-- It puts back claim_ops_action as 20261205130001_the_action_ledger.sql defines it, word for
-- word: the claim no longer sets next_attempt_at nor counts a lapsed lease. With it back, an
-- action whose run was stopped after its claim is again left in 'processing' (lessons register
-- row 72), so the runner's lapsed lease branch (src/lib/ops/actions/core.ts) is reverted with it.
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

revoke all on function public.claim_ops_action(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_ops_action(uuid, integer) to service_role;
