-- See applied Phase 3B RPC migration (updated cleanly in 20261230133030_phase3b_investments_loss_fix.sql)
-- Remote version: 20261230082158 (phase3b_investments_rpcs)
CREATE OR REPLACE FUNCTION public.create_investment_holding(
  p_symbol text,
  p_name text,
  p_asset_kind text,
  p_quantity_micros bigint,
  p_cost_basis_paise bigint,
  p_current_price_paise bigint,
  p_occurred_on date DEFAULT NULL,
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
  v_sym text := upper(btrim(COALESCE(p_symbol, '')));
  v_name text := btrim(COALESCE(p_name, ''));
  v_req_id text := NULLIF(btrim(COALESCE(p_client_request_id, '')), '');
  v_existing uuid;
  v_acct_id uuid;
  v_holding_id uuid;
  v_tx_id uuid := NULL;
  v_opening bigint := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501'; END IF;
  IF char_length(v_sym) < 1 OR char_length(v_sym) > 32 THEN RAISE EXCEPTION 'Symbol must be between 1 and 32 characters.' USING ERRCODE = '22023'; END IF;
  IF char_length(v_name) < 1 OR char_length(v_name) > 120 THEN RAISE EXCEPTION 'Name must be between 1 and 120 characters.' USING ERRCODE = '22023'; END IF;
  IF p_quantity_micros IS NULL OR p_quantity_micros <= 0 THEN RAISE EXCEPTION 'Quantity must be greater than zero.' USING ERRCODE = '22023'; END IF;
  IF p_cost_basis_paise IS NULL OR p_cost_basis_paise < 0 OR p_current_price_paise IS NULL OR p_current_price_paise < 0 THEN RAISE EXCEPTION 'Cost basis and price cannot be negative.' USING ERRCODE = '22023'; END IF;
  IF v_req_id IS NOT NULL THEN
    SELECT holding_id INTO v_existing FROM public.investment_events WHERE user_id = v_uid AND client_request_id = v_req_id;
    IF FOUND THEN RETURN v_existing; END IF;
  END IF;
  IF p_cash_account_id IS NULL THEN v_opening := p_cost_basis_paise; END IF;
  INSERT INTO public.financial_accounts (user_id, name, account_type, account_class, currency, opening_balance_paise, opening_balance_date, institution_name, description, status)
  VALUES (v_uid, left(v_sym || ' · ' || v_name, 60), 'investment_account', 'investment', 'INR', v_opening, v_date, v_sym, NULLIF(btrim(COALESCE(p_note, '')), ''), 'active')
  RETURNING id INTO v_acct_id;
  INSERT INTO public.investment_holdings (user_id, account_id, symbol, name, asset_kind, quantity_micros, cost_basis_paise, current_price_paise, last_valued_on, status, note)
  VALUES (v_uid, v_acct_id, v_sym, v_name, p_asset_kind, p_quantity_micros, p_cost_basis_paise, p_current_price_paise, v_date, 'active', NULLIF(btrim(COALESCE(p_note, '')), ''))
  RETURNING id INTO v_holding_id;
  IF p_cash_account_id IS NOT NULL AND p_cost_basis_paise > 0 THEN
    v_tx_id := public.record_ledger_transaction('transfer'::public.ledger_tx_type, p_cost_basis_paise, v_date, 'Buy · ' || v_sym, p_cash_account_id, v_acct_id, NULL, NULL, NULL, NULL, p_note, CASE WHEN v_req_id IS NOT NULL THEN v_req_id || ':buy' ELSE NULL END, jsonb_build_object('investment_holding_id', v_holding_id::text, 'event_kind', 'buy'));
  END IF;
  INSERT INTO public.investment_events (user_id, holding_id, event_kind, occurred_on, quantity_micros, unit_price_paise, amount_paise, cash_account_id, ledger_tx_id, client_request_id, note)
  VALUES (v_uid, v_holding_id, CASE WHEN p_cash_account_id IS NULL THEN 'opening' ELSE 'buy' END, v_date, p_quantity_micros, p_current_price_paise, p_cost_basis_paise, p_cash_account_id, v_tx_id, v_req_id, NULLIF(btrim(COALESCE(p_note, '')), ''));
  RETURN v_holding_id;
END $$;

REVOKE ALL ON FUNCTION public.create_investment_holding(text, text, text, bigint, bigint, bigint, date, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_investment_holding(text, text, text, bigint, bigint, bigint, date, uuid, text, text) TO authenticated;
