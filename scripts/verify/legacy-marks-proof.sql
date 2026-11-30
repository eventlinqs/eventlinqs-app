-- THE LEGACY PROSPECT MARKS, THE PROOF (supabase/migrations/20261130233001_the_legacy_prospect_marks.sql; WINDOW 5A,
-- 30 November 2026; Lawal's directive of 21:49).
--
-- Run it through scripts/verify/replay-under-new-default.mjs (Supabase's own opt-in to the new default, the table made
-- again from the migration, then this), one transaction; it ends by RAISING its verdict, so TEST is left exactly as it
-- was found. The verdict reads PROOF PASSED or PROOF FAILED, line by line.
DO $proof$
DECLARE
  v_uid uuid;
  v_a uuid;
  v_b uuid;
  v_ca uuid;
  v_cb uuid;
  v_n int;
  v_m int;
  v_why text;
  v_out text := '';
  v_fail int := 0;
BEGIN
  -- M1. Every organiser that existed at the closure carries one mark, and only those.
  SELECT count(*) INTO v_n FROM public.organisers WHERE created_at < timestamptz '2026-11-30 10:49:00+00';
  SELECT count(*) INTO v_m FROM public.outreach_legacy_marks;
  IF v_n = v_m THEN v_out := v_out || ' | M1 one mark per organiser at the closure (' || v_m || '): PASS';
  ELSE v_out := v_out || ' | M1 ' || v_m || ' marks for ' || v_n || ' organisers: FAIL'; v_fail := v_fail + 1; END IF;

  -- Two proof organisers, each with a contact that has a recorded basis; only A carries a mark.
  SELECT id INTO v_uid FROM auth.users ORDER BY created_at LIMIT 1;
  INSERT INTO public.organisers (name, created_by) VALUES ('Proof organiser A, legacy marks', v_uid) RETURNING id INTO v_a;
  INSERT INTO public.organisers (name, created_by) VALUES ('Proof organiser B, legacy marks', v_uid) RETURNING id INTO v_b;
  INSERT INTO public.organiser_contacts (organiser_id, role, channel, address, basis, published_on_url, seen_on, relevance, basis_recorded_by, basis_recorded_at, created_by)
  VALUES (v_a, 'Organiser', 'email', 'proof-a@legacy-marks.example', 'conspicuous_publication', 'https://legacy-marks.example/a', current_date, 'the proof of the legacy marks', v_uid, now(), v_uid)
  RETURNING id INTO v_ca;
  INSERT INTO public.organiser_contacts (organiser_id, role, channel, address, basis, published_on_url, seen_on, relevance, basis_recorded_by, basis_recorded_at, created_by)
  VALUES (v_b, 'Organiser', 'email', 'proof-b@legacy-marks.example', 'conspicuous_publication', 'https://legacy-marks.example/b', current_date, 'the proof of the legacy marks', v_uid, now(), v_uid)
  RETURNING id INTO v_cb;

  SET LOCAL ROLE service_role;
  INSERT INTO public.outreach_legacy_marks (organiser_id, reason) VALUES (v_a, 'the proof: organiser A is a historical prospect');
  RESET ROLE;

  -- M2. A marked organiser's contact is refused the cadence purpose, with the closure as the reason.
  v_why := public.outreach_contact_refusal_for(v_ca, 'cadence', null);
  IF v_why LIKE 'a historical prospect of the closed campaign%' THEN v_out := v_out || ' | M2 a marked prospect is refused new marketing: PASS';
  ELSE v_out := v_out || ' | M2 a marked prospect answered ' || coalesce(v_why, 'null') || ': FAIL'; v_fail := v_fail + 1; END IF;

  -- M3. An organiser with no mark (found after the closure) is judged as before: no refusal.
  v_why := public.outreach_contact_refusal_for(v_cb, 'cadence', null);
  IF v_why IS NULL THEN v_out := v_out || ' | M3 an unmarked prospect is not refused: PASS';
  ELSE v_out := v_out || ' | M3 an unmarked prospect answered ' || v_why || ': FAIL'; v_fail := v_fail + 1; END IF;

  -- M4. The mark never touches the reply purpose: a reply is judged by its own rule only.
  v_why := public.outreach_contact_refusal_for(v_ca, 'reply', null);
  IF v_why IS NOT NULL AND v_why NOT LIKE '%historical prospect%' THEN v_out := v_out || ' | M4 a reply is judged by its own rule, not the mark: PASS';
  ELSE v_out := v_out || ' | M4 a reply answered ' || coalesce(v_why, 'null') || ': FAIL'; v_fail := v_fail + 1; END IF;

  -- M5. A mark is never deleted: refused for service_role (no grant) and for the owner (the trigger).
  BEGIN
    SET LOCAL ROLE service_role;
    DELETE FROM public.outreach_legacy_marks WHERE organiser_id = v_a;
    RESET ROLE;
    v_out := v_out || ' | M5a service_role deleted a mark: FAIL'; v_fail := v_fail + 1;
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    v_out := v_out || ' | M5a service_role cannot delete a mark: PASS';
  END;
  BEGIN
    DELETE FROM public.outreach_legacy_marks WHERE organiser_id = v_a;
    v_out := v_out || ' | M5b the owner deleted a mark: FAIL'; v_fail := v_fail + 1;
  EXCEPTION WHEN insufficient_privilege THEN
    v_out := v_out || ' | M5b the trigger refuses the owner''s delete: PASS';
  END;

  SET LOCAL ROLE service_role;
  -- M6. A mark keeps its reason.
  BEGIN
    UPDATE public.outreach_legacy_marks SET reason = 'changed' WHERE organiser_id = v_a;
    v_out := v_out || ' | M6 a mark''s reason changed: FAIL'; v_fail := v_fail + 1;
  EXCEPTION WHEN insufficient_privilege THEN
    v_out := v_out || ' | M6 a mark keeps its reason: PASS';
  END;
  -- M7. A lift without its basis in the recorded form is refused.
  BEGIN
    UPDATE public.outreach_legacy_marks SET lifted_at = now(), lifted_basis = 'because', lifted_by = 'proof' WHERE organiser_id = v_a;
    v_out := v_out || ' | M7 a lift with no basis accepted: FAIL'; v_fail := v_fail + 1;
  EXCEPTION WHEN check_violation THEN
    v_out := v_out || ' | M7 a lift with no basis, refused: PASS';
  END;
  -- M8. A lift with its basis is written, and the prospect is judged as before.
  UPDATE public.outreach_legacy_marks SET lifted_at = now(), lifted_basis = 'opt_in: the proof organiser opted in to the new campaign', lifted_by = 'the proof' WHERE organiser_id = v_a;
  RESET ROLE;
  v_why := public.outreach_contact_refusal_for(v_ca, 'cadence', null);
  IF v_why IS NULL THEN v_out := v_out || ' | M8 a lifted mark no longer refuses: PASS';
  ELSE v_out := v_out || ' | M8 a lifted mark still answered ' || v_why || ': FAIL'; v_fail := v_fail + 1; END IF;
  -- M9. A lift is final.
  BEGIN
    SET LOCAL ROLE service_role;
    UPDATE public.outreach_legacy_marks SET lifted_at = null, lifted_basis = null, lifted_by = null WHERE organiser_id = v_a;
    RESET ROLE;
    v_out := v_out || ' | M9 a lift was undone: FAIL'; v_fail := v_fail + 1;
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    v_out := v_out || ' | M9 a lift is final: PASS';
  END;

  -- M10. Nobody but the service role reaches the marks.
  BEGIN
    SET LOCAL ROLE anon;
    SELECT count(*) INTO v_n FROM public.outreach_legacy_marks;
    RESET ROLE;
    v_out := v_out || ' | M10a anon read the marks: FAIL'; v_fail := v_fail + 1;
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    v_out := v_out || ' | M10a anon is refused: PASS';
  END;
  BEGIN
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO v_n FROM public.outreach_legacy_marks;
    RESET ROLE;
    v_out := v_out || ' | M10b a signed in user read the marks: FAIL'; v_fail := v_fail + 1;
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    v_out := v_out || ' | M10b a signed in user is refused: PASS';
  END;

  IF v_fail = 0 THEN
    RAISE EXCEPTION 'PROOF PASSED, 0 failure(s)%', v_out;
  ELSE
    RAISE EXCEPTION 'PROOF FAILED, % failure(s)%', v_fail, v_out;
  END IF;
END
$proof$;
