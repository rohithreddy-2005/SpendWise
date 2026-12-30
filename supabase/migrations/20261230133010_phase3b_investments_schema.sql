CREATE OR REPLACE FUNCTION app_private.expected_account_class(p_type public.account_type)
RETURNS public.account_class
LANGUAGE sql
IMMUTABLE
SET search_path = 'public', 'pg_catalog'
AS $$
  SELECT CASE p_type
    WHEN 'credit_card'::public.account_type THEN 'liability'::public.account_class
    WHEN 'loan_payable'::public.account_type THEN 'liability'::public.account_class
    WHEN 'personal_debt'::public.account_type THEN 'liability'::public.account_class
    WHEN 'loan_receivable'::public.account_type THEN 'receivable'::public.account_class
    WHEN 'investment_account'::public.account_type THEN 'investment'::public.account_class
    ELSE 'asset'::public.account_class
  END;
$$;

INSERT INTO public.income_sources (user_id, name, icon, sort_order)
SELECT NULL, v.name, v.icon, v.sort_order
FROM (VALUES
  ('Dividends & Interest', 'TrendingUp', 88),
  ('Realized Capital Gains', 'ArrowUpRight', 89)
) AS v(name, icon, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.income_sources s
  WHERE s.user_id IS NULL AND lower(btrim(s.name)) = lower(btrim(v.name))
);

INSERT INTO public.categories (user_id, name, icon, sort_order)
SELECT NULL, 'Investment Loss', 'TrendingDown', 97
WHERE NOT EXISTS (
  SELECT 1 FROM public.categories c
  WHERE c.user_id IS NULL AND lower(btrim(c.name)) = 'investment loss'
);

ALTER TABLE public.user_preferences
  ALTER COLUMN enabled_modules
  SET DEFAULT jsonb_build_object(
    'accounts', true,
    'budgets', true,
    'reports', true,
    'wishlist', true,
    'insights', true,
    'friends', true,
    'rewards', true,
    'cards', false,
    'loans', false,
    'recurring', false,
    'investments', false
  );

CREATE TABLE IF NOT EXISTS public.investment_holdings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  symbol text NOT NULL CHECK (char_length(btrim(symbol)) BETWEEN 1 AND 32),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  asset_kind text NOT NULL CHECK (
    asset_kind IN ('equity', 'mutual_fund', 'etf', 'gold', 'bond', 'fd', 'ppf_epf', 'crypto', 'other')
  ),
  quantity_micros bigint NOT NULL DEFAULT 0 CHECK (quantity_micros >= 0 AND quantity_micros <= 999999999999000),
  cost_basis_paise bigint NOT NULL DEFAULT 0 CHECK (cost_basis_paise >= 0 AND cost_basis_paise <= 999999999999),
  current_price_paise bigint NOT NULL DEFAULT 0 CHECK (current_price_paise >= 0 AND current_price_paise <= 999999999999),
  last_valued_on date NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  note text CHECK (note IS NULL OR char_length(note) <= 280),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT investment_holdings_id_user_uniq UNIQUE (id, user_id),
  CONSTRAINT investment_holdings_account_fk
    FOREIGN KEY (account_id, user_id)
    REFERENCES public.financial_accounts(id, user_id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS investment_holdings_user_idx ON public.investment_holdings (user_id, status);
CREATE INDEX IF NOT EXISTS investment_holdings_acct_user_idx ON public.investment_holdings (account_id, user_id);

ALTER TABLE public.investment_holdings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.investment_holdings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.investment_holdings TO authenticated;
CREATE POLICY investment_holdings_select_own ON public.investment_holdings FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.investment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  holding_id uuid NOT NULL,
  event_kind text NOT NULL CHECK (event_kind IN ('opening', 'buy', 'sell', 'dividend', 'valuation')),
  occurred_on date NOT NULL,
  quantity_micros bigint NOT NULL DEFAULT 0 CHECK (quantity_micros >= 0),
  unit_price_paise bigint NOT NULL DEFAULT 0 CHECK (unit_price_paise >= 0),
  amount_paise bigint NOT NULL DEFAULT 0 CHECK (amount_paise >= 0),
  realized_gain_paise bigint NOT NULL DEFAULT 0,
  cash_account_id uuid,
  ledger_tx_id uuid REFERENCES public.ledger_transactions(id) ON DELETE SET NULL,
  client_request_id text CHECK (client_request_id IS NULL OR char_length(client_request_id) BETWEEN 1 AND 128),
  note text CHECK (note IS NULL OR char_length(note) <= 280),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT investment_events_holding_fk
    FOREIGN KEY (holding_id, user_id)
    REFERENCES public.investment_holdings(id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT investment_events_cash_acct_fk
    FOREIGN KEY (cash_account_id, user_id)
    REFERENCES public.financial_accounts(id, user_id)
    ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS investment_events_idem_uidx ON public.investment_events (user_id, client_request_id) WHERE client_request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS investment_events_holding_user_idx ON public.investment_events (holding_id, user_id, occurred_on DESC);
CREATE INDEX IF NOT EXISTS investment_events_cash_acct_user_idx ON public.investment_events (cash_account_id, user_id) WHERE cash_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS investment_events_ledger_tx_idx ON public.investment_events (ledger_tx_id) WHERE ledger_tx_id IS NOT NULL;

ALTER TABLE public.investment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.investment_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.investment_events TO authenticated;
CREATE POLICY investment_events_select_own ON public.investment_events FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);

CREATE TRIGGER investment_holdings_set_updated_at BEFORE UPDATE ON public.investment_holdings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE VIEW public.investment_summary
WITH (security_invoker = true)
AS
SELECT
  h.id, h.user_id, h.account_id, h.symbol, h.name, h.asset_kind,
  h.quantity_micros, h.cost_basis_paise, h.current_price_paise,
  h.last_valued_on, h.status, h.note,
  round((h.quantity_micros::numeric * h.current_price_paise::numeric) / 1000000::numeric)::bigint AS market_value_paise,
  (round((h.quantity_micros::numeric * h.current_price_paise::numeric) / 1000000::numeric)::bigint - h.cost_basis_paise)::bigint AS unrealized_gain_paise,
  CASE
    WHEN h.cost_basis_paise > 0 THEN round(((round((h.quantity_micros::numeric * h.current_price_paise::numeric) / 1000000::numeric) - h.cost_basis_paise::numeric) * 10000::numeric) / h.cost_basis_paise::numeric)::int
    ELSE 0
  END AS return_bps,
  COALESCE(ev.realized_gain_paise, 0::bigint)::bigint AS realized_gain_paise,
  COALESCE(ev.dividends_paise, 0::bigint)::bigint AS dividends_paise
FROM public.investment_holdings h
LEFT JOIN LATERAL (
  SELECT
    COALESCE(sum(e.realized_gain_paise) FILTER (WHERE e.event_kind = 'sell'), 0)::bigint AS realized_gain_paise,
    COALESCE(sum(e.amount_paise) FILTER (WHERE e.event_kind = 'dividend'), 0)::bigint AS dividends_paise
  FROM public.investment_events e
  WHERE e.holding_id = h.id AND e.user_id = h.user_id
) ev ON true;

CREATE OR REPLACE VIEW public.complete_net_worth_summary
WITH (security_invoker = true)
AS
SELECT
  u.user_id,
  COALESCE(non_inv.non_investment_net_paise, 0::bigint)::bigint AS non_investment_net_paise,
  COALESCE(inv.investment_cost_basis_paise, 0::bigint)::bigint AS investment_cost_basis_paise,
  COALESCE(inv.investment_market_value_paise, 0::bigint)::bigint AS investment_market_value_paise,
  COALESCE(inv.unrealized_gain_paise, 0::bigint)::bigint AS investment_unrealized_gain_paise,
  (COALESCE(non_inv.non_investment_net_paise, 0::bigint) + COALESCE(inv.investment_market_value_paise, 0::bigint))::bigint AS complete_net_worth_paise
FROM (
  SELECT user_id FROM public.financial_accounts
  UNION
  SELECT user_id FROM public.investment_holdings
) u
LEFT JOIN LATERAL (
  SELECT COALESCE(sum(ab.current_balance_paise) FILTER (WHERE ab.account_class <> 'investment'), 0::numeric)::bigint AS non_investment_net_paise
  FROM public.account_balances ab
  WHERE ab.user_id = u.user_id
) non_inv ON true
LEFT JOIN LATERAL (
  SELECT
    COALESCE(sum(s.cost_basis_paise), 0::numeric)::bigint AS investment_cost_basis_paise,
    COALESCE(sum(s.market_value_paise), 0::numeric)::bigint AS investment_market_value_paise,
    COALESCE(sum(s.unrealized_gain_paise), 0::numeric)::bigint AS unrealized_gain_paise
  FROM public.investment_summary s
  WHERE s.user_id = u.user_id AND s.status = 'active'
) inv ON true;

REVOKE ALL ON TABLE public.investment_summary FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.complete_net_worth_summary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.investment_summary TO authenticated;
GRANT SELECT ON TABLE public.complete_net_worth_summary TO authenticated;
