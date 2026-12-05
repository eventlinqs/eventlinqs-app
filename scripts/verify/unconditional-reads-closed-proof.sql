-- THE PROOF FOR 20261205010001_unconditional_reads_closed.sql, as the database itself.
--
-- Run it through scripts/verify/replay-under-new-default.mjs (the migration, then this, one transaction); it ends by
-- RAISING its verdict, so TEST is left exactly as it was found. Red against an empty migration: tax_rules, the pricing
-- ladders and every flag's description stay readable, and a visitor's insert into email_subscribers is accepted.
-- Every check runs as the role a visitor or a signed in person holds, with the claims PostgREST would set.
DO $proof$
DECLARE
  v_n int;
  v_expected int;
  v_total int;
  v_out text := '';
  v_fail int := 0;
  v_role text;
BEGIN
  -- The price history a visitor should see: rows of an event a visitor may read, and of a tier a visitor may read
  -- while the tier lives. Counted as postgres from the same rules the public pages use.
  SELECT count(*) INTO v_total FROM public.ticket_price_history;
  SELECT count(*) INTO v_expected
    FROM public.ticket_price_history h
    JOIN public.events e ON e.id = h.event_id
   WHERE e.status = 'published' AND e.visibility IN ('public', 'unlisted')
     AND (h.ticket_tier_id IS NULL OR EXISTS (
           SELECT 1 FROM public.ticket_tiers t
            WHERE t.id = h.ticket_tier_id AND t.is_visible AND t.is_active));

  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    PERFORM set_config('request.jwt.claims',
      CASE WHEN v_role = 'anon' THEN '{"role":"anon"}'
           ELSE json_build_object('role', 'authenticated', 'sub', gen_random_uuid())::text END, true);

    -- U1 tax_rules: closed.
    EXECUTE format('SET LOCAL ROLE %I', v_role);
    BEGIN
      SELECT count(*) INTO v_n FROM public.tax_rules;
      v_out := v_out || ' | U1 ' || v_role || ' reads tax_rules (' || v_n || ' rows): FAIL'; v_fail := v_fail + 1;
    EXCEPTION WHEN insufficient_privilege THEN v_out := v_out || ' | U1 ' || v_role || ' cannot read tax_rules: PASS'; END;
    RESET ROLE;

    -- U2 dynamic_pricing_rules: a stranger reads none (anon by privilege, a signed in stranger by row).
    EXECUTE format('SET LOCAL ROLE %I', v_role);
    BEGIN
      SELECT count(*) INTO v_n FROM public.dynamic_pricing_rules;
      IF v_n = 0 THEN v_out := v_out || ' | U2 ' || v_role || ' reads no pricing ladder: PASS';
      ELSE v_out := v_out || ' | U2 ' || v_role || ' reads ' || v_n || ' ladder steps: FAIL'; v_fail := v_fail + 1; END IF;
    EXCEPTION WHEN insufficient_privilege THEN v_out := v_out || ' | U2 ' || v_role || ' cannot read the pricing ladders: PASS'; END;
    RESET ROLE;

    -- U3 feature_flags: whether a flag is on, yes; its description and who changed it, no.
    EXECUTE format('SET LOCAL ROLE %I', v_role);
    BEGIN
      SELECT count(*) INTO v_n FROM (SELECT flag, enabled FROM public.feature_flags) f;
      IF v_n > 0 THEN v_out := v_out || ' | U3a ' || v_role || ' reads flag and enabled (' || v_n || '): PASS';
      ELSE v_out := v_out || ' | U3a ' || v_role || ' reads no flag: FAIL (cached pages would fall to defaults)'; v_fail := v_fail + 1; END IF;
    EXCEPTION WHEN insufficient_privilege THEN v_out := v_out || ' | U3a ' || v_role || ' cannot read flag and enabled: FAIL'; v_fail := v_fail + 1; END;
    RESET ROLE;
    EXECUTE format('SET LOCAL ROLE %I', v_role);
    BEGIN
      SELECT count(*) INTO v_n FROM (SELECT description, updated_by FROM public.feature_flags) f;
      v_out := v_out || ' | U3b ' || v_role || ' reads description and updated_by: FAIL'; v_fail := v_fail + 1;
    EXCEPTION WHEN insufficient_privilege THEN v_out := v_out || ' | U3b ' || v_role || ' cannot read description or updated_by: PASS'; END;
    RESET ROLE;

    -- U4 ticket_price_history: exactly the rows of published events and their visible tiers.
    EXECUTE format('SET LOCAL ROLE %I', v_role);
    SELECT count(*) INTO v_n FROM public.ticket_price_history;
    RESET ROLE;
    IF v_n = v_expected THEN
      v_out := v_out || ' | U4 ' || v_role || ' reads ' || v_n || ' of ' || v_total || ' price history rows, exactly the public ones: PASS';
    ELSE v_out := v_out || ' | U4 ' || v_role || ' reads ' || v_n || ', expected ' || v_expected || ' of ' || v_total || ': FAIL'; v_fail := v_fail + 1; END IF;

    -- U5 email_subscribers: no write straight through the Data API, forged or not.
    EXECUTE format('SET LOCAL ROLE %I', v_role);
    BEGIN
      INSERT INTO public.email_subscribers (email, consent, source, confirmed, confirmed_at)
      VALUES ('proof-' || v_role || '-' || gen_random_uuid() || '@example.invalid', true, 'proof', true, now());
      v_out := v_out || ' | U5 ' || v_role || ' wrote a subscriber: FAIL (accepted)'; v_fail := v_fail + 1;
    EXCEPTION WHEN insufficient_privilege THEN v_out := v_out || ' | U5 ' || v_role || ' cannot write email_subscribers: PASS'; END;
    RESET ROLE;
  END LOOP;

  -- U6 the server keeps everything it had.
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  SET LOCAL ROLE service_role;
  BEGIN
    SELECT count(*) INTO v_n FROM public.tax_rules;
    SELECT count(*) INTO v_n FROM (SELECT description, updated_by FROM public.feature_flags) f;
    SELECT count(*) INTO v_n FROM public.ticket_price_history;
    IF v_n = v_total THEN v_out := v_out || ' | U6 service_role reads all ' || v_total || ' price history rows, tax rules and flag detail: PASS';
    ELSE v_out := v_out || ' | U6 service_role reads ' || v_n || ' of ' || v_total || ' price history rows: FAIL'; v_fail := v_fail + 1; END IF;
  EXCEPTION WHEN insufficient_privilege THEN v_out := v_out || ' | U6 service_role refused: FAIL'; v_fail := v_fail + 1; END;
  RESET ROLE;

  RAISE EXCEPTION 'PROOF % (% failure(s), rolled back):%',
    CASE WHEN v_fail = 0 THEN 'PASSED' ELSE 'FAILED' END, v_fail, v_out;
END
$proof$;
