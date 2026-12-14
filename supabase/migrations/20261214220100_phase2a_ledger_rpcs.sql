
-- --------------------------------------------------------------------
-- 9. Atomic RPCs (explicit auth.uid(), ownership, idempotency, locking)
-- --------------------------------------------------------------------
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
  v_meta jsonb := COALESCE(p_metadata, '{}'::jsonb);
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

  -- Deterministic idempotency fingerprint (prevents reusing a key with different data)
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

  -- Lock accounts in deterministic UUID order to prevent transfer deadlocks
  IF p_tx_type = 'transfer' THEN
    IF p_account_id IS NULL OR p_to_account_id IS NULL OR p_account_id = p_to_account_id THEN
      RAISE EXCEPTION 'Select two distinct accounts for a transfer.' USING ERRCODE = '22023';
    END IF;
    IF p_account_id < p_to_account_id THEN
      v_id_1 := p_account_id; v_id_2 := p_to_account_id;
    ELSE
      v_id_1 := p_to_account_id; v_id_2 := p_account_id;
    END IF;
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
  END IF;

  -- Type-specific validations & synced expense compatibility write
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
      v_uid,
      p_expense_category_id,
      p_group_id,
      (p_amount_paise::numeric / 100)::numeric(12,2),
      COALESCE(v_note, v_title),
      p_occurred_on,
      false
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
    CASE
      WHEN p_tx_type = 'expense' THEN p_expense_category_id
      WHEN p_tx_type = 'refund' THEN v_orig.expense_category_id
      ELSE NULL
    END,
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

REVOKE ALL ON FUNCTION public.record_ledger_transaction(public.ledger_tx_type, bigint, date, text, uuid, uuid, uuid, uuid, uuid, uuid, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_ledger_transaction(public.ledger_tx_type, bigint, date, text, uuid, uuid, uuid, uuid, uuid, uuid, text, text, jsonb) TO authenticated, service_role;

-- Update existing posted transaction atomically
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
  IF v_tx.tx_type = 'adjustment' THEN
    RAISE EXCEPTION 'Balance adjustments cannot be edited. Record a new reconciliation instead.' USING ERRCODE = '22023';
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 OR p_amount_paise > 999999999999 THEN
    RAISE EXCEPTION 'Amount must be between ₹0.01 and ₹9,99,99,99,999.99.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_title) < 1 OR char_length(v_title) > 120 THEN
    RAISE EXCEPTION 'Title must be between 1 and 120 characters.' USING ERRCODE = '22023';
  END IF;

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
      SET amount = (p_amount_paise::numeric / 100)::numeric(12,2),
          category_id = p_expense_category_id,
          note = COALESCE(v_note, v_title),
          spent_on = p_occurred_on
      WHERE id = v_new_expense_id AND user_id = v_uid;
    END IF;
    -- Keep linked refund category aligned with original expense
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

REVOKE ALL ON FUNCTION public.update_ledger_transaction(uuid, bigint, date, text, uuid, uuid, uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_ledger_transaction(uuid, bigint, date, text, uuid, uuid, uuid, uuid, text, text) TO authenticated, service_role;

-- Void transaction (preserves audit record + idempotency key; updates budgets & wishlist cleanly)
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
    -- Keep wishlist purchase state consistent if this expense came from Plan to buy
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

REVOKE ALL ON FUNCTION public.void_ledger_transaction(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_ledger_transaction(uuid, text) TO authenticated, service_role;

-- Explicit account balance reconciliation
CREATE OR REPLACE FUNCTION public.reconcile_account_balance(
  p_account_id uuid,
  p_actual_balance_paise bigint,
  p_occurred_on date DEFAULT NULL,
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
  v_current bigint;
  v_diff bigint;
  v_date date := COALESCE(p_occurred_on, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_req_id text := NULLIF(btrim(COALESCE(p_client_request_id, '')), '');
  v_fp text;
  v_existing public.ledger_transactions%ROWTYPE;
  v_tx_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF p_actual_balance_paise IS NULL OR abs(p_actual_balance_paise) > 999999999999 THEN
    RAISE EXCEPTION 'Balance is out of allowed range.' USING ERRCODE = '22023';
  END IF;

  IF v_req_id IS NOT NULL THEN
    v_fp := encode(sha256(convert_to(jsonb_build_object(
      'account_id', p_account_id,
      'actual_balance_paise', p_actual_balance_paise,
      'occurred_on', v_date,
      'note', NULLIF(btrim(COALESCE(p_note, '')), '')
    )::text, 'UTF8')), 'hex');
    SELECT * INTO v_existing FROM public.ledger_transactions WHERE user_id = v_uid AND client_request_id = v_req_id;
    IF FOUND THEN
      IF v_existing.request_fingerprint IS DISTINCT FROM v_fp THEN
        RAISE EXCEPTION 'Idempotency key reused with different reconciliation details.' USING ERRCODE = '22023';
      END IF;
      RETURN v_existing.id;
    END IF;
  END IF;

  SELECT * INTO v_acct FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND OR v_acct.status <> 'active' THEN
    RAISE EXCEPTION 'Account not found or archived.' USING ERRCODE = '42501';
  END IF;
  IF v_date < v_acct.opening_balance_date THEN
    RAISE EXCEPTION 'Reconciliation date cannot be before opening balance date (%).', v_acct.opening_balance_date USING ERRCODE = '22023';
  END IF;

  SELECT (v_acct.opening_balance_paise + COALESCE(sum(p.signed_amount_paise) FILTER (WHERE t.status = 'posted' AND NOT t.is_demo), 0))::bigint
    INTO v_current
  FROM public.ledger_postings p
  JOIN public.ledger_transactions t ON t.id = p.transaction_id
  WHERE p.account_id = v_acct.id;

  v_diff := p_actual_balance_paise - v_current;
  IF v_diff = 0 THEN
    RETURN NULL;
  END IF;
  IF abs(v_diff) > 999999999999 THEN
    RAISE EXCEPTION 'Adjustment magnitude exceeds limit.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.ledger_transactions (
    user_id, tx_type, status, occurred_on, amount_paise, currency, title, note,
    client_request_id, request_fingerprint, is_demo, metadata
  )
  VALUES (
    v_uid, 'adjustment', 'posted', v_date, abs(v_diff), 'INR',
    CASE WHEN v_diff > 0 THEN 'Balance adjustment (increase)' ELSE 'Balance adjustment (decrease)' END,
    NULLIF(btrim(COALESCE(p_note, '')), ''),
    v_req_id, v_fp, false,
    jsonb_build_object('previous_balance_paise', v_current, 'target_balance_paise', p_actual_balance_paise)
  )
  RETURNING id INTO v_tx_id;

  INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
  VALUES (v_uid, v_tx_id, v_acct.id, v_diff, 'adjustment');

  INSERT INTO public.ledger_audit_log (user_id, transaction_id, account_id, action, reason, old_values, new_values)
  VALUES (
    v_uid, v_tx_id, v_acct.id, 'reconciled', NULLIF(btrim(COALESCE(p_note, '')), ''),
    jsonb_build_object('balance_paise', v_current),
    jsonb_build_object('balance_paise', p_actual_balance_paise, 'diff_paise', v_diff)
  );

  RETURN v_tx_id;
END $$;

REVOKE ALL ON FUNCTION public.reconcile_account_balance(uuid, bigint, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reconcile_account_balance(uuid, bigint, date, text, text) TO authenticated, service_role;

-- Archive / restore accounts safely
CREATE OR REPLACE FUNCTION public.set_financial_account_status(
  p_account_id uuid,
  p_status public.account_status
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_acct public.financial_accounts%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_acct FROM public.financial_accounts WHERE id = p_account_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_acct.status = p_status THEN
    RETURN;
  END IF;
  UPDATE public.financial_accounts SET status = p_status WHERE id = v_acct.id;
  INSERT INTO public.ledger_audit_log (user_id, account_id, action, old_values, new_values)
  VALUES (
    v_uid, v_acct.id,
    CASE WHEN p_status = 'archived' THEN 'archived' ELSE 'restored' END,
    jsonb_build_object('status', v_acct.status),
    jsonb_build_object('status', p_status)
  );
END $$;

REVOKE ALL ON FUNCTION public.set_financial_account_status(uuid, public.account_status) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_financial_account_status(uuid, public.account_status) TO authenticated, service_role;

-- --------------------------------------------------------------------
-- 10. Single conflict-free mark_wishlist_bought (replaces 4-arg version)
-- --------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.mark_wishlist_bought(uuid, boolean, uuid, date);

CREATE OR REPLACE FUNCTION public.mark_wishlist_bought(
  item uuid,
  log_expense boolean DEFAULT false,
  expense_category uuid DEFAULT NULL::uuid,
  spent date DEFAULT NULL::date,
  account_id uuid DEFAULT NULL::uuid,
  client_request_id text DEFAULT NULL::text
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
      IF v_spent < v_acct.opening_balance_date THEN
        RAISE EXCEPTION 'Purchase date is before %''s opening balance date (%).', v_acct.name, v_acct.opening_balance_date USING ERRCODE = '22023';
      END IF;
    END IF;

    INSERT INTO public.expenses (user_id, category_id, amount, note, spent_on, is_demo)
    VALUES (v_uid, v_category, (v_amount_paise::numeric / 100)::numeric(12,2), v_item.name, v_spent, false)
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
END;
$$;

REVOKE ALL ON FUNCTION public.mark_wishlist_bought(uuid, boolean, uuid, date, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_wishlist_bought(uuid, boolean, uuid, date, uuid, text) TO authenticated, service_role;

-- --------------------------------------------------------------------
-- 11. Demo data RPCs (strictly is_demo = true; zero impact on real balances)
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.seed_demo_expenses(p_rows jsonb)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row jsonb;
  v_cat uuid;
  v_amt bigint;
  v_on date;
  v_note text;
  v_exp_id uuid;
  v_count int := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 50 THEN
    RAISE EXCEPTION 'Invalid demo payload.' USING ERRCODE = '22023';
  END IF;
  FOR v_row IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_cat := (v_row->>'category_id')::uuid;
    v_amt := round((v_row->>'amount')::numeric * 100)::bigint;
    v_on := (v_row->>'spent_on')::date;
    v_note := left(btrim(COALESCE(v_row->>'note', 'Demo expense')), 120);
    IF NOT app_private.can_use_category(v_cat, v_uid) THEN
      RAISE EXCEPTION 'Invalid category in demo data.' USING ERRCODE = '42501';
    END IF;
    IF v_amt <= 0 OR v_amt > 999999999999 THEN
      RAISE EXCEPTION 'Invalid amount in demo data.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.expenses (user_id, category_id, amount, note, spent_on, is_demo)
    VALUES (v_uid, v_cat, (v_amt::numeric / 100)::numeric(12,2), v_note, v_on, true)
    RETURNING id INTO v_exp_id;

    INSERT INTO public.ledger_transactions (
      user_id, tx_type, status, occurred_on, amount_paise, currency, title, note,
      expense_category_id, legacy_expense_id, is_demo
    )
    VALUES (
      v_uid, 'expense', 'posted', v_on, v_amt, 'INR', v_note, v_note,
      v_cat, v_exp_id, true
    );
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END $$;

REVOKE ALL ON FUNCTION public.seed_demo_expenses(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seed_demo_expenses(jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.clear_demo_expenses()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_count int;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.ledger_transactions WHERE user_id = v_uid AND is_demo = true;
  DELETE FROM public.expenses WHERE user_id = v_uid AND is_demo = true;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;

REVOKE ALL ON FUNCTION public.clear_demo_expenses() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_demo_expenses() TO authenticated, service_role;

-- --------------------------------------------------------------------
-- 12. Backfill pre-existing legacy expenses (0 postings, never fabricates balances)
-- --------------------------------------------------------------------
INSERT INTO public.ledger_transactions (
  user_id, tx_type, status, occurred_on, amount_paise, currency, title, note,
  expense_category_id, legacy_expense_id, is_demo, created_at
)
SELECT
  e.user_id,
  'expense'::public.ledger_tx_type,
  'posted'::public.ledger_tx_status,
  e.spent_on,
  round(e.amount * 100)::bigint,
  'INR',
  left(COALESCE(NULLIF(btrim(e.note), ''), 'Expense'), 120),
  e.note,
  e.category_id,
  e.id,
  e.is_demo,
  e.created_at
FROM public.expenses e
LEFT JOIN public.ledger_transactions t ON t.legacy_expense_id = e.id
WHERE t.id IS NULL;
