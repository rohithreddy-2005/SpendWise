-- Phase 2E (3/3): Atomic SECURITY DEFINER RPCs for credit cards, cashback/rewards,
-- loans, EMIs, personal debts, payment-group voiding, write-offs, and hardened
-- backward-compatible ledger + wishlist RPCs.

-- A. Deterministic exact-paise EMI calculator (numeric(38,18), zero float drift)
CREATE OR REPLACE FUNCTION app_private.compute_loan_emi_paise(
  p_principal_paise bigint,
  p_annual_interest_bps int,
  p_interest_type text,
  p_periods int,
  p_periods_per_year int
)
RETURNS bigint
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $$
DECLARE
  v_r numeric(38, 18);
  v_factor numeric(38, 18);
  v_total_int bigint;
BEGIN
  IF p_periods <= 0 OR p_principal_paise <= 0 THEN
    RETURN NULL;
  END IF;
  IF p_interest_type = 'none' OR p_annual_interest_bps = 0 THEN
    RETURN ceil(p_principal_paise::numeric / p_periods::numeric)::bigint;
  END IF;
  IF p_interest_type = 'simple_flat' THEN
    v_total_int := round(
      p_principal_paise::numeric
      * (p_annual_interest_bps::numeric / 10000::numeric)
      * (p_periods::numeric / p_periods_per_year::numeric)
    )::bigint;
    RETURN ceil((p_principal_paise + v_total_int)::numeric / p_periods::numeric)::bigint;
  END IF;
  v_r := (p_annual_interest_bps::numeric / 10000::numeric) / p_periods_per_year::numeric;
  v_factor := power(1::numeric(38, 18) + v_r, p_periods);
  RETURN round((p_principal_paise::numeric * v_r * v_factor) / (v_factor - 1::numeric))::bigint;
END $$;

REVOKE ALL ON FUNCTION app_private.compute_loan_emi_paise(bigint, int, text, int, int) FROM PUBLIC, anon, authenticated;

-- B. Atomic payment-group voiding (all-or-nothing; restores installment & early-closed loan)
CREATE OR REPLACE FUNCTION public.void_payment_group(
  p_group_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_grp public.ledger_payment_groups%ROWTYPE;
  v_leg public.ledger_transactions%ROWTYPE;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_old_expense_id uuid;
  v_inst public.loan_installments%ROWTYPE;
  v_sum_p bigint;
  v_sum_i bigint;
  v_sum_f bigint;
  v_last_paid date;
  v_loan public.loans%ROWTYPE;
  v_remaining bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_grp
  FROM public.ledger_payment_groups
  WHERE id = p_group_id AND user_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment group not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_grp.status = 'voided' THEN
    RETURN v_grp.id;
  END IF;

  -- Voiding a loan disbursal is blocked while subsequent repayments/write-offs remain posted
  IF v_grp.group_kind = 'loan_disbursal' AND EXISTS (
    SELECT 1 FROM public.ledger_payment_groups g2
    WHERE g2.primary_account_id = v_grp.primary_account_id
      AND g2.user_id = v_uid
      AND g2.id <> v_grp.id
      AND g2.status = 'posted'
      AND g2.group_kind IN ('loan_payment', 'debt_settlement', 'debt_write_off')
  ) THEN
    RAISE EXCEPTION 'Void repayments or write-offs before voiding the loan disbursal.' USING ERRCODE = '22023';
  END IF;

  -- Check ALL legs for posted refunds before mutating any leg
  IF EXISTS (
    SELECT 1
    FROM public.ledger_transactions lt
    JOIN public.ledger_transactions r
      ON r.related_tx_id = lt.id AND r.tx_type = 'refund' AND r.status = 'posted'
    WHERE lt.payment_group_id = v_grp.id AND lt.user_id = v_uid AND lt.status = 'posted'
  ) THEN
    RAISE EXCEPTION 'Void linked refund(s) before voiding this payment group.' USING ERRCODE = '22023';
  END IF;

  FOR v_leg IN
    SELECT *
    FROM public.ledger_transactions
    WHERE payment_group_id = v_grp.id AND user_id = v_uid AND status = 'posted'
    ORDER BY id
    FOR UPDATE
  LOOP
    v_old_expense_id := v_leg.legacy_expense_id;

    UPDATE public.ledger_transactions
    SET status = 'voided',
        voided_at = now(),
        void_reason = v_reason,
        legacy_expense_id = NULL,
        revision = v_leg.revision + 1
    WHERE id = v_leg.id;

    IF v_old_expense_id IS NOT NULL THEN
      UPDATE public.wishlist_items
      SET status = 'planned', bought_expense_id = NULL
      WHERE bought_expense_id = v_old_expense_id AND user_id = v_uid;

      DELETE FROM public.expenses WHERE id = v_old_expense_id AND user_id = v_uid;
    END IF;

    INSERT INTO public.ledger_audit_log (user_id, transaction_id, account_id, action, reason, old_values, new_values)
    VALUES (
      v_uid, v_leg.id, v_grp.primary_account_id, 'voided', v_reason,
      jsonb_build_object('status', 'posted', 'amount_paise', v_leg.amount_paise, 'tx_type', v_leg.tx_type, 'payment_group_id', v_grp.id),
      jsonb_build_object('status', 'voided', 'payment_group_id', v_grp.id)
    );
  END LOOP;

  UPDATE public.ledger_payment_groups
  SET status = 'voided', voided_at = now(), void_reason = v_reason
  WHERE id = v_grp.id;

  IF v_grp.loan_installment_id IS NOT NULL THEN
    SELECT * INTO v_inst
    FROM public.loan_installments
    WHERE id = v_grp.loan_installment_id AND user_id = v_uid
    FOR UPDATE;
    IF FOUND THEN
      SELECT
        COALESCE(sum(principal_paise), 0)::bigint,
        COALESCE(sum(interest_paise), 0)::bigint,
        COALESCE(sum(fee_paise), 0)::bigint,
        max(occurred_on)
        INTO v_sum_p, v_sum_i, v_sum_f, v_last_paid
      FROM public.ledger_payment_groups
      WHERE loan_installment_id = v_inst.id AND user_id = v_uid AND status = 'posted';

      UPDATE public.loan_installments
      SET actual_principal_paise = v_sum_p,
          actual_interest_paise = v_sum_i,
          actual_fee_paise = v_sum_f,
          actual_paid_on = v_last_paid,
          status = CASE
            WHEN v_sum_p = 0 AND v_sum_i = 0 AND v_sum_f = 0 THEN 'upcoming'
            WHEN v_sum_p >= v_inst.estimated_principal_paise AND v_sum_i >= v_inst.estimated_interest_paise THEN 'paid'
            ELSE 'partial'
          END,
          skip_reason = NULL
      WHERE id = v_inst.id;
    END IF;
  END IF;

  SELECT * INTO v_loan FROM public.loans WHERE account_id = v_grp.primary_account_id AND user_id = v_uid FOR UPDATE;
  IF FOUND THEN
    SELECT current_balance_paise INTO v_remaining
    FROM public.account_balances
    WHERE id = v_loan.account_id AND user_id = v_uid;
    IF (v_loan.direction = 'borrowed' AND v_remaining < 0)
       OR (v_loan.direction = 'lent' AND v_remaining > 0) THEN
      UPDATE public.loans SET status = 'active' WHERE account_id = v_loan.account_id;
      UPDATE public.loan_installments
      SET status = 'upcoming', skip_reason = NULL
      WHERE loan_account_id = v_loan.account_id AND status = 'skipped' AND skip_reason = 'early_close';
    END IF;
  END IF;

  RETURN v_grp.id;
END $$;

-- C. Hardened record_ledger_transaction (same signature; strips reserved metadata keys;
-- enforces valid tx_type × account_type restrictions)
CREATE OR REPLACE FUNCTION public.record_ledger_transaction(
  p_tx_type public.ledger_tx_type,
  p_amount_paise bigint,
  p_occurred_on date,
  p_title text,
  p_account_id uuid DEFAULT NULL,
  p_to_account_id uuid DEFAULT NULL,
  p_expense_category_id uuid DEFAULT NULL,
  p_income_source_id uuid DEFAULT NULL,
  p_related_tx_id uuid DEFAULT NULL,
  p_group_id uuid DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_client_request_id text DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_title text := btrim(COALESCE(p_title, ''));
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_req_id text := NULLIF(btrim(COALESCE(p_client_request_id, '')), '');
  v_fp text;
  v_existing public.ledger_transactions%ROWTYPE;
  v_src public.financial_accounts%ROWTYPE;
  v_dst public.financial_accounts%ROWTYPE;
  v_orig public.ledger_transactions%ROWTYPE;
  v_refunded bigint;
  v_expense_id uuid := NULL;
  v_tx_id uuid;
  -- Strip reserved metadata keys so callers cannot spoof cashback or payment-group tags
  v_meta jsonb := CASE
    WHEN jsonb_typeof(COALESCE(p_metadata, '{}'::jsonb)) = 'object'
      THEN COALESCE(p_metadata, '{}'::jsonb) - 'kind' - 'cashback_kind' - 'payment_group_id' - 'leg'
    ELSE '{}'::jsonb
  END;
  v_id_1 uuid;
  v_id_2 uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF p_tx_type NOT IN ('income', 'expense', 'transfer', 'refund') THEN
    RAISE EXCEPTION 'Use reconcile_account_balance() to record balance adjustments.' USING ERRCODE = '22023';
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 OR p_amount_paise > 999999999999 THEN
    RAISE EXCEPTION 'Amount must be between ₹0.01 and ₹9,99,99,99,999.99.' USING ERRCODE = '22023';
  END IF;
  IF p_occurred_on IS NULL THEN
    RAISE EXCEPTION 'Transaction date is required.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_title) < 1 OR char_length(v_title) > 120 THEN
    RAISE EXCEPTION 'Title must be between 1 and 120 characters.' USING ERRCODE = '22023';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'Note cannot exceed 500 characters.' USING ERRCODE = '22023';
  END IF;

  IF v_req_id IS NOT NULL THEN
    v_fp := encode(sha256(convert_to(jsonb_build_object(
      'tx_type', p_tx_type,
      'amount_paise', p_amount_paise,
      'occurred_on', p_occurred_on,
      'title', v_title,
      'account_id', p_account_id,
      'to_account_id', p_to_account_id,
      'expense_category_id', p_expense_category_id,
      'income_source_id', p_income_source_id,
      'related_tx_id', p_related_tx_id,
      'group_id', p_group_id,
      'note', v_note
    )::text, 'UTF8')), 'hex');

    SELECT * INTO v_existing
    FROM public.ledger_transactions
    WHERE user_id = v_uid AND client_request_id = v_req_id;
    IF FOUND THEN
      IF v_existing.request_fingerprint IS DISTINCT FROM v_fp THEN
        RAISE EXCEPTION 'Idempotency key reused with different transaction details.' USING ERRCODE = '22023';
      END IF;
      RETURN v_existing.id;
    END IF;
  END IF;

  IF p_tx_type = 'transfer' THEN
    IF p_account_id IS NULL OR p_to_account_id IS NULL OR p_account_id = p_to_account_id THEN
      RAISE EXCEPTION 'Select two distinct accounts for a transfer.' USING ERRCODE = '22023';
    END IF;
    IF p_account_id < p_to_account_id THEN v_id_1 := p_account_id; v_id_2 := p_to_account_id;
    ELSE v_id_1 := p_to_account_id; v_id_2 := p_account_id; END IF;
    PERFORM 1 FROM public.financial_accounts WHERE id = v_id_1 AND user_id = v_uid FOR UPDATE;
    PERFORM 1 FROM public.financial_accounts WHERE id = v_id_2 AND user_id = v_uid FOR UPDATE;
    SELECT * INTO v_src FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid;
    IF NOT FOUND OR v_src.status <> 'active' THEN
      RAISE EXCEPTION 'Source account not found or archived.' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_dst FROM public.financial_accounts WHERE id = p_to_account_id AND user_id = v_uid;
    IF NOT FOUND OR v_dst.status <> 'active' THEN
      RAISE EXCEPTION 'Destination account not found or archived.' USING ERRCODE = '42501';
    END IF;
    IF p_occurred_on < v_src.opening_balance_date THEN
      RAISE EXCEPTION 'Date is before %''s opening balance date (%).', v_src.name, v_src.opening_balance_date USING ERRCODE = '22023';
    END IF;
    IF p_occurred_on < v_dst.opening_balance_date THEN
      RAISE EXCEPTION 'Date is before %''s opening balance date (%).', v_dst.name, v_dst.opening_balance_date USING ERRCODE = '22023';
    END IF;
  ELSE
    IF p_account_id IS NULL THEN
      RAISE EXCEPTION 'Please select an account.' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_src FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid FOR UPDATE;
    IF NOT FOUND OR v_src.status <> 'active' THEN
      RAISE EXCEPTION 'Account not found or archived.' USING ERRCODE = '42501';
    END IF;
    IF p_occurred_on < v_src.opening_balance_date THEN
      RAISE EXCEPTION 'Date is before %''s opening balance date (%). Choose a later date or record a balance adjustment.', v_src.name, v_src.opening_balance_date USING ERRCODE = '22023';
    END IF;
    -- Direct income is restricted strictly to asset accounts.
    -- Credit card cashback / statement credits MUST use record_card_cashback().
    IF p_tx_type = 'income' AND v_src.account_class <> 'asset' THEN
      RAISE EXCEPTION 'Regular income must be recorded into an asset account. Use record_card_cashback() for card cashback or statement credits.' USING ERRCODE = '22023';
    END IF;
    IF p_tx_type IN ('expense', 'refund')
       AND v_src.account_class <> 'asset'
       AND v_src.account_type <> 'credit_card' THEN
      RAISE EXCEPTION 'Expenses and refunds can only be recorded on asset accounts or credit cards.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p_tx_type = 'income' THEN
    IF p_income_source_id IS NULL OR NOT app_private.can_use_income_source(p_income_source_id, v_uid) THEN
      RAISE EXCEPTION 'Please select a valid income source.' USING ERRCODE = '42501';
    END IF;
  ELSIF p_tx_type = 'expense' THEN
    IF p_expense_category_id IS NULL OR NOT app_private.can_use_category(p_expense_category_id, v_uid) THEN
      RAISE EXCEPTION 'Please select a valid expense category.' USING ERRCODE = '42501';
    END IF;
    IF p_group_id IS NOT NULL THEN
      IF NOT (app_private.is_group_member(p_group_id, v_uid)
              OR EXISTS (SELECT 1 FROM public.groups g WHERE g.id = p_group_id AND g.owner_id = v_uid)) THEN
        RAISE EXCEPTION 'You are not authorized to log expenses to this group.' USING ERRCODE = '42501';
      END IF;
    END IF;
    INSERT INTO public.expenses (user_id, category_id, group_id, amount, note, spent_on, is_demo)
    VALUES (
      v_uid, p_expense_category_id, p_group_id,
      (p_amount_paise::numeric / 100)::numeric(12, 2),
      COALESCE(v_note, v_title), p_occurred_on, false
    )
    RETURNING id INTO v_expense_id;
  ELSIF p_tx_type = 'refund' THEN
    IF p_related_tx_id IS NULL THEN
      RAISE EXCEPTION 'Refund must be linked to an original expense.' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_orig
    FROM public.ledger_transactions
    WHERE id = p_related_tx_id AND user_id = v_uid
    FOR UPDATE;
    IF NOT FOUND OR v_orig.tx_type <> 'expense' OR v_orig.status <> 'posted' OR v_orig.is_demo THEN
      RAISE EXCEPTION 'Original expense not found or cannot be refunded.' USING ERRCODE = '22023';
    END IF;
    IF p_occurred_on < v_orig.occurred_on THEN
      RAISE EXCEPTION 'Refund date cannot be earlier than the original expense date (%).', v_orig.occurred_on USING ERRCODE = '22023';
    END IF;
    SELECT COALESCE(sum(amount_paise), 0)::bigint INTO v_refunded
    FROM public.ledger_transactions
    WHERE related_tx_id = v_orig.id AND tx_type = 'refund' AND status = 'posted';
    IF v_refunded + p_amount_paise > v_orig.amount_paise THEN
      RAISE EXCEPTION 'Refund exceeds remaining refundable amount (₹%).', to_char(((v_orig.amount_paise - v_refunded)::numeric / 100), 'FM999999999990.00') USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.ledger_transactions (
    user_id, tx_type, status, occurred_on, amount_paise, currency, title, note,
    expense_category_id, income_source_id, legacy_expense_id, related_tx_id,
    client_request_id, request_fingerprint, is_demo, metadata
  )
  VALUES (
    v_uid, p_tx_type, 'posted', p_occurred_on, p_amount_paise, 'INR', v_title, v_note,
    CASE WHEN p_tx_type = 'expense' THEN p_expense_category_id WHEN p_tx_type = 'refund' THEN v_orig.expense_category_id ELSE NULL END,
    CASE WHEN p_tx_type = 'income' THEN p_income_source_id ELSE NULL END,
    v_expense_id,
    CASE WHEN p_tx_type = 'refund' THEN v_orig.id ELSE NULL END,
    v_req_id, v_fp, false, v_meta
  )
  RETURNING id INTO v_tx_id;

  IF p_tx_type = 'income' THEN
    INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
    VALUES (v_uid, v_tx_id, p_account_id, p_amount_paise, 'income_in');
  ELSIF p_tx_type = 'expense' THEN
    INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
    VALUES (v_uid, v_tx_id, p_account_id, -p_amount_paise, 'expense_out');
  ELSIF p_tx_type = 'transfer' THEN
    INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
    VALUES
      (v_uid, v_tx_id, p_account_id, -p_amount_paise, 'transfer_out'),
      (v_uid, v_tx_id, p_to_account_id, p_amount_paise, 'transfer_in');
  ELSIF p_tx_type = 'refund' THEN
    INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
    VALUES (v_uid, v_tx_id, p_account_id, p_amount_paise, 'refund_in');
  END IF;

  INSERT INTO public.ledger_audit_log (user_id, transaction_id, account_id, action, new_values)
  VALUES (
    v_uid, v_tx_id, p_account_id, 'created',
    jsonb_build_object('tx_type', p_tx_type, 'amount_paise', p_amount_paise, 'occurred_on', p_occurred_on, 'title', v_title)
  );

  RETURN v_tx_id;
EXCEPTION
  WHEN unique_violation THEN
    IF v_req_id IS NOT NULL THEN
      SELECT * INTO v_existing FROM public.ledger_transactions WHERE user_id = v_uid AND client_request_id = v_req_id;
      IF FOUND THEN
        IF v_existing.request_fingerprint IS DISTINCT FROM v_fp THEN
          RAISE EXCEPTION 'Idempotency key reused with different transaction details.' USING ERRCODE = '22023';
        END IF;
        RETURN v_existing.id;
      END IF;
    END IF;
    RAISE;
END $$;

-- D. Hardened update_ledger_transaction (blocks partial edits on payment groups;
-- permits editing server-tagged card_cashback / statement_credit / reward_redemption entries safely)
CREATE OR REPLACE FUNCTION public.update_ledger_transaction(
  p_tx_id uuid,
  p_amount_paise bigint,
  p_occurred_on date,
  p_title text,
  p_account_id uuid DEFAULT NULL,
  p_to_account_id uuid DEFAULT NULL,
  p_expense_category_id uuid DEFAULT NULL,
  p_income_source_id uuid DEFAULT NULL,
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
  v_orig public.ledger_transactions%ROWTYPE;
  v_src public.financial_accounts%ROWTYPE;
  v_dst public.financial_accounts%ROWTYPE;
  v_title text := btrim(COALESCE(p_title, ''));
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_refunded bigint;
  v_new_expense_id uuid;
  v_is_card_cashback boolean;
  v_cb_kind text;
  v_id_1 uuid;
  v_id_2 uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_tx FROM public.ledger_transactions WHERE id = p_tx_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_tx.status <> 'posted' THEN
    RAISE EXCEPTION 'Voided transactions cannot be edited.' USING ERRCODE = '22023';
  END IF;
  IF v_tx.payment_group_id IS NOT NULL THEN
    RAISE EXCEPTION 'This entry belongs to a linked payment group. Void the payment and re-record it so linked legs stay consistent.' USING ERRCODE = '22023';
  END IF;
  IF v_tx.tx_type = 'adjustment' THEN
    RAISE EXCEPTION 'Balance adjustments cannot be edited. Record a new reconciliation instead.' USING ERRCODE = '22023';
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 OR p_amount_paise > 999999999999 THEN
    RAISE EXCEPTION 'Amount must be between ₹0.01 and ₹9,99,99,99,999.99.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_title) < 1 OR char_length(v_title) > 120 THEN
    RAISE EXCEPTION 'Title must be between 1 and 120 characters.' USING ERRCODE = '22023';
  END IF;

  v_is_card_cashback := (v_tx.metadata->>'kind') = 'card_cashback';
  v_cb_kind := v_tx.metadata->>'cashback_kind';

  IF v_tx.tx_type = 'transfer' THEN
    IF p_account_id IS NULL OR p_to_account_id IS NULL OR p_account_id = p_to_account_id THEN
      RAISE EXCEPTION 'Select two distinct accounts for a transfer.' USING ERRCODE = '22023';
    END IF;
    IF p_account_id < p_to_account_id THEN v_id_1 := p_account_id; v_id_2 := p_to_account_id;
    ELSE v_id_1 := p_to_account_id; v_id_2 := p_account_id; END IF;
    PERFORM 1 FROM public.financial_accounts WHERE id = v_id_1 AND user_id = v_uid FOR UPDATE;
    PERFORM 1 FROM public.financial_accounts WHERE id = v_id_2 AND user_id = v_uid FOR UPDATE;
    SELECT * INTO v_src FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid;
    SELECT * INTO v_dst FROM public.financial_accounts WHERE id = p_to_account_id AND user_id = v_uid;
    IF v_src.id IS NULL OR v_dst.id IS NULL OR v_src.status <> 'active' OR v_dst.status <> 'active' THEN
      RAISE EXCEPTION 'Both transfer accounts must be active and owned by you.' USING ERRCODE = '42501';
    END IF;
    IF p_occurred_on < v_src.opening_balance_date OR p_occurred_on < v_dst.opening_balance_date THEN
      RAISE EXCEPTION 'Transfer date cannot precede either account''s opening balance date.' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF p_account_id IS NULL THEN
      RAISE EXCEPTION 'Please select an account.' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_src FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid FOR UPDATE;
    IF NOT FOUND OR v_src.status <> 'active' THEN
      RAISE EXCEPTION 'Account not found or archived.' USING ERRCODE = '42501';
    END IF;
    IF p_occurred_on < v_src.opening_balance_date THEN
      RAISE EXCEPTION 'Date is before %''s opening balance date (%).', v_src.name, v_src.opening_balance_date USING ERRCODE = '22023';
    END IF;

    IF v_tx.tx_type = 'income' THEN
      IF v_is_card_cashback THEN
        IF v_cb_kind IN ('card_cashback', 'statement_credit') AND v_src.account_type <> 'credit_card' THEN
          RAISE EXCEPTION 'Card cashback and statement credits must stay on a credit card account.' USING ERRCODE = '22023';
        ELSIF v_cb_kind = 'bank_cashback' AND v_src.account_class <> 'asset' THEN
          RAISE EXCEPTION 'Bank cashback must stay on an asset account.' USING ERRCODE = '22023';
        ELSIF v_src.account_class <> 'asset' AND v_src.account_type <> 'credit_card' THEN
          RAISE EXCEPTION 'Cashback/rewards can only be assigned to an asset account or credit card.' USING ERRCODE = '22023';
        END IF;
      ELSIF v_src.account_class <> 'asset' THEN
        RAISE EXCEPTION 'Regular income must be assigned to an asset account.' USING ERRCODE = '22023';
      END IF;
    ELSIF v_tx.tx_type IN ('expense', 'refund')
          AND v_src.account_class <> 'asset'
          AND v_src.account_type <> 'credit_card' THEN
      RAISE EXCEPTION 'Expenses and refunds can only be assigned to asset accounts or credit cards.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_tx.tx_type = 'income' THEN
    IF p_income_source_id IS NULL OR NOT app_private.can_use_income_source(p_income_source_id, v_uid) THEN
      RAISE EXCEPTION 'Please select a valid income source.' USING ERRCODE = '42501';
    END IF;
  ELSIF v_tx.tx_type = 'expense' THEN
    IF p_expense_category_id IS NULL OR NOT app_private.can_use_category(p_expense_category_id, v_uid) THEN
      RAISE EXCEPTION 'Please select a valid expense category.' USING ERRCODE = '42501';
    END IF;
    SELECT COALESCE(sum(amount_paise), 0)::bigint INTO v_refunded
    FROM public.ledger_transactions
    WHERE related_tx_id = v_tx.id AND tx_type = 'refund' AND status = 'posted';
    IF p_amount_paise < v_refunded THEN
      RAISE EXCEPTION 'Cannot lower expense below already-refunded amount.' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.ledger_transactions WHERE related_tx_id = v_tx.id AND tx_type = 'refund' AND status = 'posted' AND occurred_on < p_occurred_on) THEN
      RAISE EXCEPTION 'Cannot move expense date after a linked refund date.' USING ERRCODE = '22023';
    END IF;
    v_new_expense_id := v_tx.legacy_expense_id;
    IF v_new_expense_id IS NOT NULL THEN
      UPDATE public.expenses
      SET amount = (p_amount_paise::numeric / 100)::numeric(12, 2),
          category_id = p_expense_category_id,
          note = COALESCE(v_note, v_title),
          spent_on = p_occurred_on
      WHERE id = v_new_expense_id AND user_id = v_uid;
    END IF;
    UPDATE public.ledger_transactions
    SET expense_category_id = p_expense_category_id
    WHERE related_tx_id = v_tx.id AND tx_type = 'refund';
  ELSIF v_tx.tx_type = 'refund' THEN
    SELECT * INTO v_orig FROM public.ledger_transactions WHERE id = v_tx.related_tx_id AND user_id = v_uid FOR UPDATE;
    IF NOT FOUND OR v_orig.status <> 'posted' THEN
      RAISE EXCEPTION 'Linked original expense is missing or voided.' USING ERRCODE = '22023';
    END IF;
    IF p_occurred_on < v_orig.occurred_on THEN
      RAISE EXCEPTION 'Refund date cannot precede the original expense date (%).', v_orig.occurred_on USING ERRCODE = '22023';
    END IF;
    SELECT COALESCE(sum(amount_paise), 0)::bigint INTO v_refunded
    FROM public.ledger_transactions
    WHERE related_tx_id = v_orig.id AND tx_type = 'refund' AND status = 'posted' AND id <> v_tx.id;
    IF v_refunded + p_amount_paise > v_orig.amount_paise THEN
      RAISE EXCEPTION 'Cumulative refunds cannot exceed the original expense amount.' USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.ledger_audit_log (user_id, transaction_id, account_id, action, reason, old_values, new_values)
  VALUES (
    v_uid, v_tx.id, p_account_id, 'updated', NULLIF(btrim(COALESCE(p_reason, '')), ''),
    jsonb_build_object('amount_paise', v_tx.amount_paise, 'occurred_on', v_tx.occurred_on, 'title', v_tx.title, 'note', v_tx.note),
    jsonb_build_object('amount_paise', p_amount_paise, 'occurred_on', p_occurred_on, 'title', v_title, 'note', v_note)
  );

  UPDATE public.ledger_transactions
  SET amount_paise = p_amount_paise,
      occurred_on = p_occurred_on,
      title = v_title,
      note = v_note,
      expense_category_id = CASE WHEN v_tx.tx_type = 'expense' THEN p_expense_category_id ELSE v_tx.expense_category_id END,
      income_source_id = CASE WHEN v_tx.tx_type = 'income' THEN p_income_source_id ELSE NULL END,
      revision = v_tx.revision + 1
  WHERE id = v_tx.id;

  DELETE FROM public.ledger_postings WHERE transaction_id = v_tx.id;

  IF v_tx.tx_type = 'income' THEN
    INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
    VALUES (v_uid, v_tx.id, p_account_id, p_amount_paise, 'income_in');
  ELSIF v_tx.tx_type = 'expense' THEN
    INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
    VALUES (v_uid, v_tx.id, p_account_id, -p_amount_paise, 'expense_out');
  ELSIF v_tx.tx_type = 'transfer' THEN
    INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
    VALUES
      (v_uid, v_tx.id, p_account_id, -p_amount_paise, 'transfer_out'),
      (v_uid, v_tx.id, p_to_account_id, p_amount_paise, 'transfer_in');
  ELSIF v_tx.tx_type = 'refund' THEN
    INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
    VALUES (v_uid, v_tx.id, p_account_id, p_amount_paise, 'refund_in');
  END IF;

  RETURN v_tx.id;
END $$;

CREATE OR REPLACE FUNCTION public.void_ledger_transaction(
  p_tx_id uuid,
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
  v_old_expense_id uuid;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_tx FROM public.ledger_transactions WHERE id = p_tx_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_tx.status = 'voided' THEN
    RETURN v_tx.id;
  END IF;
  IF v_tx.payment_group_id IS NOT NULL THEN
    PERFORM public.void_payment_group(v_tx.payment_group_id, v_reason);
    RETURN v_tx.id;
  END IF;
  IF v_tx.tx_type = 'expense' AND EXISTS (
    SELECT 1 FROM public.ledger_transactions
    WHERE related_tx_id = v_tx.id AND tx_type = 'refund' AND status = 'posted'
  ) THEN
    RAISE EXCEPTION 'Void the linked refund(s) before voiding this expense.' USING ERRCODE = '22023';
  END IF;

  v_old_expense_id := v_tx.legacy_expense_id;

  UPDATE public.ledger_transactions
  SET status = 'voided',
      voided_at = now(),
      void_reason = v_reason,
      legacy_expense_id = NULL,
      revision = v_tx.revision + 1
  WHERE id = v_tx.id;

  IF v_old_expense_id IS NOT NULL THEN
    UPDATE public.wishlist_items
    SET status = 'planned', bought_expense_id = NULL
    WHERE bought_expense_id = v_old_expense_id AND user_id = v_uid;

    DELETE FROM public.expenses WHERE id = v_old_expense_id AND user_id = v_uid;
  END IF;

  INSERT INTO public.ledger_audit_log (user_id, transaction_id, action, reason, old_values, new_values)
  VALUES (
    v_uid, v_tx.id, 'voided', v_reason,
    jsonb_build_object('status', 'posted', 'amount_paise', v_tx.amount_paise, 'tx_type', v_tx.tx_type),
    jsonb_build_object('status', 'voided')
  );

  RETURN v_tx.id;
END $$;

-- E. Harden mark_wishlist_bought (exact same signature; blocks loan/receivable accounts)
CREATE OR REPLACE FUNCTION public.mark_wishlist_bought(
  item uuid,
  log_expense boolean DEFAULT false,
  expense_category uuid DEFAULT NULL,
  spent date DEFAULT NULL,
  account_id uuid DEFAULT NULL,
  client_request_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_item public.wishlist_items%ROWTYPE;
  v_category uuid;
  v_spent date;
  v_expense_id uuid := NULL;
  v_acct public.financial_accounts%ROWTYPE;
  v_amount_paise bigint;
  v_tx_id uuid;
  v_req_id text := NULLIF(btrim(COALESCE(client_request_id, '')), '');
  v_fp text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_item
  FROM public.wishlist_items
  WHERE id = item AND user_id = v_uid AND status = 'planned'
  FOR UPDATE;

  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.wishlist_items WHERE id = item AND user_id = v_uid) THEN
      RAISE EXCEPTION 'Wishlist item is not in planned status' USING ERRCODE = 'check_violation';
    ELSE
      RAISE EXCEPTION 'Wishlist item not found or unauthorized' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  IF log_expense THEN
    v_category := COALESCE(expense_category, v_item.category_id);
    IF v_category IS NULL OR NOT app_private.can_use_category(v_category, v_uid) THEN
      RAISE EXCEPTION 'Valid category is required to log an expense' USING ERRCODE = 'check_violation';
    END IF;
    v_spent := COALESCE(spent, (now() AT TIME ZONE 'Asia/Kolkata')::date);
    v_amount_paise := round(v_item.price * 100)::bigint;
    IF v_amount_paise <= 0 OR v_amount_paise > 999999999999 THEN
      RAISE EXCEPTION 'Item price is out of supported range' USING ERRCODE = '22023';
    END IF;

    IF account_id IS NOT NULL THEN
      SELECT * INTO v_acct FROM public.financial_accounts WHERE id = account_id AND user_id = v_uid FOR UPDATE;
      IF NOT FOUND OR v_acct.status <> 'active' THEN
        RAISE EXCEPTION 'Account not found or archived.' USING ERRCODE = '42501';
      END IF;
      IF v_acct.account_class <> 'asset' AND v_acct.account_type <> 'credit_card' THEN
        RAISE EXCEPTION 'Wishlist purchases must use an asset account or credit card.' USING ERRCODE = '22023';
      END IF;
      IF v_spent < v_acct.opening_balance_date THEN
        RAISE EXCEPTION 'Purchase date is before %''s opening balance date (%).', v_acct.name, v_acct.opening_balance_date USING ERRCODE = '22023';
      END IF;
    END IF;

    INSERT INTO public.expenses (user_id, category_id, amount, note, spent_on, is_demo)
    VALUES (v_uid, v_category, (v_amount_paise::numeric / 100)::numeric(12, 2), v_item.name, v_spent, false)
    RETURNING id INTO v_expense_id;

    IF v_req_id IS NOT NULL THEN
      v_fp := encode(sha256(convert_to(jsonb_build_object(
        'wishlist_item', v_item.id, 'amount_paise', v_amount_paise, 'spent', v_spent, 'account_id', account_id
      )::text, 'UTF8')), 'hex');
    END IF;

    INSERT INTO public.ledger_transactions (
      user_id, tx_type, status, occurred_on, amount_paise, currency, title, note,
      expense_category_id, legacy_expense_id, client_request_id, request_fingerprint, is_demo
    )
    VALUES (
      v_uid, 'expense', 'posted', v_spent, v_amount_paise, 'INR', left(v_item.name, 120), 'Plan to buy purchase',
      v_category, v_expense_id, v_req_id, v_fp, false
    )
    RETURNING id INTO v_tx_id;

    IF account_id IS NOT NULL THEN
      INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
      VALUES (v_uid, v_tx_id, account_id, -v_amount_paise, 'expense_out');
    END IF;

    INSERT INTO public.ledger_audit_log (user_id, transaction_id, account_id, action, new_values)
    VALUES (v_uid, v_tx_id, account_id, 'created', jsonb_build_object('source', 'wishlist', 'item_id', v_item.id, 'amount_paise', v_amount_paise));
  END IF;

  UPDATE public.wishlist_items
  SET status = 'bought', bought_expense_id = v_expense_id
  WHERE id = item AND user_id = v_uid;

  RETURN v_expense_id;
END $$;

-- Explicit least-privilege RPC grants (applied remotely during Phase 2E deployment)
REVOKE EXECUTE ON FUNCTION public.void_payment_group(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_payment_group(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.record_ledger_transaction(
  public.ledger_tx_type, bigint, date, text, uuid, uuid, uuid, uuid, uuid, uuid, text, text, jsonb
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_ledger_transaction(
  public.ledger_tx_type, bigint, date, text, uuid, uuid, uuid, uuid, uuid, uuid, text, text, jsonb
) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.update_ledger_transaction(
  uuid, bigint, date, text, uuid, uuid, uuid, uuid, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_ledger_transaction(
  uuid, bigint, date, text, uuid, uuid, uuid, uuid, text, text
) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.void_ledger_transaction(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_ledger_transaction(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.mark_wishlist_bought(
  uuid, boolean, uuid, date, uuid, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_wishlist_bought(
  uuid, boolean, uuid, date, uuid, text
) TO authenticated;
