-- THE ACTION LEDGER, THE PROOF (supabase/migrations/20261205130001_the_action_ledger.sql; WINDOW 5A, 30 November 2026).
--
-- Run it through scripts/verify/replay-under-new-default.mjs (Supabase's own opt-in to the new default, the tables
-- made again from the migration, then this), one transaction; it ends by RAISING its verdict, so TEST is left exactly
-- as it was found. The verdict reads PROOF PASSED or PROOF FAILED, line by line.
DO $proof$
DECLARE
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_n int;
  v_ok boolean;
  v_out text := '';
  v_fail int := 0;
  v_hash text := repeat('a', 64);
BEGIN
  SET LOCAL ROLE service_role;

  -- L1. A draft is written, and the record holds its first line.
  INSERT INTO public.ops_actions (kind, channel, category, audience, content_sha256, provider_ref)
  VALUES ('email_reply', 'email', 'official', ARRAY['someone@example.test'], v_hash, 'proof-draft-1') RETURNING id INTO v_a;
  SELECT count(*) INTO v_n FROM public.ops_action_events WHERE action_id = v_a AND from_state IS NULL AND to_state = 'draft';
  IF v_n = 1 THEN v_out := v_out || ' | L1 a draft is written and recorded: PASS';
  ELSE v_out := v_out || ' | L1 a draft is written but recorded ' || v_n || ' times: FAIL'; v_fail := v_fail + 1; END IF;

  -- L2. Scheduled without an approval: refused by the check.
  BEGIN
    UPDATE public.ops_actions SET state = 'scheduled', scheduled_for = now() WHERE id = v_a;
    v_out := v_out || ' | L2 scheduled with no approval: FAIL (accepted)'; v_fail := v_fail + 1;
  EXCEPTION WHEN check_violation THEN
    v_out := v_out || ' | L2 scheduled with no approval, refused: PASS';
  END;

  -- L3. Approved whole, then scheduled: allowed, and each change is a line of the record.
  UPDATE public.ops_actions SET state = 'awaiting_approval' WHERE id = v_a;
  UPDATE public.ops_actions SET state = 'approved', approved_by = 'Lawal Adams', approval_words = 'proof', approved_at = now(),
    approved_content_sha256 = v_hash, approved_audience_sha256 = v_hash, approved_channel = 'email', approval_scope = 'one' WHERE id = v_a;
  UPDATE public.ops_actions SET state = 'scheduled', scheduled_for = now() - interval '1 minute' WHERE id = v_a;
  SELECT count(*) INTO v_n FROM public.ops_action_events WHERE action_id = v_a;
  IF v_n = 4 THEN v_out := v_out || ' | L3 approved then scheduled, four lines of record: PASS';
  ELSE v_out := v_out || ' | L3 approved then scheduled, ' || v_n || ' lines of record: FAIL'; v_fail := v_fail + 1; END IF;

  -- L4. The claim takes a due action once; a second claim of the same action is refused.
  SELECT public.claim_ops_action(v_a, 60) INTO v_ok;
  IF v_ok THEN v_out := v_out || ' | L4a the due action is claimed: PASS';
  ELSE v_out := v_out || ' | L4a the due action is not claimed: FAIL'; v_fail := v_fail + 1; END IF;
  SELECT public.claim_ops_action(v_a, 60) INTO v_ok;
  IF NOT v_ok THEN v_out := v_out || ' | L4b a second claim is refused: PASS';
  ELSE v_out := v_out || ' | L4b a second claim is accepted: FAIL'; v_fail := v_fail + 1; END IF;

  -- L5. Sent without the provider's word: refused; with it: allowed.
  BEGIN
    UPDATE public.ops_actions SET state = 'sent' WHERE id = v_a;
    v_out := v_out || ' | L5a sent with no provider id: FAIL (accepted)'; v_fail := v_fail + 1;
  EXCEPTION WHEN check_violation THEN
    v_out := v_out || ' | L5a sent with no provider id, refused: PASS';
  END;
  UPDATE public.ops_actions SET state = 'sent', provider_message_id = '<proof@example.test>', accepted_at = now(), claimed_until = null WHERE id = v_a;
  v_out := v_out || ' | L5b sent with the provider''s id and time: PASS';

  -- L6. A sent action is final: no change of state, and its provider id is kept.
  BEGIN
    UPDATE public.ops_actions SET state = 'scheduled' WHERE id = v_a;
    v_out := v_out || ' | L6a sent back to scheduled: FAIL (accepted)'; v_fail := v_fail + 1;
  EXCEPTION WHEN check_violation THEN
    v_out := v_out || ' | L6a sent back to scheduled, refused: PASS';
  END;
  BEGIN
    UPDATE public.ops_actions SET provider_message_id = '<other@example.test>' WHERE id = v_a;
    v_out := v_out || ' | L6b a sent action''s provider id changed: FAIL (accepted)'; v_fail := v_fail + 1;
  EXCEPTION WHEN check_violation THEN
    v_out := v_out || ' | L6b a sent action''s provider id kept: PASS';
  END;

  -- L7. One action per thing: the same kind and provider handle twice is refused.
  BEGIN
    INSERT INTO public.ops_actions (kind, channel, category, audience, content_sha256, provider_ref)
    VALUES ('email_reply', 'email', 'official', ARRAY['someone@example.test'], v_hash, 'proof-draft-1');
    v_out := v_out || ' | L7 a second action for one draft: FAIL (accepted)'; v_fail := v_fail + 1;
  EXCEPTION WHEN unique_violation THEN
    v_out := v_out || ' | L7 a second action for one draft, refused: PASS';
  END;

  -- L8. A retry is a line of the record, and a scheduled action not yet due is not claimed.
  INSERT INTO public.ops_actions (kind, channel, category, audience, content_sha256, provider_ref, state, approved_by, approval_words, approved_at,
    approved_content_sha256, approved_audience_sha256, approved_channel, approval_scope, scheduled_for)
  VALUES ('social_post', 'instagram', 'social', ARRAY['@eventlinqs'], v_hash, 'proof-piece-1', 'scheduled', 'Lawal Adams', 'proof', now(),
    v_hash, v_hash, 'instagram', 'one', now() + interval '1 hour') RETURNING id INTO v_b;
  SELECT public.claim_ops_action(v_b, 60) INTO v_ok;
  IF NOT v_ok THEN v_out := v_out || ' | L8a not yet due, not claimed: PASS';
  ELSE v_out := v_out || ' | L8a not yet due, claimed: FAIL'; v_fail := v_fail + 1; END IF;
  RESET ROLE;
  UPDATE public.ops_actions SET scheduled_for = now() - interval '1 minute' WHERE id = v_b;
  SET LOCAL ROLE service_role;
  PERFORM public.claim_ops_action(v_b, 60);
  UPDATE public.ops_actions SET attempts = 1, next_attempt_at = now() + interval '1 minute', reason = '503', claimed_until = null WHERE id = v_b;
  SELECT count(*) INTO v_n FROM public.ops_action_events WHERE action_id = v_b AND note = '503';
  IF v_n = 1 THEN v_out := v_out || ' | L8b a retry is a line of the record: PASS';
  ELSE v_out := v_out || ' | L8b a retry recorded ' || v_n || ' times: FAIL'; v_fail := v_fail + 1; END IF;
  RESET ROLE;

  -- L9. Nobody but the service role reaches the ledger.
  SET LOCAL ROLE anon;
  BEGIN
    SELECT count(*) INTO v_n FROM public.ops_actions;
    v_out := v_out || ' | L9a anon reads the ledger: FAIL'; v_fail := v_fail + 1;
  EXCEPTION WHEN insufficient_privilege THEN
    v_out := v_out || ' | L9a anon is refused: PASS';
  END;
  RESET ROLE;
  SET LOCAL ROLE authenticated;
  BEGIN
    SELECT count(*) INTO v_n FROM public.ops_action_events;
    v_out := v_out || ' | L9b a signed in user reads the record: FAIL'; v_fail := v_fail + 1;
  EXCEPTION WHEN insufficient_privilege THEN
    v_out := v_out || ' | L9b a signed in user is refused: PASS';
  END;
  BEGIN
    PERFORM public.claim_ops_action(v_b, 60);
    v_out := v_out || ' | L9c a signed in user claims an action: FAIL'; v_fail := v_fail + 1;
  EXCEPTION WHEN insufficient_privilege THEN
    v_out := v_out || ' | L9c a signed in user cannot claim: PASS';
  END;
  RESET ROLE;

  -- L10. The pause switch exists and is off.
  SELECT count(*) INTO v_n FROM public.feature_flags WHERE flag = 'ops_actions_paused' AND enabled = false;
  IF v_n = 1 THEN v_out := v_out || ' | L10 ops_actions_paused exists, off: PASS';
  ELSE v_out := v_out || ' | L10 ops_actions_paused missing or on: FAIL'; v_fail := v_fail + 1; END IF;

  -- L11. A run stopped after its claim (20261205130003; lessons register row 72). The claim makes its lease's end the
  -- next attempt; while the lease holds no run takes it; once the lease lapses (moved into the past here as the table's
  -- owner, since now() is fixed inside one transaction) the next claim takes it over and counts the stopped run as an
  -- attempt; at ten attempts no claim is made, inside the column's own check.
  SET LOCAL ROLE service_role;
  INSERT INTO public.ops_actions (kind, channel, category, audience, content_sha256, provider_ref, state, approved_by, approval_words, approved_at,
    approved_content_sha256, approved_audience_sha256, approved_channel, approval_scope, scheduled_for)
  VALUES ('social_post', 'instagram', 'social', ARRAY['@eventlinqs'], v_hash, 'proof-piece-11', 'scheduled', 'Lawal Adams', 'proof', now(),
    v_hash, v_hash, 'instagram', 'one', now() - interval '1 minute') RETURNING id INTO v_c;
  SELECT public.claim_ops_action(v_c, 60) INTO v_ok;
  SELECT count(*) INTO v_n FROM public.ops_actions
   WHERE id = v_c AND state = 'processing' AND claimed_until > now() AND next_attempt_at = claimed_until AND attempts = 0;
  IF v_ok AND v_n = 1 THEN v_out := v_out || ' | L11a a claim makes its lease''s end the next attempt: PASS';
  ELSE v_out := v_out || ' | L11a a claim leaves no next attempt at its lease''s end: FAIL'; v_fail := v_fail + 1; END IF;
  SELECT public.claim_ops_action(v_c, 60) INTO v_ok;
  IF NOT v_ok THEN v_out := v_out || ' | L11b while the lease holds no run takes it: PASS';
  ELSE v_out := v_out || ' | L11b taken while its lease holds: FAIL'; v_fail := v_fail + 1; END IF;
  RESET ROLE;
  UPDATE public.ops_actions SET claimed_until = now() - interval '1 second', next_attempt_at = now() - interval '1 second' WHERE id = v_c;
  SET LOCAL ROLE service_role;
  SELECT public.claim_ops_action(v_c, 60) INTO v_ok;
  SELECT attempts INTO v_n FROM public.ops_actions WHERE id = v_c;
  IF v_ok AND v_n = 1 THEN v_out := v_out || ' | L11c a lapsed lease is taken over and counted as an attempt: PASS';
  ELSE v_out := v_out || ' | L11c a lapsed lease: claimed ' || v_ok || ', attempts ' || v_n || ': FAIL'; v_fail := v_fail + 1; END IF;
  RESET ROLE;
  UPDATE public.ops_actions SET attempts = 10, claimed_until = now() - interval '1 second', next_attempt_at = now() - interval '1 second' WHERE id = v_c;
  SET LOCAL ROLE service_role;
  BEGIN
    SELECT public.claim_ops_action(v_c, 60) INTO v_ok;
    IF NOT v_ok THEN v_out := v_out || ' | L11d at ten attempts no claim: PASS';
    ELSE v_out := v_out || ' | L11d claimed at ten attempts: FAIL'; v_fail := v_fail + 1; END IF;
  EXCEPTION WHEN check_violation THEN
    v_out := v_out || ' | L11d at ten attempts the claim raised the column''s check: FAIL'; v_fail := v_fail + 1;
  END;
  RESET ROLE;

  RAISE EXCEPTION 'PROOF % (% failure(s), rolled back):%',
    CASE WHEN v_fail = 0 THEN 'PASSED' ELSE 'FAILED' END, v_fail, v_out;
END
$proof$;
