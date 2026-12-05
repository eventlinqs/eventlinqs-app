-- A LAPSED LEASE IS RECOVERED, NEVER LEFT IN PROCESSING (EL COMPLETION, 5 December 2026; lessons register row 72; the
-- completion register's CR6.10, "Given the execution process terminates: durable work recovered").
--
-- THE FAULT, from 20261205130001_the_action_ledger.sql as it stands: claim_ops_action set only
-- "state = 'processing', claimed_until = now() + make_interval(secs => p_seconds)", and next_attempt_at has no default.
-- A run stopped between its claim and its finish (a function timeout, a kill) left the action 'processing' with
-- next_attempt_at null; the reclaim branch "next_attempt_at <= now()" and the store's due list
-- ("and(state.eq.processing,next_attempt_at.lte...)", src/lib/ops/actions/store.ts) are both false on a null, so no run
-- could ever take it again and nothing said so.
--
-- THE CORRECTION, the function in force (20261205130001) changed in place in two lines (law 14): the lease's end is the
-- action's next attempt, so a stopped run leaves it due when its lease lapses; and taking over a lapsed lease counts as
-- an attempt (every finish releases the lease, src/lib/ops/actions/store.ts rowPatch, so one still held on a
-- 'processing' action is a run that ended without recording an outcome). The runner (src/lib/ops/actions/core.ts) reads
-- the provider's record first, so what that run sent is recorded and never sent twice, and fails the action with one
-- alert once its attempts are spent; "attempts < 10" keeps the claim inside the column's own check.
--
-- Additive: one function replaced, its signature, owner and grants unchanged. Rollback:
-- supabase/rollback/20261205130003_a_lapsed_lease_is_recovered_ROLLBACK.sql. Proof on TEST:
-- scripts/verify/action-ledger-proof.sql, L11.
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
     set state = 'processing',
         claimed_until = now() + make_interval(secs => p_seconds),
         next_attempt_at = now() + make_interval(secs => p_seconds),
         attempts = attempts + case when state = 'processing' and claimed_until is not null then 1 else 0 end
   where id = p_id
     and attempts < 10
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
