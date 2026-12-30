CREATE OR REPLACE FUNCTION public.record_investment_trade(
  p_holding_id uuid,
  p_event_kind text,
  p_occurred_on date,
  p_quantity_micros bigint DEFAULT 0,
  p_amount_paise bigint DEFAULT 0,
  p_unit_price_paise bigint DEFAULT 0,
  p_cash_account_id uuid DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_client_request_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_date date := COALESCE(p_occurred_on, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_req_id text := NULLIF(btrim(COALESCE(p_client_request_id, '')), '');
  v_h public.investment_holdings%ROWTYPE;
  v_event_id uuid;
  v_tx_id uuid := NULL;
  v_loss_tx_id uuid := NULL;
  v_loss_exp_id uuid := NULL;
  v_cost_removed bigint := 0;
  v_realized bigint := 0;
  v_transfer_paise bigint := 0;
  v_gain_src uuid;
  v_loss_cat uuid;
  v_div_src uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501'; END IF;
  IF p_event_kind NOT IN ('buy', 'sell', 'dividend', 'valuation') THEN RAISE EXCEPTION 'Invalid investment event kind.' USING ERRCODE = '22023'; END IF;
  IF v_req_id IS NOT NULL THEN
    SELECT id INTO v_event_id FROM public.investment_events WHERE user_id = v_uid AND client_request_id = v_req_id;
    IF FOUND THEN RETURN v_event_id; END IF;
  END IF;
  SELECT * INTO v_h FROM public.investment_holdings WHERE id = p_holding_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Investment holding not found.' USING ERRCODE = 'P0002'; END IF;

  IF p_event_kind = 'valuation' THEN
    IF p_unit_price_paise IS NULL OR p_unit_price_paise < 0 THEN RAISE EXCEPTION 'Price cannot be negative.' USING ERRCODE = '22023'; END IF;
    UPDATE public.investment_holdings SET current_price_paise = p_unit_price_paise, last_valued_on = GREATEST(last_valued_on, v_date) WHERE id = v_h.id;
  ELSIF p_event_kind = 'buy' THEN
    IF p_quantity_micros <= 0 OR p_amount_paise <= 0 THEN RAISE EXCEPTION 'Buy quantity and total cost must be positive.' USING ERRCODE = '22023'; END IF;
    IF p_cash_account_id IS NOT NULL THEN
      v_tx_id := public.record_ledger_transaction('transfer'::public.ledger_tx_type, p_amount_paise, v_date, 'Buy · ' || v_h.symbol, p_cash_account_id, v_h.account_id, NULL, NULL, NULL, NULL, p_note, CASE WHEN v_req_id IS NOT NULL THEN v_req_id || ':buy' ELSE NULL END, jsonb_build_object('investment_holding_id', v_h.id::text, 'event_kind', 'buy'));
    ELSE
      UPDATE public.financial_accounts SET opening_balance_paise = opening_balance_paise + p_amount_paise WHERE id = v_h.account_id AND NOT EXISTS (SELECT 1 FROM public.ledger_postings WHERE account_id = v_h.account_id);
    END IF;
    UPDATE public.investment_holdings
    SET quantity_micros = quantity_micros + p_quantity_micros,
        cost_basis_paise = cost_basis_paise + p_amount_paise,
        current_price_paise = CASE WHEN p_unit_price_paise > 0 THEN p_unit_price_paise ELSE current_price_paise END,
        last_valued_on = CASE WHEN p_unit_price_paise > 0 THEN GREATEST(last_valued_on, v_date) ELSE last_valued_on END
    WHERE id = v_h.id;
  ELSIF p_event_kind = 'sell' THEN
    IF p_quantity_micros <= 0 OR p_quantity_micros > v_h.quantity_micros THEN RAISE EXCEPTION 'Sell quantity must be between 0 and held units.' USING ERRCODE = '22023'; END IF;
    IF p_amount_paise < 0 THEN RAISE EXCEPTION 'Sale proceeds cannot be negative.' USING ERRCODE = '22023'; END IF;
    v_cost_removed := CASE WHEN p_quantity_micros = v_h.quantity_micros THEN v_h.cost_basis_paise ELSE round((v_h.cost_basis_paise::numeric * p_quantity_micros::numeric) / v_h.quantity_micros::numeric)::bigint END;
    v_realized := p_amount_paise - v_cost_removed;
    v_transfer_paise := LEAST(p_amount_paise, v_cost_removed);
    IF p_cash_account_id IS NOT NULL THEN
      IF v_transfer_paise > 0 THEN
        v_tx_id := public.record_ledger_transaction('transfer'::public.ledger_tx_type, v_transfer_paise, v_date, 'Sell principal · ' || v_h.symbol, v_h.account_id, p_cash_account_id, NULL, NULL, NULL, NULL, p_note, CASE WHEN v_req_id IS NOT NULL THEN v_req_id || ':sell_prin' ELSE NULL END, jsonb_build_object('investment_holding_id', v_h.id::text, 'event_kind', 'sell'));
      END IF;
      IF v_realized > 0 THEN
        SELECT id INTO v_gain_src FROM public.income_sources WHERE user_id IS NULL AND lower(btrim(name)) = 'realized capital gains' LIMIT 1;
        PERFORM public.record_ledger_transaction('income'::public.ledger_tx_type, v_realized, v_date, 'Capital gain · ' || v_h.symbol, p_cash_account_id, NULL, NULL, v_gain_src, NULL, NULL, p_note, CASE WHEN v_req_id IS NOT NULL THEN v_req_id || ':sell_gain' ELSE NULL END, jsonb_build_object('investment_holding_id', v_h.id::text, 'event_kind', 'realized_gain'));
      ELSIF v_realized < 0 THEN
        SELECT id INTO v_loss_cat FROM public.categories WHERE user_id IS NULL AND lower(btrim(name)) = 'investment loss' LIMIT 1;
        INSERT INTO public.expenses (user_id, category_id, amount, note, spent_on, is_demo)
        VALUES (v_uid, v_loss_cat, (abs(v_realized)::numeric / 100)::numeric(12, 2), COALESCE(NULLIF(btrim(COALESCE(p_note, '')), ''), 'Investment loss · ' || v_h.symbol), v_date, false)
        RETURNING id INTO v_loss_exp_id;
        INSERT INTO public.ledger_transactions (user_id, tx_type, status, occurred_on, amount_paise, currency, title, note, expense_category_id, legacy_expense_id, client_request_id, metadata)
        VALUES (v_uid, 'expense', 'posted', v_date, abs(v_realized), 'INR', 'Investment loss · ' || v_h.symbol, NULLIF(btrim(COALESCE(p_note, '')), ''), v_loss_cat, v_loss_exp_id, CASE WHEN v_req_id IS NOT NULL THEN v_req_id || ':sell_loss' ELSE NULL END, jsonb_build_object('investment_holding_id', v_h.id::text, 'event_kind', 'realized_loss'))
        RETURNING id INTO v_loss_tx_id;
        INSERT INTO public.ledger_postings (user_id, transaction_id, account_id, signed_amount_paise, posting_role)
        VALUES (v_uid, v_loss_tx_id, v_h.account_id, -abs(v_realized), 'expense_out');
        INSERT INTO public.ledger_audit_log (user_id, transaction_id, account_id, action, new_values)
        VALUES (v_uid, v_loss_tx_id, v_h.account_id, 'created', jsonb_build_object('event_kind', 'realized_loss', 'amount_paise', abs(v_realized)));
      END IF;
    END IF;
    UPDATE public.investment_holdings
    SET quantity_micros = quantity_micros - p_quantity_micros,
        cost_basis_paise = cost_basis_paise - v_cost_removed,
        current_price_paise = CASE WHEN p_unit_price_paise > 0 THEN p_unit_price_paise ELSE current_price_paise END,
        last_valued_on = CASE WHEN p_unit_price_paise > 0 THEN GREATEST(last_valued_on, v_date) ELSE last_valued_on END
    WHERE id = v_h.id;
  ELSIF p_event_kind = 'dividend' THEN
    IF p_amount_paise <= 0 OR p_cash_account_id IS NULL THEN RAISE EXCEPTION 'Dividend requires a positive amount and receiving bank/cash account.' USING ERRCODE = '22023'; END IF;
    SELECT id INTO v_div_src FROM public.income_sources WHERE user_id IS NULL AND lower(btrim(name)) = 'dividends & interest' LIMIT 1;
    v_tx_id := public.record_ledger_transaction('income'::public.ledger_tx_type, p_amount_paise, v_date, 'Dividend · ' || v_h.symbol, p_cash_account_id, NULL, NULL, v_div_src, NULL, NULL, p_note, CASE WHEN v_req_id IS NOT NULL THEN v_req_id || ':div' ELSE NULL END, jsonb_build_object('investment_holding_id', v_h.id::text, 'event_kind', 'dividend'));
  END IF;

  INSERT INTO public.investment_events (user_id, holding_id, event_kind, occurred_on, quantity_micros, unit_price_paise, amount_paise, realized_gain_paise, cash_account_id, ledger_tx_id, client_request_id, note)
  VALUES (v_uid, v_h.id, p_event_kind, v_date, COALESCE(p_quantity_micros, 0), COALESCE(p_unit_price_paise, 0), COALESCE(p_amount_paise, 0), v_realized, p_cash_account_id, v_tx_id, v_req_id, NULLIF(btrim(COALESCE(p_note, '')), ''))
  RETURNING id INTO v_event_id;
  RETURN v_event_id;
END $$;

REVOKE ALL ON FUNCTION public.record_investment_trade(uuid, text, date, bigint, bigint, bigint, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_investment_trade(uuid, text, date, bigint, bigint, bigint, uuid, text, text) TO authenticated;
