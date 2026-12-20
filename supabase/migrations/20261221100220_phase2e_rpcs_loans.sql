-- H. Loans, EMIs & Personal Debts RPCs (idempotent on BOTH existing-loan and disbursal paths)
CREATE OR REPLACE FUNCTION public.create_loan_with_schedule(
  p_name text,
  p_direction text,
  p_loan_kind text,
  p_loan_category text,
  p_counterparty_name text,
  p_original_principal_paise bigint,
  p_start_date date,
  p_opening_outstanding_paise bigint DEFAULT 0,
  p_record_disbursal boolean DEFAULT false,
  p_disbursal_account_id uuid DEFAULT NULL,
  p_processing_fee_paise bigint DEFAULT 0,
  p_annual_interest_bps int DEFAULT 0,
  p_interest_type text DEFAULT 'none',
  p_payment_frequency text DEFAULT 'monthly',
  p_tenure_months int DEFAULT NULL,
  p_emi_day int DEFAULT NULL,
  p_next_due_date date DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_client_request_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req_id text := NULLIF(btrim(COALESCE(p_client_request_id, '')), '');
  v_fp text;
  v_existing_loan public.loans%ROWTYPE;
  v_acct_type public.account_type;
  v_acct_class public.account_class;
  v_opening_signed bigint;
  v_acct_id uuid;
  v_periods_per_year int;
  v_periods int;
  v_step_months int;
  v_schedule_base bigint;
  v_emi bigint := NULL;
  v_open bigint;
  v_int bigint;
  v_prin bigint;
  v_total_flat_int bigint;
  v_flat_int_per bigint;
  v_base_prin bigint;
  v_due date;
  v_i int;
  v_due_day int;
  v_cash public.financial_accounts%ROWTYPE;
  v_group_id uuid;
  v_tx_id uuid;
  v_fee_cat_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF p_direction NOT IN ('borrowed', 'lent') THEN
    RAISE EXCEPTION 'Direction must be borrowed or lent.' USING ERRCODE = '22023';
  END IF;
  IF p_loan_kind NOT IN ('emi_loan', 'personal_debt') THEN
    RAISE EXCEPTION 'Loan kind must be emi_loan or personal_debt.' USING ERRCODE = '22023';
  END IF;
  IF p_original_principal_paise IS NULL OR p_original_principal_paise <= 0 OR p_original_principal_paise > 999999999999 THEN
    RAISE EXCEPTION 'Principal must be between ₹0.01 and ₹9,99,99,99,999.99.' USING ERRCODE = '22023';
  END IF;
  IF p_opening_outstanding_paise < 0 OR p_opening_outstanding_paise > p_original_principal_paise THEN
    RAISE EXCEPTION 'Opening balance must be between 0 and original principal.' USING ERRCODE = '22023';
  END IF;
  IF p_record_disbursal AND p_opening_outstanding_paise <> 0 THEN
    RAISE EXCEPTION 'Choose either an opening outstanding balance (existing loan) OR record disbursal (new loan), not both.' USING ERRCODE = '22023';
  END IF;
  IF p_record_disbursal AND p_disbursal_account_id IS NULL THEN
    RAISE EXCEPTION 'Select a bank/cash account for loan disbursal.' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_processing_fee_paise, 0) < 0 OR (COALESCE(p_processing_fee_paise, 0) > 0 AND NOT p_record_disbursal) THEN
    RAISE EXCEPTION 'Processing fee requires a disbursal account.' USING ERRCODE = '22023';
  END IF;

  IF v_req_id IS NOT NULL THEN
    v_fp := encode(sha256(convert_to(jsonb_build_object(
      'kind', 'create_loan',
      'name', btrim(p_name),
      'direction', p_direction,
      'loan_kind', p_loan_kind,
      'loan_category', p_loan_category,
      'counterparty_name', btrim(p_counterparty_name),
      'original_principal_paise', p_original_principal_paise,
      'opening_outstanding_paise', p_opening_outstanding_paise,
      'start_date', p_start_date,
      'record_disbursal', p_record_disbursal,
      'disbursal_account_id', p_disbursal_account_id,
      'processing_fee_paise', COALESCE(p_processing_fee_paise, 0),
      'annual_interest_bps', p_annual_interest_bps,
      'interest_type', p_interest_type,
      'payment_frequency', p_payment_frequency,
      'tenure_months', p_tenure_months
    )::text, 'UTF8')), 'hex');

    SELECT * INTO v_existing_loan FROM public.loans WHERE user_id = v_uid AND client_request_id = v_req_id;
    IF FOUND THEN
      IF v_existing_loan.request_fingerprint IS DISTINCT FROM v_fp THEN
        RAISE EXCEPTION 'Idempotency key reused with different loan details.' USING ERRCODE = '22023';
      END IF;
      RETURN v_existing_loan.account_id;
    END IF;
  END IF;

  IF p_direction = 'lent' THEN
    v_acct_type := 'loan_receivable';
    v_acct_class := 'receivable';
    v_opening_signed := p_opening_outstanding_paise;
  ELSIF p_loan_kind = 'personal_debt' THEN
    v_acct_type := 'personal_debt';
    v_acct_class := 'liability';
    v_opening_signed := -p_opening_outstanding_paise;
  ELSE
    v_acct_type := 'loan_payable';
    v_acct_class := 'liability';
    v_opening_signed := -p_opening_outstanding_paise;
  END IF;

  INSERT INTO public.financial_accounts (
    user_id, name, account_type, account_class, currency,
    opening_balance_paise, opening_balance_date, institution_name, description, status
  )
  VALUES (
    v_uid, btrim(p_name), v_acct_type, v_acct_class, 'INR',
    v_opening_signed, p_start_date, btrim(p_counterparty_name),
    NULLIF(btrim(COALESCE(p_note, '')), ''), 'active'
  )
  RETURNING id INTO v_acct_id;

  IF p_loan_kind = 'emi_loan' THEN
    v_step_months := CASE WHEN p_payment_frequency = 'quarterly' THEN 3 ELSE 1 END;
    v_periods_per_year := 12 / v_step_months;
    v_periods := p_tenure_months / v_step_months;
    v_schedule_base := CASE WHEN p_opening_outstanding_paise > 0 THEN p_opening_outstanding_paise ELSE p_original_principal_paise END;
    v_emi := app_private.compute_loan_emi_paise(v_schedule_base, p_annual_interest_bps, p_interest_type, v_periods, v_periods_per_year);
  END IF;

  INSERT INTO public.loans (
    account_id, user_id, direction, loan_kind, loan_category, counterparty_name,
    original_principal_paise, opening_outstanding_paise, annual_interest_bps,
    interest_type, payment_frequency, tenure_months, start_date, emi_day,
    computed_emi_paise, next_due_date, status, client_request_id, request_fingerprint, note
  )
  VALUES (
    v_acct_id, v_uid, p_direction, p_loan_kind, p_loan_category, btrim(p_counterparty_name),
    p_original_principal_paise, p_opening_outstanding_paise, p_annual_interest_bps,
    p_interest_type, p_payment_frequency, p_tenure_months, p_start_date,
    COALESCE(p_emi_day, EXTRACT(day FROM p_start_date)::int),
    v_emi, p_next_due_date, 'active', v_req_id, v_fp, NULLIF(btrim(COALESCE(p_note, '')), '')
  );

  -- Estimated schedule only (never auto-posted!)
  IF p_loan_kind = 'emi_loan' AND v_periods > 0 AND v_schedule_base > 0 THEN
    v_due_day := COALESCE(p_emi_day, EXTRACT(day FROM p_start_date)::int);
    v_open := v_schedule_base;
    v_base_prin := v_schedule_base / v_periods;
    IF p_interest_type = 'simple_flat' THEN
      v_total_flat_int := round(
        v_schedule_base::numeric
        * (p_annual_interest_bps::numeric / 10000::numeric)
        * (v_periods::numeric / v_periods_per_year::numeric)
      )::bigint;
      v_flat_int_per := v_total_flat_int / v_periods;
    END IF;

    FOR v_i IN 1..v_periods LOOP
      EXIT WHEN v_open <= 0;
      v_due := app_private.clamp_month_day(
        EXTRACT(year FROM (date_trunc('month', p_start_date)::date + make_interval(months => v_i * v_step_months)))::int,
        EXTRACT(month FROM (date_trunc('month', p_start_date)::date + make_interval(months => v_i * v_step_months)))::int,
        v_due_day
      );

      IF p_interest_type = 'none' OR p_annual_interest_bps = 0 THEN
        v_int := 0;
        v_prin := CASE WHEN v_i = v_periods THEN v_open ELSE LEAST(v_base_prin, v_open) END;
      ELSIF p_interest_type = 'simple_flat' THEN
        v_int := CASE WHEN v_i = v_periods THEN v_total_flat_int - (v_flat_int_per * (v_periods - 1)) ELSE v_flat_int_per END;
        v_prin := CASE WHEN v_i = v_periods THEN v_open ELSE LEAST(v_base_prin, v_open) END;
      ELSE
        v_int := round(v_open::numeric * ((p_annual_interest_bps::numeric / 10000::numeric) / v_periods_per_year::numeric))::bigint;
        IF v_i = v_periods THEN
          v_prin := v_open;
        ELSE
          v_prin := LEAST(v_open, GREATEST(0::bigint, v_emi - v_int));
        END IF;
      END IF;

      INSERT INTO public.loan_installments (
        loan_account_id, user_id, installment_no, due_date,
        estimated_opening_paise, estimated_principal_paise, estimated_interest_paise,
        estimated_total_paise, estimated_closing_paise, status
      )
      VALUES (
        v_acct_id, v_uid, v_i, v_due,
        v_open, v_prin, v_int, v_prin + v_int, v_open - v_prin, 'upcoming'
      );

      v_open := v_open - v_prin;
    END LOOP;
  END IF;

  IF p_record_disbursal THEN
    SELECT * INTO v_cash FROM public.financial_accounts WHERE id = p_disbursal_account_id AND user_id = v_uid FOR UPDATE;
    IF NOT FOUND OR v_cash.status <> 'active' OR v_cash.account_class <> 'asset' THEN
      RAISE EXCEPTION 'Disbursal account must be an active bank, cash, or wallet account.' USING ERRCODE = '22023';
    END IF;
    IF p_start_date < v_cash.opening_balance_date THEN
      RAISE EXCEPTION 'Loan start date cannot precede disbursal account opening date.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.ledger_payment_groups (
      user_id, group_kind, primary_account_id, principal_paise, fee_paise,
      occurred_on, client_request_id, request_fingerprint, note
    )
    VALUES (
      v_uid, 'loan_disbursal', v_acct_id, p_original_principal_paise, COALESCE(p_processing_fee_paise, 0),
      p_start_date, v_req_id, v_fp,
      NULLIF(btrim(COALESCE(p_note, '')), '')
    )
    RETURNING id INTO v_group_id;

    v_tx_id := public.record_ledger_transaction(
      'transfer'::public.ledger_tx_type,
      p_original_principal_paise,
      p_start_date,
      CASE WHEN p_direction = 'borrowed' THEN 'Loan disbursal · ' || btrim(p_name) ELSE 'Money lent · ' || btrim(p_counterparty_name) END,
      CASE WHEN p_direction = 'borrowed' THEN v_acct_id ELSE v_cash.id END,
      CASE WHEN p_direction = 'borrowed' THEN v_cash.id ELSE v_acct_id END,
      NULL, NULL, NULL, NULL, p_note,
      CASE WHEN v_req_id IS NOT NULL THEN v_req_id || ':disbursal' ELSE NULL END,
      '{}'::jsonb
    );
    UPDATE public.ledger_transactions
    SET payment_group_id = v_group_id,
        metadata = metadata || jsonb_build_object('payment_group_id', v_group_id, 'kind', 'loan_disbursal')
    WHERE id = v_tx_id;

    IF COALESCE(p_processing_fee_paise, 0) > 0 THEN
      SELECT id INTO v_fee_cat_id FROM public.categories
      WHERE user_id IS NULL AND lower(btrim(name)) = 'interest & fees' LIMIT 1;
      v_tx_id := public.record_ledger_transaction(
        'expense'::public.ledger_tx_type,
        p_processing_fee_paise,
        p_start_date,
        'Loan processing fee · ' || btrim(p_name),
        v_cash.id, NULL, v_fee_cat_id, NULL, NULL, NULL, p_note,
        CASE WHEN v_req_id IS NOT NULL THEN v_req_id || ':fee' ELSE NULL END,
        '{}'::jsonb
      );
      UPDATE public.ledger_transactions
      SET payment_group_id = v_group_id,
          metadata = metadata || jsonb_build_object('payment_group_id', v_group_id, 'kind', 'loan_fee')
      WHERE id = v_tx_id;
    END IF;
  END IF;

  INSERT INTO public.ledger_audit_log (user_id, account_id, action, new_values)
  VALUES (
    v_uid, v_acct_id, 'created',
    jsonb_build_object('kind', p_loan_kind, 'direction', p_direction, 'principal_paise', p_original_principal_paise, 'opening_outstanding_paise', p_opening_outstanding_paise)
  );

  RETURN v_acct_id;
EXCEPTION
  WHEN unique_violation THEN
    IF v_req_id IS NOT NULL THEN
      SELECT * INTO v_existing_loan FROM public.loans WHERE user_id = v_uid AND client_request_id = v_req_id;
      IF FOUND THEN
        IF v_existing_loan.request_fingerprint IS DISTINCT FROM v_fp THEN
          RAISE EXCEPTION 'Idempotency key reused with different loan details.' USING ERRCODE = '22023';
        END IF;
        RETURN v_existing_loan.account_id;
      END IF;
    END IF;
    RAISE;
END $$;

CREATE OR REPLACE FUNCTION public.record_loan_payment(
  p_loan_account_id uuid,
  p_cash_account_id uuid,
  p_principal_paise bigint,
  p_interest_paise bigint DEFAULT 0,
  p_fee_paise bigint DEFAULT 0,
  p_occurred_on date DEFAULT NULL,
  p_installment_id uuid DEFAULT NULL,
  p_interest_category_id uuid DEFAULT NULL,
  p_interest_income_source_id uuid DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_client_request_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_date date := COALESCE(p_occurred_on, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_req_id text := NULLIF(btrim(COALESCE(p_client_request_id, '')), '');
  v_fp text;
  v_existing public.ledger_payment_groups%ROWTYPE;
  v_loan public.loans%ROWTYPE;
  v_loan_acct public.financial_accounts%ROWTYPE;
  v_cash public.financial_accounts%ROWTYPE;
  v_remaining bigint;
  v_inst public.loan_installments%ROWTYPE;
  v_cat_id uuid := p_interest_category_id;
  v_src_id uuid := p_interest_income_source_id;
  v_group_id uuid;
  v_tx_id uuid;
  v_sum_p bigint;
  v_sum_i bigint;
  v_sum_f bigint;
  v_last_paid date;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_principal_paise, 0) < 0 OR COALESCE(p_interest_paise, 0) < 0 OR COALESCE(p_fee_paise, 0) < 0 THEN
    RAISE EXCEPTION 'Payment components cannot be negative.' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_principal_paise, 0) + COALESCE(p_interest_paise, 0) + COALESCE(p_fee_paise, 0) <= 0 THEN
    RAISE EXCEPTION 'Enter at least one positive principal, interest, or fee amount.' USING ERRCODE = '22023';
  END IF;

  IF v_req_id IS NOT NULL THEN
    v_fp := encode(sha256(convert_to(jsonb_build_object(
      'kind', 'loan_payment',
      'loan_account_id', p_loan_account_id,
      'cash_account_id', p_cash_account_id,
      'principal_paise', COALESCE(p_principal_paise, 0),
      'interest_paise', COALESCE(p_interest_paise, 0),
      'fee_paise', COALESCE(p_fee_paise, 0),
      'occurred_on', v_date,
      'installment_id', p_installment_id,
      'note', NULLIF(btrim(COALESCE(p_note, '')), '')
    )::text, 'UTF8')), 'hex');
    SELECT * INTO v_existing FROM public.ledger_payment_groups WHERE user_id = v_uid AND client_request_id = v_req_id;
    IF FOUND THEN
      IF v_existing.request_fingerprint IS DISTINCT FROM v_fp THEN
        RAISE EXCEPTION 'Idempotency key reused with different loan payment details.' USING ERRCODE = '22023';
      END IF;
      RETURN v_existing.id;
    END IF;
  END IF;

  -- Deterministic UUID lock order prevents deadlocks; fresh balance read after lock prevents concurrent over-repayment
  IF p_loan_account_id < p_cash_account_id THEN
    PERFORM 1 FROM public.financial_accounts WHERE id = p_loan_account_id AND user_id = v_uid FOR UPDATE;
    PERFORM 1 FROM public.financial_accounts WHERE id = p_cash_account_id AND user_id = v_uid FOR UPDATE;
  ELSE
    PERFORM 1 FROM public.financial_accounts WHERE id = p_cash_account_id AND user_id = v_uid FOR UPDATE;
    PERFORM 1 FROM public.financial_accounts WHERE id = p_loan_account_id AND user_id = v_uid FOR UPDATE;
  END IF;

  SELECT * INTO v_loan FROM public.loans WHERE account_id = p_loan_account_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loan or debt not found.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_loan_acct FROM public.financial_accounts WHERE id = p_loan_account_id AND user_id = v_uid;
  SELECT * INTO v_cash FROM public.financial_accounts WHERE id = p_cash_account_id AND user_id = v_uid;
  IF v_loan_acct.status <> 'active' OR v_cash.id IS NULL OR v_cash.status <> 'active' OR v_cash.account_class <> 'asset' THEN
    RAISE EXCEPTION 'Both loan and cash/bank account must be active and owned by you.' USING ERRCODE = '22023';
  END IF;
  IF v_date < v_loan_acct.opening_balance_date OR v_date < v_cash.opening_balance_date THEN
    RAISE EXCEPTION 'Payment date cannot precede account opening balance date.' USING ERRCODE = '22023';
  END IF;

  SELECT current_balance_paise INTO v_remaining
  FROM public.account_balances
  WHERE id = v_loan.account_id AND user_id = v_uid;
  v_remaining := CASE WHEN v_loan.direction = 'borrowed' THEN GREATEST(0::bigint, -v_remaining) ELSE GREATEST(0::bigint, v_remaining) END;

  IF COALESCE(p_principal_paise, 0) > v_remaining THEN
    RAISE EXCEPTION 'Principal repayment exceeds remaining balance (₹%).', to_char((v_remaining::numeric / 100), 'FM999999999990.00') USING ERRCODE = '22023';
  END IF;

  IF p_installment_id IS NOT NULL THEN
    SELECT * INTO v_inst
    FROM public.loan_installments
    WHERE id = p_installment_id AND loan_account_id = v_loan.account_id AND user_id = v_uid
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Installment not found for this loan.' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  INSERT INTO public.ledger_payment_groups (
    user_id, group_kind, primary_account_id, loan_installment_id,
    principal_paise, interest_paise, fee_paise, occurred_on,
    client_request_id, request_fingerprint, note
  )
  VALUES (
    v_uid,
    CASE WHEN v_loan.loan_kind = 'emi_loan' THEN 'loan_payment' ELSE 'debt_settlement' END,
    v_loan.account_id,
    p_installment_id,
    COALESCE(p_principal_paise, 0),
    COALESCE(p_interest_paise, 0),
    COALESCE(p_fee_paise, 0),
    v_date, v_req_id, v_fp,
    NULLIF(btrim(COALESCE(p_note, '')), '')
  )
  RETURNING id INTO v_group_id;

  IF COALESCE(p_principal_paise, 0) > 0 THEN
    v_tx_id := public.record_ledger_transaction(
      'transfer'::public.ledger_tx_type,
      p_principal_paise,
      v_date,
      CASE WHEN v_loan.direction = 'borrowed' THEN 'Principal repayment · ' || v_loan_acct.name ELSE 'Repayment received · ' || v_loan.counterparty_name END,
      CASE WHEN v_loan.direction = 'borrowed' THEN v_cash.id ELSE v_loan.account_id END,
      CASE WHEN v_loan.direction = 'borrowed' THEN v_loan.account_id ELSE v_cash.id END,
      NULL, NULL, NULL, NULL, p_note,
      CASE WHEN v_req_id IS NOT NULL THEN v_req_id || ':principal' ELSE NULL END,
      '{}'::jsonb
    );
    UPDATE public.ledger_transactions
    SET payment_group_id = v_group_id,
        metadata = metadata || jsonb_build_object('payment_group_id', v_group_id, 'leg', 'principal')
    WHERE id = v_tx_id;
  END IF;

  IF COALESCE(p_interest_paise, 0) > 0 THEN
    IF v_loan.direction = 'borrowed' THEN
      IF v_cat_id IS NULL THEN
        SELECT id INTO v_cat_id FROM public.categories WHERE user_id IS NULL AND lower(btrim(name)) = 'interest & fees' LIMIT 1;
      END IF;
      v_tx_id := public.record_ledger_transaction(
        'expense'::public.ledger_tx_type,
        p_interest_paise, v_date,
        'Loan interest · ' || v_loan_acct.name,
        v_cash.id, NULL, v_cat_id, NULL, NULL, NULL, p_note,
        CASE WHEN v_req_id IS NOT NULL THEN v_req_id || ':interest' ELSE NULL END,
        '{}'::jsonb
      );
    ELSE
      IF v_src_id IS NULL THEN
        SELECT id INTO v_src_id FROM public.income_sources WHERE user_id IS NULL AND lower(btrim(name)) = 'loan interest' LIMIT 1;
      END IF;
      v_tx_id := public.record_ledger_transaction(
        'income'::public.ledger_tx_type,
        p_interest_paise, v_date,
        'Interest received · ' || v_loan.counterparty_name,
        v_cash.id, NULL, NULL, v_src_id, NULL, NULL, p_note,
        CASE WHEN v_req_id IS NOT NULL THEN v_req_id || ':interest' ELSE NULL END,
        '{}'::jsonb
      );
    END IF;
    UPDATE public.ledger_transactions
    SET payment_group_id = v_group_id,
        metadata = metadata || jsonb_build_object('payment_group_id', v_group_id, 'leg', 'interest')
    WHERE id = v_tx_id;
  END IF;

  IF COALESCE(p_fee_paise, 0) > 0 THEN
    IF v_cat_id IS NULL THEN
      SELECT id INTO v_cat_id FROM public.categories WHERE user_id IS NULL AND lower(btrim(name)) = 'interest & fees' LIMIT 1;
    END IF;
    v_tx_id := public.record_ledger_transaction(
      'expense'::public.ledger_tx_type,
      p_fee_paise, v_date,
      'Loan fee · ' || v_loan_acct.name,
      v_cash.id, NULL, v_cat_id, NULL, NULL, NULL, p_note,
      CASE WHEN v_req_id IS NOT NULL THEN v_req_id || ':fee' ELSE NULL END,
      '{}'::jsonb
    );
    UPDATE public.ledger_transactions
    SET payment_group_id = v_group_id,
        metadata = metadata || jsonb_build_object('payment_group_id', v_group_id, 'leg', 'fee')
    WHERE id = v_tx_id;
  END IF;

  IF p_installment_id IS NOT NULL THEN
    SELECT
      COALESCE(sum(principal_paise), 0)::bigint,
      COALESCE(sum(interest_paise), 0)::bigint,
      COALESCE(sum(fee_paise), 0)::bigint,
      max(occurred_on)
      INTO v_sum_p, v_sum_i, v_sum_f, v_last_paid
    FROM public.ledger_payment_groups
    WHERE loan_installment_id = p_installment_id AND user_id = v_uid AND status = 'posted';

    UPDATE public.loan_installments
    SET actual_principal_paise = v_sum_p,
        actual_interest_paise = v_sum_i,
        actual_fee_paise = v_sum_f,
        actual_paid_on = v_last_paid,
        status = CASE
          WHEN v_sum_p >= v_inst.estimated_principal_paise AND v_sum_i >= v_inst.estimated_interest_paise THEN 'paid'
          ELSE 'partial'
        END,
        skip_reason = NULL
    WHERE id = p_installment_id;
  END IF;

  IF v_remaining - COALESCE(p_principal_paise, 0) = 0 THEN
    UPDATE public.loans SET status = 'closed' WHERE account_id = v_loan.account_id;
    UPDATE public.loan_installments
    SET status = 'skipped', skip_reason = 'early_close'
    WHERE loan_account_id = v_loan.account_id AND status = 'upcoming';
  END IF;

  RETURN v_group_id;
EXCEPTION
  WHEN unique_violation THEN
    IF v_req_id IS NOT NULL THEN
      SELECT * INTO v_existing FROM public.ledger_payment_groups WHERE user_id = v_uid AND client_request_id = v_req_id;
      IF FOUND THEN
        IF v_existing.request_fingerprint IS DISTINCT FROM v_fp THEN
          RAISE EXCEPTION 'Idempotency key reused with different loan payment details.' USING ERRCODE = '22023';
        END IF;
        RETURN v_existing.id;
      END IF;
    END IF;
    RAISE;
END $$;

-- I. Write-off (bad lent debt -> Debt Write-off expense) or Debt Forgiveness (waived payable -> income)
CREATE OR REPLACE FUNCTION public.record_debt_write_off(
  p_loan_account_id uuid,
  p_amount_paise bigint,
  p_occurred_on date DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_client_request_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_date date := COALESCE(p_occurred_on, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_req_id text := NULLIF(btrim(COALESCE(p_client_request_id, '')), '');
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_fp text;
  v_existing public.ledger_payment_groups%ROWTYPE;
  v_loan public.loans%ROWTYPE;
  v_acct public.financial_accounts%ROWTYPE;
  v_remaining bigint;
  v_cat_id uuid;
  v_src_id uuid;
  v_exp_id uuid := NULL;
  v_group_id uuid;
  v_tx_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 OR p_amount_paise > 999999999999 THEN
    RAISE EXCEPTION 'Write-off amount must be between ₹0.01 and ₹9,99,99,99,999.99.' USING ERRCODE = '22023';
  END IF;

  IF v_req_id IS NOT NULL THEN
    v_fp := encode(sha256(convert_to(jsonb_build_object(
      'kind', 'debt_write_off',
      'loan_account_id', p_loan_account_id,
      'amount_paise', p_amount_paise,
      'occurred_on', v_date,
      'reason', v_reason
    )::text, 'UTF8')), 'hex');
    SELECT * INTO v_existing FROM public.ledger_payment_groups WHERE user_id = v_uid AND client_request_id = v_req_id;
    IF FOUND THEN
      IF v_existing.request_fingerprint IS DISTINCT FROM v_fp THEN
        RAISE EXCEPTION 'Idempotency key reused with different write-off details.' USING ERRCODE = '22023';
      END IF;
      RETURN v_existing.id;
    END IF;
  END IF;

  SELECT * INTO v_loan FROM public.loans WHERE account_id = p_loan_account_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loan or debt not found.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_acct FROM public.financial_accounts WHERE id = p_loan_account_id AND user_id = v_uid FOR UPDATE;
  IF v_acct.status <> 'active' THEN
    RAISE EXCEPTION 'Cannot write off an archived account.' USING ERRCODE = '22023';
  END IF;
  IF v_date < v_acct.opening_balance_date THEN
    RAISE EXCEPTION 'Write-off date cannot precede opening balance date.' USING ERRCODE = '22023';
  END IF;

  SELECT current_balance_paise INTO v_remaining FROM public.account_balances WHERE id = v_acct.id AND user_id = v_uid;
  v_remaining := CASE WHEN v_loan.direction = 'borrowed' THEN GREATEST(0::bigint, -v_remaining) ELSE GREATEST(0::bigint, v_remaining) END;
  IF p_amount_paise > v_remaining THEN
    RAISE EXCEPTION 'Write-off exceeds remaining balance.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.ledger_payment_groups (
    user_id, group_kind, primary_account_id, principal_paise, occurred_on,
    client_request_id, request_fingerprint, note
  )
  VALUES (v_uid, 'debt_write_off', v_acct.id, p_amount_paise, v_date, v_req_id, v_fp, v_reason)
  RETURNING id INTO v_group_id;

  IF v_loan.direction = 'lent' THEN
    SELECT id INTO v_cat_id FROM public.categories WHERE user_id IS NULL AND lower(btrim(name)) = 'debt write-off' LIMIT 1;
    INSERT INTO public.expenses (user_id, category_id, amount, note, spent_on, is_demo)
    VALUES (v_uid, v_cat_id, (p_amount_paise::numeric / 100)::numeric(12, 2), COALESCE(v_reason, 'Bad debt write-off · ' || v_loan.counterparty_name), v_date, false)
    RETURNING id INTO v_exp_id;

    INSERT INTO public.ledger_transactions (
      user_id, tx_type, status, occurred_on, amount_paise, currency, title, note,
      expense_category_id, legacy_expense_id, payment_group_id, metadata
    )
    VALUES (
      v_uid, 'expense', 'posted', v_date, p_amount_paise, 'INR',
      'Debt write-off · ' || v_loan.counterparty_name,
      v_reason, v_cat_id, v_exp_id, v_group_id,
      jsonb_build_object('payment_group_id', v_group_id, 'kind', 'receivable_write_off')
    )
    RETURNING id INTO v_tx_id;

    INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
    VALUES (v_uid, v_tx_id, v_acct.id, -p_amount_paise, 'expense_out');
  ELSE
    SELECT id INTO v_src_id FROM public.income_sources WHERE user_id IS NULL AND lower(btrim(name)) = 'debt forgiveness' LIMIT 1;
    INSERT INTO public.ledger_transactions (
      user_id, tx_type, status, occurred_on, amount_paise, currency, title, note,
      income_source_id, payment_group_id, metadata
    )
    VALUES (
      v_uid, 'income', 'posted', v_date, p_amount_paise, 'INR',
      'Debt forgiven · ' || v_loan.counterparty_name,
      v_reason, v_src_id, v_group_id,
      jsonb_build_object('payment_group_id', v_group_id, 'kind', 'debt_forgiveness')
    )
    RETURNING id INTO v_tx_id;

    INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
    VALUES (v_uid, v_tx_id, v_acct.id, p_amount_paise, 'income_in');
  END IF;

  INSERT INTO public.ledger_audit_log (user_id, transaction_id, account_id, action, reason, new_values)
  VALUES (
    v_uid, v_tx_id, v_acct.id, 'created', v_reason,
    jsonb_build_object('kind', CASE WHEN v_loan.direction = 'lent' THEN 'receivable_write_off' ELSE 'debt_forgiveness' END, 'amount_paise', p_amount_paise, 'payment_group_id', v_group_id)
  );

  IF v_remaining - p_amount_paise = 0 THEN
    UPDATE public.loans SET status = 'closed' WHERE account_id = v_loan.account_id;
    UPDATE public.loan_installments
    SET status = 'skipped', skip_reason = 'early_close'
    WHERE loan_account_id = v_loan.account_id AND status = 'upcoming';
  END IF;

  RETURN v_group_id;
EXCEPTION
  WHEN unique_violation THEN
    IF v_req_id IS NOT NULL THEN
      SELECT * INTO v_existing FROM public.ledger_payment_groups WHERE user_id = v_uid AND client_request_id = v_req_id;
      IF FOUND THEN
        IF v_existing.request_fingerprint IS DISTINCT FROM v_fp THEN
          RAISE EXCEPTION 'Idempotency key reused with different write-off details.' USING ERRCODE = '22023';
        END IF;
        RETURN v_existing.id;
      END IF;
    END IF;
    RAISE;
END $$;

CREATE OR REPLACE FUNCTION public.update_loan_settings(
  p_account_id uuid,
  p_name text,
  p_counterparty_name text,
  p_next_due_date date DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := btrim(COALESCE(p_name, ''));
  v_cp text := btrim(COALESCE(p_counterparty_name, ''));
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.loans WHERE account_id = p_account_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loan not found.' USING ERRCODE = 'P0002';
  END IF;
  IF char_length(v_name) < 1 OR char_length(v_name) > 60 THEN
    RAISE EXCEPTION 'Loan name must be between 1 and 60 characters.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_cp) < 1 OR char_length(v_cp) > 120 THEN
    RAISE EXCEPTION 'Counterparty name must be between 1 and 120 characters.' USING ERRCODE = '22023';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 280 THEN
    RAISE EXCEPTION 'Note cannot exceed 280 characters.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.financial_accounts
  SET name = v_name,
      institution_name = v_cp,
      description = v_note
  WHERE id = p_account_id AND user_id = v_uid;

  UPDATE public.loans
  SET counterparty_name = v_cp,
      next_due_date = p_next_due_date,
      note = v_note
  WHERE account_id = p_account_id AND user_id = v_uid;

  INSERT INTO public.ledger_audit_log (user_id, account_id, action, new_values)
  VALUES (v_uid, p_account_id, 'updated', jsonb_build_object('name', v_name, 'counterparty_name', v_cp, 'next_due_date', p_next_due_date));

  RETURN p_account_id;
END $$;

-- Explicit least-privilege RPC grants (applied remotely during Phase 2E deployment)
REVOKE EXECUTE ON FUNCTION public.create_loan_with_schedule(
  text, text, text, text, text, bigint, date, bigint, boolean, uuid, bigint, integer, text, text, integer, integer, date, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_loan_with_schedule(
  text, text, text, text, text, bigint, date, bigint, boolean, uuid, bigint, integer, text, text, integer, integer, date, text, text
) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.record_loan_payment(
  uuid, uuid, bigint, bigint, bigint, date, uuid, uuid, uuid, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_loan_payment(
  uuid, uuid, bigint, bigint, bigint, date, uuid, uuid, uuid, text, text
) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.record_debt_write_off(
  uuid, bigint, date, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_debt_write_off(
  uuid, bigint, date, text, text
) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.update_loan_settings(
  uuid, text, text, date, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_loan_settings(
  uuid, text, text, date, text
) TO authenticated;
