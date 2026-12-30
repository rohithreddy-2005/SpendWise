CREATE OR REPLACE FUNCTION public.record_recurring_rule(
  p_rule_id uuid,
  p_due_date date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rule public.recurring_rules%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_due date;
  v_occurred date;
  v_next date;
  v_tx_id uuid;
  v_req_id text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_rule FROM public.recurring_rules WHERE id = p_rule_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recurring rule not found.' USING ERRCODE = '42501';
  END IF;
  IF v_rule.status <> 'active' THEN
    RAISE EXCEPTION 'Resume this recurring rule before recording it.' USING ERRCODE = '22023';
  END IF;
  v_due := COALESCE(p_due_date, v_rule.next_due_date);
  IF v_due < v_rule.start_date OR (v_rule.end_date IS NOT NULL AND v_due > v_rule.end_date) THEN
    RAISE EXCEPTION 'Due date is outside this rule''s schedule.' USING ERRCODE = '22023';
  END IF;
  v_occurred := LEAST(v_due, v_today);
  v_req_id := 'recurring:' || v_rule.id::text || ':' || v_due::text;
  v_tx_id := public.record_ledger_transaction(
    v_rule.tx_type,
    v_rule.amount_paise,
    v_occurred,
    v_rule.title,
    v_rule.account_id,
    v_rule.to_account_id,
    v_rule.expense_category_id,
    v_rule.income_source_id,
    NULL,
    NULL,
    v_rule.note,
    v_req_id,
    jsonb_build_object('recurring_rule_id', v_rule.id::text, 'due_date', v_due::text)
  );
  IF v_due = v_rule.next_due_date THEN
    v_next := app_private.advance_recurring_date(v_rule.next_due_date, v_rule.frequency, v_rule.interval_count, v_rule.day_of_month);
    UPDATE public.recurring_rules
    SET next_due_date = v_next,
        last_recorded_on = v_occurred,
        status = CASE WHEN v_rule.end_date IS NOT NULL AND v_next > v_rule.end_date THEN 'completed' ELSE 'active' END
    WHERE id = v_rule.id;
  END IF;
  RETURN v_tx_id;
END $$;

REVOKE ALL ON FUNCTION public.record_recurring_rule(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_recurring_rule(uuid, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.skip_recurring_rule(p_rule_id uuid)
RETURNS date
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rule public.recurring_rules%ROWTYPE;
  v_next date;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_rule FROM public.recurring_rules WHERE id = p_rule_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recurring rule not found.' USING ERRCODE = '42501';
  END IF;
  IF v_rule.status <> 'active' THEN
    RAISE EXCEPTION 'Only active recurring rules can be skipped.' USING ERRCODE = '22023';
  END IF;
  v_next := app_private.advance_recurring_date(v_rule.next_due_date, v_rule.frequency, v_rule.interval_count, v_rule.day_of_month);
  UPDATE public.recurring_rules
  SET next_due_date = v_next,
      status = CASE WHEN v_rule.end_date IS NOT NULL AND v_next > v_rule.end_date THEN 'completed' ELSE 'active' END
  WHERE id = v_rule.id;
  RETURN v_next;
END $$;

REVOKE ALL ON FUNCTION public.skip_recurring_rule(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.skip_recurring_rule(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.process_due_auto_recurring()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_rec record;
  v_per_rule int;
  v_total int := 0;
  v_curr record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  FOR v_rec IN
    SELECT r.id
    FROM public.recurring_rules r
    JOIN public.financial_accounts a ON a.id = r.account_id AND a.status = 'active'
    LEFT JOIN public.financial_accounts da ON da.id = r.to_account_id
    WHERE r.user_id = v_uid
      AND r.status = 'active'
      AND r.auto_record = true
      AND r.next_due_date <= v_today
      AND (r.to_account_id IS NULL OR da.status = 'active')
    ORDER BY r.next_due_date ASC
    FOR UPDATE OF r
  LOOP
    v_per_rule := 0;
    LOOP
      EXIT WHEN v_per_rule >= 12 OR v_total >= 50;
      SELECT status, next_due_date INTO v_curr FROM public.recurring_rules WHERE id = v_rec.id AND user_id = v_uid;
      EXIT WHEN v_curr.status <> 'active' OR v_curr.next_due_date > v_today;
      PERFORM public.record_recurring_rule(v_rec.id, v_curr.next_due_date);
      v_per_rule := v_per_rule + 1;
      v_total := v_total + 1;
    END LOOP;
  END LOOP;
  RETURN v_total;
END $$;

REVOKE ALL ON FUNCTION public.process_due_auto_recurring() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_due_auto_recurring() TO authenticated;
