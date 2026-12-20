-- F. Credit card RPCs
CREATE OR REPLACE FUNCTION public.create_credit_card(
  p_name text,
  p_credit_limit_paise bigint,
  p_statement_day int,
  p_due_mode text,
  p_due_day int DEFAULT NULL,
  p_due_offset_days int DEFAULT NULL,
  p_opening_owed_paise bigint DEFAULT 0,
  p_opening_balance_date date DEFAULT NULL,
  p_issuer_name text DEFAULT NULL,
  p_last4 text DEFAULT NULL,
  p_network text DEFAULT NULL,
  p_annual_fee_paise bigint DEFAULT 0,
  p_description text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := btrim(COALESCE(p_name, ''));
  v_open_date date := COALESCE(p_opening_balance_date, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_last4 text := NULLIF(btrim(COALESCE(p_last4, '')), '');
  v_issuer text := NULLIF(btrim(COALESCE(p_issuer_name, '')), '');
  v_acct_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_name) < 1 OR char_length(v_name) > 60 THEN
    RAISE EXCEPTION 'Card nickname must be between 1 and 60 characters.' USING ERRCODE = '22023';
  END IF;
  IF p_credit_limit_paise IS NULL OR p_credit_limit_paise <= 0 OR p_credit_limit_paise > 999999999999 THEN
    RAISE EXCEPTION 'Credit limit must be between ₹0.01 and ₹9,99,99,99,999.99.' USING ERRCODE = '22023';
  END IF;
  IF p_opening_owed_paise IS NULL OR abs(p_opening_owed_paise) > 999999999999 THEN
    RAISE EXCEPTION 'Opening balance is out of range.' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_annual_fee_paise, 0) < 0 OR COALESCE(p_annual_fee_paise, 0) > 999999999999 THEN
    RAISE EXCEPTION 'Annual fee is out of range.' USING ERRCODE = '22023';
  END IF;
  IF v_last4 IS NOT NULL AND v_last4 !~ '^[0-9]{4}$' THEN
    RAISE EXCEPTION 'Only the optional last 4 digits are allowed.' USING ERRCODE = '22023';
  END IF;
  IF p_statement_day IS NULL OR p_statement_day NOT BETWEEN 1 AND 31 THEN
    RAISE EXCEPTION 'Statement day must be between 1 and 31.' USING ERRCODE = '22023';
  END IF;
  IF p_due_mode = 'fixed_day' AND (p_due_day IS NULL OR p_due_day NOT BETWEEN 1 AND 31 OR p_due_offset_days IS NOT NULL) THEN
    RAISE EXCEPTION 'Fixed due date mode requires due_day between 1 and 31.' USING ERRCODE = '22023';
  END IF;
  IF p_due_mode = 'offset_days' AND (p_due_offset_days IS NULL OR p_due_offset_days NOT BETWEEN 1 AND 60 OR p_due_day IS NOT NULL) THEN
    RAISE EXCEPTION 'Offset due date mode requires due_offset_days between 1 and 60.' USING ERRCODE = '22023';
  END IF;
  IF p_due_mode NOT IN ('fixed_day', 'offset_days') THEN
    RAISE EXCEPTION 'Invalid due date mode.' USING ERRCODE = '22023';
  END IF;

  -- Positive p_opening_owed_paise stores negative (owed liability).
  -- Negative p_opening_owed_paise stores positive (existing card overpayment credit balance).
  INSERT INTO public.financial_accounts (
    user_id, name, account_type, account_class, currency,
    opening_balance_paise, opening_balance_date, institution_name, description, status
  )
  VALUES (
    v_uid, v_name, 'credit_card', 'liability', 'INR',
    -p_opening_owed_paise, v_open_date, v_issuer,
    NULLIF(btrim(COALESCE(p_description, '')), ''), 'active'
  )
  RETURNING id INTO v_acct_id;

  INSERT INTO public.credit_card_details (
    account_id, user_id, issuer_name, last4, network,
    credit_limit_paise, statement_day, due_mode, due_day, due_offset_days, annual_fee_paise
  )
  VALUES (
    v_acct_id, v_uid, v_issuer, v_last4, NULLIF(btrim(COALESCE(p_network, '')), ''),
    p_credit_limit_paise, p_statement_day, p_due_mode, p_due_day, p_due_offset_days,
    COALESCE(p_annual_fee_paise, 0)
  );

  INSERT INTO public.ledger_audit_log (user_id, account_id, action, new_values)
  VALUES (
    v_uid, v_acct_id, 'created',
    jsonb_build_object(
      'kind', 'credit_card',
      'name', v_name,
      'credit_limit_paise', p_credit_limit_paise,
      'opening_balance_paise', -p_opening_owed_paise
    )
  );

  RETURN v_acct_id;
END $$;

CREATE OR REPLACE FUNCTION public.update_credit_card_settings(
  p_account_id uuid,
  p_name text,
  p_credit_limit_paise bigint,
  p_statement_day int,
  p_due_mode text,
  p_due_day int DEFAULT NULL,
  p_due_offset_days int DEFAULT NULL,
  p_issuer_name text DEFAULT NULL,
  p_last4 text DEFAULT NULL,
  p_network text DEFAULT NULL,
  p_annual_fee_paise bigint DEFAULT 0,
  p_description text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := btrim(COALESCE(p_name, ''));
  v_last4 text := NULLIF(btrim(COALESCE(p_last4, '')), '');
  v_issuer text := NULLIF(btrim(COALESCE(p_issuer_name, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.credit_card_details WHERE account_id = p_account_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Credit card not found.' USING ERRCODE = 'P0002';
  END IF;
  IF char_length(v_name) < 1 OR char_length(v_name) > 60 THEN
    RAISE EXCEPTION 'Card nickname must be between 1 and 60 characters.' USING ERRCODE = '22023';
  END IF;
  IF p_credit_limit_paise IS NULL OR p_credit_limit_paise <= 0 OR p_credit_limit_paise > 999999999999 THEN
    RAISE EXCEPTION 'Credit limit is out of range.' USING ERRCODE = '22023';
  END IF;
  IF p_statement_day IS NULL OR p_statement_day NOT BETWEEN 1 AND 31 THEN
    RAISE EXCEPTION 'Statement day must be between 1 and 31.' USING ERRCODE = '22023';
  END IF;
  IF p_due_mode = 'fixed_day' AND (p_due_day IS NULL OR p_due_day NOT BETWEEN 1 AND 31 OR p_due_offset_days IS NOT NULL) THEN
    RAISE EXCEPTION 'Fixed due date mode requires due_day between 1 and 31.' USING ERRCODE = '22023';
  END IF;
  IF p_due_mode = 'offset_days' AND (p_due_offset_days IS NULL OR p_due_offset_days NOT BETWEEN 1 AND 60 OR p_due_day IS NOT NULL) THEN
    RAISE EXCEPTION 'Offset due date mode requires due_offset_days between 1 and 60.' USING ERRCODE = '22023';
  END IF;
  IF v_last4 IS NOT NULL AND v_last4 !~ '^[0-9]{4}$' THEN
    RAISE EXCEPTION 'Only the optional last 4 digits are allowed.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.financial_accounts
  SET name = v_name,
      institution_name = v_issuer,
      description = NULLIF(btrim(COALESCE(p_description, '')), '')
  WHERE id = p_account_id AND user_id = v_uid;

  UPDATE public.credit_card_details
  SET issuer_name = v_issuer,
      last4 = v_last4,
      network = NULLIF(btrim(COALESCE(p_network, '')), ''),
      credit_limit_paise = p_credit_limit_paise,
      statement_day = p_statement_day,
      due_mode = p_due_mode,
      due_day = p_due_day,
      due_offset_days = p_due_offset_days,
      annual_fee_paise = COALESCE(p_annual_fee_paise, 0)
  WHERE account_id = p_account_id AND user_id = v_uid;

  INSERT INTO public.ledger_audit_log (user_id, account_id, action, new_values)
  VALUES (v_uid, p_account_id, 'updated', jsonb_build_object('name', v_name, 'credit_limit_paise', p_credit_limit_paise, 'statement_day', p_statement_day, 'due_mode', p_due_mode));

  RETURN p_account_id;
END $$;

-- Preserves frozen historical calculated_balance_paise unless p_recalculate_snapshot = true
CREATE OR REPLACE FUNCTION public.upsert_card_statement(
  p_account_id uuid,
  p_period_end date,
  p_user_statement_balance_paise bigint,
  p_period_start date DEFAULT NULL,
  p_due_date date DEFAULT NULL,
  p_min_due_paise bigint DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_recalculate_snapshot boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_card public.credit_card_details%ROWTYPE;
  v_acct public.financial_accounts%ROWTYPE;
  v_calc bigint;
  v_due date;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_card FROM public.credit_card_details WHERE account_id = p_account_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Credit card not found.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_acct FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid;
  IF p_period_end IS NULL THEN
    RAISE EXCEPTION 'Statement closing date is required.' USING ERRCODE = '22023';
  END IF;
  IF p_user_statement_balance_paise IS NOT NULL AND (p_user_statement_balance_paise < 0 OR p_user_statement_balance_paise > 999999999999) THEN
    RAISE EXCEPTION 'Statement balance is out of range.' USING ERRCODE = '22023';
  END IF;
  IF p_min_due_paise IS NOT NULL AND (p_min_due_paise < 0 OR (p_user_statement_balance_paise IS NOT NULL AND p_min_due_paise > p_user_statement_balance_paise)) THEN
    RAISE EXCEPTION 'Minimum due cannot exceed statement balance or be negative.' USING ERRCODE = '22023';
  END IF;

  SELECT GREATEST(
    0::bigint,
    -(
      (CASE WHEN v_acct.opening_balance_date <= p_period_end THEN v_acct.opening_balance_paise ELSE 0::bigint END)
      + COALESCE(sum(p.signed_amount_paise) FILTER (WHERE t.status = 'posted' AND NOT t.is_demo AND t.occurred_on <= p_period_end), 0)
    )
  )::bigint
    INTO v_calc
  FROM public.ledger_postings p
  JOIN public.ledger_transactions t ON t.id = p.transaction_id
  WHERE p.account_id = p_account_id;

  v_due := COALESCE(p_due_date, app_private.card_due_date(p_period_end, v_card.due_mode, v_card.due_day, v_card.due_offset_days));

  INSERT INTO public.credit_card_statements (
    account_id, user_id, period_start, period_end, due_date,
    calculated_balance_paise, user_statement_balance_paise, min_due_paise,
    snapshot_reconciled_at, notes
  )
  VALUES (
    p_account_id, v_uid, p_period_start, p_period_end, v_due,
    v_calc, p_user_statement_balance_paise, p_min_due_paise,
    now(), NULLIF(btrim(COALESCE(p_notes, '')), '')
  )
  ON CONFLICT (account_id, period_end) DO UPDATE SET
    period_start = COALESCE(EXCLUDED.period_start, credit_card_statements.period_start),
    due_date = EXCLUDED.due_date,
    calculated_balance_paise = CASE
      WHEN p_recalculate_snapshot THEN EXCLUDED.calculated_balance_paise
      ELSE credit_card_statements.calculated_balance_paise
    END,
    snapshot_reconciled_at = CASE
      WHEN p_recalculate_snapshot THEN now()
      ELSE credit_card_statements.snapshot_reconciled_at
    END,
    user_statement_balance_paise = EXCLUDED.user_statement_balance_paise,
    min_due_paise = EXCLUDED.min_due_paise,
    notes = EXCLUDED.notes
  RETURNING id INTO v_id;

  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.record_card_repayment(
  p_card_account_id uuid,
  p_from_account_id uuid,
  p_amount_paise bigint,
  p_occurred_on date,
  p_title text DEFAULT NULL,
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
  v_src public.financial_accounts%ROWTYPE;
  v_card public.financial_accounts%ROWTYPE;
  v_req_id text := NULLIF(btrim(COALESCE(p_client_request_id, '')), '');
  v_fp text;
  v_existing public.ledger_payment_groups%ROWTYPE;
  v_group_id uuid;
  v_tx_id uuid;
  v_title text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 OR p_amount_paise > 999999999999 THEN
    RAISE EXCEPTION 'Repayment amount must be between ₹0.01 and ₹9,99,99,99,999.99.' USING ERRCODE = '22023';
  END IF;
  IF p_occurred_on IS NULL THEN
    RAISE EXCEPTION 'Repayment date is required.' USING ERRCODE = '22023';
  END IF;

  IF v_req_id IS NOT NULL THEN
    v_fp := encode(sha256(convert_to(jsonb_build_object(
      'kind', 'card_repayment',
      'card_account_id', p_card_account_id,
      'from_account_id', p_from_account_id,
      'amount_paise', p_amount_paise,
      'occurred_on', p_occurred_on,
      'note', NULLIF(btrim(COALESCE(p_note, '')), '')
    )::text, 'UTF8')), 'hex');
    SELECT * INTO v_existing FROM public.ledger_payment_groups WHERE user_id = v_uid AND client_request_id = v_req_id;
    IF FOUND THEN
      IF v_existing.request_fingerprint IS DISTINCT FROM v_fp THEN
        RAISE EXCEPTION 'Idempotency key reused with different repayment details.' USING ERRCODE = '22023';
      END IF;
      RETURN v_existing.id;
    END IF;
  END IF;

  IF p_card_account_id < p_from_account_id THEN
    PERFORM 1 FROM public.financial_accounts WHERE id = p_card_account_id AND user_id = v_uid FOR UPDATE;
    PERFORM 1 FROM public.financial_accounts WHERE id = p_from_account_id AND user_id = v_uid FOR UPDATE;
  ELSE
    PERFORM 1 FROM public.financial_accounts WHERE id = p_from_account_id AND user_id = v_uid FOR UPDATE;
    PERFORM 1 FROM public.financial_accounts WHERE id = p_card_account_id AND user_id = v_uid FOR UPDATE;
  END IF;

  SELECT * INTO v_src FROM public.financial_accounts WHERE id = p_from_account_id AND user_id = v_uid;
  SELECT * INTO v_card FROM public.financial_accounts WHERE id = p_card_account_id AND user_id = v_uid;
  IF v_src.id IS NULL OR v_src.status <> 'active' OR v_src.account_class <> 'asset' THEN
    RAISE EXCEPTION 'Repayment source must be an active bank, cash, or wallet account.' USING ERRCODE = '22023';
  END IF;
  IF v_card.id IS NULL OR v_card.status <> 'active' OR v_card.account_type <> 'credit_card' THEN
    RAISE EXCEPTION 'Target account must be an active credit card.' USING ERRCODE = '22023';
  END IF;

  v_title := COALESCE(NULLIF(btrim(COALESCE(p_title, '')), ''), 'Credit card repayment · ' || v_card.name);

  INSERT INTO public.ledger_payment_groups (
    user_id, group_kind, primary_account_id, principal_paise, occurred_on,
    client_request_id, request_fingerprint, note
  )
  VALUES (
    v_uid, 'card_repayment', v_card.id, p_amount_paise, p_occurred_on,
    v_req_id, v_fp, NULLIF(btrim(COALESCE(p_note, '')), '')
  )
  RETURNING id INTO v_group_id;

  -- Allows overpayment naturally (raw_balance_paise > 0 = overpaid_paise credit balance)
  v_tx_id := public.record_ledger_transaction(
    'transfer'::public.ledger_tx_type,
    p_amount_paise,
    p_occurred_on,
    v_title,
    v_src.id,
    v_card.id,
    NULL, NULL, NULL, NULL,
    p_note,
    CASE WHEN v_req_id IS NOT NULL THEN v_req_id || ':principal' ELSE NULL END,
    '{}'::jsonb
  );

  UPDATE public.ledger_transactions
  SET payment_group_id = v_group_id,
      metadata = metadata || jsonb_build_object('payment_group_id', v_group_id, 'kind', 'card_repayment')
  WHERE id = v_tx_id;

  RETURN v_group_id;
EXCEPTION
  WHEN unique_violation THEN
    IF v_req_id IS NOT NULL THEN
      SELECT * INTO v_existing FROM public.ledger_payment_groups WHERE user_id = v_uid AND client_request_id = v_req_id;
      IF FOUND THEN
        IF v_existing.request_fingerprint IS DISTINCT FROM v_fp THEN
          RAISE EXCEPTION 'Idempotency key reused with different repayment details.' USING ERRCODE = '22023';
        END IF;
        RETURN v_existing.id;
      END IF;
    END IF;
    RAISE;
END $$;

-- G. Dedicated Credit Card Cashback, Statement Credits, Redeemed Monetary Rewards & Purchase Rebates
-- Note: unredeemed reward points are NOT monetary ledger entries and NEVER affect balances/net position.
-- General cashback/statement credits/redeemed monetary rewards -> tx_type='income' ('Rewards & Cashback').
-- Purchase-specific rebates -> tx_type='refund' linked to original expense (adjusts net expense/budgets).
CREATE OR REPLACE FUNCTION public.record_card_cashback(
  p_cashback_kind text,
  p_account_id uuid,
  p_amount_paise bigint,
  p_occurred_on date,
  p_title text DEFAULT NULL,
  p_income_source_id uuid DEFAULT NULL,
  p_related_tx_id uuid DEFAULT NULL,
  p_reward_program text DEFAULT NULL,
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
  v_acct public.financial_accounts%ROWTYPE;
  v_orig public.ledger_transactions%ROWTYPE;
  v_refunded bigint;
  v_src_id uuid := p_income_source_id;
  v_req_id text := NULLIF(btrim(COALESCE(p_client_request_id, '')), '');
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_program text := NULLIF(btrim(COALESCE(p_reward_program, '')), '');
  v_title text;
  v_fp text;
  v_existing public.ledger_transactions%ROWTYPE;
  v_tx_id uuid;
  v_meta jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF p_cashback_kind NOT IN ('card_cashback', 'bank_cashback', 'statement_credit', 'reward_redemption', 'purchase_rebate') THEN
    RAISE EXCEPTION 'Invalid cashback kind.' USING ERRCODE = '22023';
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 OR p_amount_paise > 999999999999 THEN
    RAISE EXCEPTION 'Cashback amount must be between ₹0.01 and ₹9,99,99,99,999.99.' USING ERRCODE = '22023';
  END IF;
  IF p_occurred_on IS NULL THEN
    RAISE EXCEPTION 'Date is required.' USING ERRCODE = '22023';
  END IF;
  IF v_program IS NOT NULL AND char_length(v_program) > 80 THEN
    RAISE EXCEPTION 'Reward program name cannot exceed 80 characters.' USING ERRCODE = '22023';
  END IF;

  v_title := COALESCE(
    NULLIF(btrim(COALESCE(p_title, '')), ''),
    CASE p_cashback_kind
      WHEN 'card_cashback' THEN 'Card cashback'
      WHEN 'bank_cashback' THEN 'Bank cashback'
      WHEN 'statement_credit' THEN 'Statement credit'
      WHEN 'reward_redemption' THEN 'Reward points redeemed'
      ELSE 'Purchase rebate'
    END
  );

  IF v_req_id IS NOT NULL THEN
    v_fp := encode(sha256(convert_to(jsonb_build_object(
      'kind', 'card_cashback',
      'cashback_kind', p_cashback_kind,
      'account_id', p_account_id,
      'amount_paise', p_amount_paise,
      'occurred_on', p_occurred_on,
      'title', v_title,
      'income_source_id', p_income_source_id,
      'related_tx_id', p_related_tx_id,
      'reward_program', v_program,
      'note', v_note
    )::text, 'UTF8')), 'hex');

    SELECT * INTO v_existing FROM public.ledger_transactions WHERE user_id = v_uid AND client_request_id = v_req_id;
    IF FOUND THEN
      IF v_existing.request_fingerprint IS DISTINCT FROM v_fp THEN
        RAISE EXCEPTION 'Idempotency key reused with different cashback details.' USING ERRCODE = '22023';
      END IF;
      RETURN v_existing.id;
    END IF;
  END IF;

  SELECT * INTO v_acct FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND OR v_acct.status <> 'active' THEN
    RAISE EXCEPTION 'Target account not found or archived.' USING ERRCODE = '42501';
  END IF;
  IF p_occurred_on < v_acct.opening_balance_date THEN
    RAISE EXCEPTION 'Date is before %''s opening balance date (%).', v_acct.name, v_acct.opening_balance_date USING ERRCODE = '22023';
  END IF;

  IF p_cashback_kind IN ('card_cashback', 'statement_credit') AND v_acct.account_type <> 'credit_card' THEN
    RAISE EXCEPTION 'Card cashback and statement credits must target an active credit card.' USING ERRCODE = '22023';
  ELSIF p_cashback_kind = 'bank_cashback' AND v_acct.account_class <> 'asset' THEN
    RAISE EXCEPTION 'Bank cashback must target an active bank, cash, or wallet account.' USING ERRCODE = '22023';
  ELSIF p_cashback_kind IN ('reward_redemption', 'purchase_rebate')
        AND v_acct.account_class <> 'asset'
        AND v_acct.account_type <> 'credit_card' THEN
    RAISE EXCEPTION 'Rewards and rebates must target an active asset account or credit card.' USING ERRCODE = '22023';
  END IF;

  v_meta := jsonb_strip_nulls(jsonb_build_object(
    'kind', 'card_cashback',
    'cashback_kind', p_cashback_kind,
    'reward_program', v_program
  ));

  IF p_cashback_kind = 'purchase_rebate' THEN
    IF p_related_tx_id IS NULL THEN
      RAISE EXCEPTION 'Purchase rebate must be linked to an original expense.' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_orig FROM public.ledger_transactions WHERE id = p_related_tx_id AND user_id = v_uid FOR UPDATE;
    IF NOT FOUND OR v_orig.tx_type <> 'expense' OR v_orig.status <> 'posted' OR v_orig.is_demo THEN
      RAISE EXCEPTION 'Original expense not found or cannot receive a rebate.' USING ERRCODE = '22023';
    END IF;
    IF p_occurred_on < v_orig.occurred_on THEN
      RAISE EXCEPTION 'Rebate date cannot precede the original expense date (%).', v_orig.occurred_on USING ERRCODE = '22023';
    END IF;
    SELECT COALESCE(sum(amount_paise), 0)::bigint INTO v_refunded
    FROM public.ledger_transactions
    WHERE related_tx_id = v_orig.id AND tx_type = 'refund' AND status = 'posted';
    IF v_refunded + p_amount_paise > v_orig.amount_paise THEN
      RAISE EXCEPTION 'Rebate exceeds remaining refundable amount.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.ledger_transactions (
      user_id, tx_type, status, occurred_on, amount_paise, currency, title, note,
      expense_category_id, related_tx_id, client_request_id, request_fingerprint, is_demo, metadata
    )
    VALUES (
      v_uid, 'refund', 'posted', p_occurred_on, p_amount_paise, 'INR', v_title, v_note,
      v_orig.expense_category_id, v_orig.id, v_req_id, v_fp, false, v_meta
    )
    RETURNING id INTO v_tx_id;

    INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
    VALUES (v_uid, v_tx_id, v_acct.id, p_amount_paise, 'refund_in');
  ELSE
    IF v_src_id IS NULL THEN
      SELECT id INTO v_src_id FROM public.income_sources
      WHERE user_id IS NULL AND lower(btrim(name)) = 'rewards & cashback'
      LIMIT 1;
    END IF;
    IF v_src_id IS NULL OR NOT app_private.can_use_income_source(v_src_id, v_uid) THEN
      RAISE EXCEPTION 'Please select a valid income source.' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.ledger_transactions (
      user_id, tx_type, status, occurred_on, amount_paise, currency, title, note,
      income_source_id, client_request_id, request_fingerprint, is_demo, metadata
    )
    VALUES (
      v_uid, 'income', 'posted', p_occurred_on, p_amount_paise, 'INR', v_title, v_note,
      v_src_id, v_req_id, v_fp, false, v_meta
    )
    RETURNING id INTO v_tx_id;

    INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
    VALUES (v_uid, v_tx_id, v_acct.id, p_amount_paise, 'income_in');
  END IF;

  INSERT INTO public.ledger_audit_log (user_id, transaction_id, account_id, action, new_values)
  VALUES (
    v_uid, v_tx_id, v_acct.id, 'created',
    jsonb_build_object('cashback_kind', p_cashback_kind, 'amount_paise', p_amount_paise, 'occurred_on', p_occurred_on, 'title', v_title, 'reward_program', v_program)
  );

  RETURN v_tx_id;
EXCEPTION
  WHEN unique_violation THEN
    IF v_req_id IS NOT NULL THEN
      SELECT * INTO v_existing FROM public.ledger_transactions WHERE user_id = v_uid AND client_request_id = v_req_id;
      IF FOUND THEN
        IF v_existing.request_fingerprint IS DISTINCT FROM v_fp THEN
          RAISE EXCEPTION 'Idempotency key reused with different cashback details.' USING ERRCODE = '22023';
        END IF;
        RETURN v_existing.id;
      END IF;
    END IF;
    RAISE;
END $$;

CREATE OR REPLACE FUNCTION public.update_card_cashback(
  p_tx_id uuid,
  p_account_id uuid,
  p_amount_paise bigint,
  p_occurred_on date,
  p_title text,
  p_income_source_id uuid DEFAULT NULL,
  p_reward_program text DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tx public.ledger_transactions%ROWTYPE;
  v_program text := NULLIF(btrim(COALESCE(p_reward_program, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_tx FROM public.ledger_transactions WHERE id = p_tx_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND OR (v_tx.metadata->>'kind') IS DISTINCT FROM 'card_cashback' THEN
    RAISE EXCEPTION 'Cashback transaction not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_program IS NOT NULL AND char_length(v_program) > 80 THEN
    RAISE EXCEPTION 'Reward program name cannot exceed 80 characters.' USING ERRCODE = '22023';
  END IF;

  PERFORM public.update_ledger_transaction(
    p_tx_id,
    p_amount_paise,
    p_occurred_on,
    p_title,
    p_account_id,
    NULL,
    v_tx.expense_category_id,
    COALESCE(p_income_source_id, v_tx.income_source_id),
    p_note,
    p_reason
  );

  UPDATE public.ledger_transactions
  SET metadata = jsonb_strip_nulls(metadata || jsonb_build_object('reward_program', v_program))
  WHERE id = p_tx_id AND user_id = v_uid;

  RETURN p_tx_id;
END $$;

-- Explicit least-privilege RPC grants (applied remotely during Phase 2E deployment)
REVOKE EXECUTE ON FUNCTION public.create_credit_card(
  text, bigint, integer, text, integer, integer, bigint, date, text, text, text, bigint, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_credit_card(
  text, bigint, integer, text, integer, integer, bigint, date, text, text, text, bigint, text
) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.update_credit_card_settings(
  uuid, text, bigint, integer, text, integer, integer, text, text, text, bigint, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_credit_card_settings(
  uuid, text, bigint, integer, text, integer, integer, text, text, text, bigint, text
) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.upsert_card_statement(
  uuid, date, bigint, date, date, bigint, text, boolean
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_card_statement(
  uuid, date, bigint, date, date, bigint, text, boolean
) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.record_card_repayment(
  uuid, uuid, bigint, date, text, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_card_repayment(
  uuid, uuid, bigint, date, text, text, text
) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.record_card_cashback(
  text, uuid, bigint, date, text, uuid, uuid, text, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_card_cashback(
  text, uuid, bigint, date, text, uuid, uuid, text, text, text
) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.update_card_cashback(
  uuid, uuid, bigint, date, text, uuid, text, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_card_cashback(
  uuid, uuid, bigint, date, text, uuid, text, text, text
) TO authenticated;
