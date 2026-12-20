-- Phase 2E (2/3): System seeds, tables, constraints, indexes, triggers,
-- owner-only InitPlan RLS, RPC-only write grants, and security_invoker summary views.
-- Zero destructive changes. Existing 28 migrations and user rows remain untouched.

-- 1. Idempotent system category & income source seeds
INSERT INTO public.categories (user_id, name, icon, kind, sort_order)
SELECT NULL, 'Interest & Fees', 'Percent', 'essential'::public.category_kind, 95
WHERE NOT EXISTS (
  SELECT 1 FROM public.categories WHERE user_id IS NULL AND lower(btrim(name)) = 'interest & fees'
);

INSERT INTO public.categories (user_id, name, icon, kind, sort_order)
SELECT NULL, 'Debt Write-off', 'FileMinus2', 'discretionary'::public.category_kind, 96
WHERE NOT EXISTS (
  SELECT 1 FROM public.categories WHERE user_id IS NULL AND lower(btrim(name)) = 'debt write-off'
);

INSERT INTO public.income_sources (user_id, name, icon, sort_order)
SELECT NULL, 'Loan Interest', 'Percent', 85
WHERE NOT EXISTS (
  SELECT 1 FROM public.income_sources WHERE user_id IS NULL AND lower(btrim(name)) = 'loan interest'
);

INSERT INTO public.income_sources (user_id, name, icon, sort_order)
SELECT NULL, 'Debt Forgiveness', 'Handshake', 86
WHERE NOT EXISTS (
  SELECT 1 FROM public.income_sources WHERE user_id IS NULL AND lower(btrim(name)) = 'debt forgiveness'
);

INSERT INTO public.income_sources (user_id, name, icon, sort_order)
SELECT NULL, 'Rewards & Cashback', 'Gift', 87
WHERE NOT EXISTS (
  SELECT 1 FROM public.income_sources WHERE user_id IS NULL AND lower(btrim(name)) = 'rewards & cashback'
);

-- 2. Default optional Phase 2E modules (cards, loans) to false for simple users.
-- Existing rows are preserved; users can enable/disable freely with zero locks.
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
    'loans', false
  );

-- 3. Payment groups: ties multi-leg atomic operations so edits/voids never leave partial state
CREATE TABLE IF NOT EXISTS public.ledger_payment_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  group_kind text NOT NULL CHECK (
    group_kind IN (
      'loan_disbursal',
      'loan_payment',
      'card_repayment',
      'debt_settlement',
      'debt_write_off'
    )
  ),
  primary_account_id uuid NOT NULL,
  loan_installment_id uuid,
  principal_paise bigint NOT NULL DEFAULT 0 CHECK (principal_paise >= 0 AND principal_paise <= 999999999999),
  interest_paise bigint NOT NULL DEFAULT 0 CHECK (interest_paise >= 0 AND interest_paise <= 999999999999),
  fee_paise bigint NOT NULL DEFAULT 0 CHECK (fee_paise >= 0 AND fee_paise <= 999999999999),
  occurred_on date NOT NULL,
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'voided')),
  voided_at timestamptz,
  void_reason text CHECK (void_reason IS NULL OR char_length(void_reason) <= 240),
  client_request_id text CHECK (
    client_request_id IS NULL OR (char_length(client_request_id) >= 1 AND char_length(client_request_id) <= 128)
  ),
  request_fingerprint text,
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_payment_groups_id_user_uniq UNIQUE (id, user_id),
  CONSTRAINT ledger_payment_groups_acct_fk
    FOREIGN KEY (primary_account_id, user_id)
    REFERENCES public.financial_accounts(id, user_id)
    ON DELETE RESTRICT,
  CONSTRAINT ledger_payment_groups_total_positive CHECK (
    principal_paise + interest_paise + fee_paise > 0
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS ledger_payment_groups_idempotency_uidx
  ON public.ledger_payment_groups (user_id, client_request_id)
  WHERE client_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ledger_payment_groups_user_acct_idx
  ON public.ledger_payment_groups (user_id, primary_account_id, occurred_on DESC);

CREATE INDEX IF NOT EXISTS ledger_payment_groups_installment_idx
  ON public.ledger_payment_groups (loan_installment_id)
  WHERE loan_installment_id IS NOT NULL;

ALTER TABLE public.ledger_transactions
  ADD COLUMN IF NOT EXISTS payment_group_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ledger_transactions_payment_group_fk'
      AND conrelid = 'public.ledger_transactions'::regclass
  ) THEN
    ALTER TABLE public.ledger_transactions
      ADD CONSTRAINT ledger_transactions_payment_group_fk
      FOREIGN KEY (payment_group_id, user_id)
      REFERENCES public.ledger_payment_groups(id, user_id)
      ON DELETE RESTRICT;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ledger_transactions_payment_group_idx
  ON public.ledger_transactions (payment_group_id)
  WHERE payment_group_id IS NOT NULL;

-- 4. Credit card details (1:1 extension of financial_accounts where account_type = 'credit_card')
-- Security: NEVER store full card numbers, CVVs, PINs, OTPs, or banking passwords.
CREATE TABLE IF NOT EXISTS public.credit_card_details (
  account_id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  issuer_name text CHECK (issuer_name IS NULL OR char_length(btrim(issuer_name)) BETWEEN 1 AND 80),
  last4 text CHECK (last4 IS NULL OR last4 ~ '^[0-9]{4}$'),
  network text CHECK (network IS NULL OR network IN ('visa', 'mastercard', 'rupay', 'amex', 'other')),
  credit_limit_paise bigint NOT NULL CHECK (credit_limit_paise > 0 AND credit_limit_paise <= 999999999999),
  statement_day int NOT NULL CHECK (statement_day BETWEEN 1 AND 31),
  due_mode text NOT NULL DEFAULT 'fixed_day' CHECK (due_mode IN ('fixed_day', 'offset_days')),
  due_day int CHECK (due_day IS NULL OR due_day BETWEEN 1 AND 31),
  due_offset_days int CHECK (due_offset_days IS NULL OR due_offset_days BETWEEN 1 AND 60),
  annual_fee_paise bigint NOT NULL DEFAULT 0 CHECK (annual_fee_paise >= 0 AND annual_fee_paise <= 999999999999),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT credit_card_details_id_user_uniq UNIQUE (account_id, user_id),
  CONSTRAINT credit_card_details_acct_fk
    FOREIGN KEY (account_id, user_id)
    REFERENCES public.financial_accounts(id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT credit_card_details_due_rule CHECK (
    (due_mode = 'fixed_day' AND due_day IS NOT NULL AND due_offset_days IS NULL)
    OR (due_mode = 'offset_days' AND due_offset_days IS NOT NULL AND due_day IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS credit_card_details_user_idx
  ON public.credit_card_details (user_id);

-- 5. Credit card statements (frozen snapshot + user-entered actual override)
-- Historical calculated_balance_paise is NEVER silently rewritten on later edits unless
-- the user explicitly passes p_recalculate_snapshot = true to upsert_card_statement().
CREATE TABLE IF NOT EXISTS public.credit_card_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  period_start date,
  period_end date NOT NULL,
  due_date date NOT NULL,
  calculated_balance_paise bigint NOT NULL DEFAULT 0 CHECK (calculated_balance_paise >= 0 AND calculated_balance_paise <= 999999999999),
  user_statement_balance_paise bigint CHECK (user_statement_balance_paise IS NULL OR (user_statement_balance_paise >= 0 AND user_statement_balance_paise <= 999999999999)),
  min_due_paise bigint CHECK (min_due_paise IS NULL OR (min_due_paise >= 0 AND min_due_paise <= 999999999999)),
  snapshot_reconciled_at timestamptz,
  notes text CHECK (notes IS NULL OR char_length(notes) <= 280),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT credit_card_statements_acct_period_uniq UNIQUE (account_id, period_end),
  CONSTRAINT credit_card_statements_card_fk
    FOREIGN KEY (account_id, user_id)
    REFERENCES public.credit_card_details(account_id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT credit_card_statements_period_order CHECK (
    period_start IS NULL OR period_start <= period_end
  ),
  CONSTRAINT credit_card_statements_due_after_end CHECK (
    due_date >= period_end
  ),
  CONSTRAINT credit_card_statements_min_due_lte_stmt CHECK (
    min_due_paise IS NULL
    OR user_statement_balance_paise IS NULL
    OR min_due_paise <= user_statement_balance_paise
  )
);

CREATE INDEX IF NOT EXISTS credit_card_statements_user_acct_idx
  ON public.credit_card_statements (user_id, account_id, period_end DESC);

-- 6. Loans, EMIs & personal debts/receivables (1:1 extension of financial_accounts)
CREATE TABLE IF NOT EXISTS public.loans (
  account_id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('borrowed', 'lent')),
  loan_kind text NOT NULL CHECK (loan_kind IN ('emi_loan', 'personal_debt')),
  loan_category text NOT NULL CHECK (
    loan_category IN ('personal', 'education', 'vehicle', 'home', 'consumer_emi', 'custom', 'individual')
  ),
  counterparty_name text NOT NULL CHECK (char_length(btrim(counterparty_name)) BETWEEN 1 AND 120),
  original_principal_paise bigint NOT NULL CHECK (original_principal_paise > 0 AND original_principal_paise <= 999999999999),
  opening_outstanding_paise bigint NOT NULL DEFAULT 0 CHECK (opening_outstanding_paise >= 0 AND opening_outstanding_paise <= 999999999999),
  annual_interest_bps int NOT NULL DEFAULT 0 CHECK (annual_interest_bps BETWEEN 0 AND 10000),
  interest_type text NOT NULL DEFAULT 'none' CHECK (interest_type IN ('none', 'reducing_balance', 'simple_flat')),
  payment_frequency text NOT NULL DEFAULT 'monthly' CHECK (payment_frequency IN ('monthly', 'quarterly', 'custom')),
  tenure_months int CHECK (tenure_months IS NULL OR tenure_months BETWEEN 1 AND 480),
  start_date date NOT NULL,
  emi_day int CHECK (emi_day IS NULL OR emi_day BETWEEN 1 AND 31),
  computed_emi_paise bigint CHECK (computed_emi_paise IS NULL OR computed_emi_paise > 0),
  next_due_date date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  client_request_id text CHECK (
    client_request_id IS NULL OR (char_length(client_request_id) >= 1 AND char_length(client_request_id) <= 128)
  ),
  request_fingerprint text,
  note text CHECK (note IS NULL OR char_length(note) <= 280),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT loans_id_user_uniq UNIQUE (account_id, user_id),
  CONSTRAINT loans_acct_fk
    FOREIGN KEY (account_id, user_id)
    REFERENCES public.financial_accounts(id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT loans_opening_lte_original CHECK (opening_outstanding_paise <= original_principal_paise),
  CONSTRAINT loans_interest_rule CHECK (
    (interest_type = 'none' AND annual_interest_bps = 0)
    OR (interest_type <> 'none' AND annual_interest_bps >= 0)
  ),
  CONSTRAINT loans_emi_requires_tenure CHECK (
    loan_kind <> 'emi_loan' OR (tenure_months IS NOT NULL AND payment_frequency IN ('monthly', 'quarterly'))
  ),
  CONSTRAINT loans_quarterly_divisible CHECK (
    payment_frequency <> 'quarterly' OR tenure_months IS NULL OR (tenure_months % 3 = 0)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS loans_idempotency_uidx
  ON public.loans (user_id, client_request_id)
  WHERE client_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS loans_user_status_idx
  ON public.loans (user_id, status, direction);

-- 7. Deterministic estimated EMI schedule (never auto-posted; actuals aggregated from posted groups)
CREATE TABLE IF NOT EXISTS public.loan_installments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_account_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  installment_no int NOT NULL CHECK (installment_no >= 1),
  due_date date NOT NULL,
  estimated_opening_paise bigint NOT NULL CHECK (estimated_opening_paise >= 0),
  estimated_principal_paise bigint NOT NULL CHECK (estimated_principal_paise >= 0),
  estimated_interest_paise bigint NOT NULL CHECK (estimated_interest_paise >= 0),
  estimated_total_paise bigint NOT NULL CHECK (estimated_total_paise = estimated_principal_paise + estimated_interest_paise),
  estimated_closing_paise bigint NOT NULL CHECK (estimated_closing_paise >= 0),
  actual_principal_paise bigint NOT NULL DEFAULT 0 CHECK (actual_principal_paise >= 0),
  actual_interest_paise bigint NOT NULL DEFAULT 0 CHECK (actual_interest_paise >= 0),
  actual_fee_paise bigint NOT NULL DEFAULT 0 CHECK (actual_fee_paise >= 0),
  actual_paid_on date,
  status text NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'partial', 'paid', 'skipped')),
  skip_reason text CHECK (skip_reason IS NULL OR skip_reason IN ('manual', 'early_close')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT loan_installments_id_user_uniq UNIQUE (id, user_id),
  CONSTRAINT loan_installments_loan_no_uniq UNIQUE (loan_account_id, installment_no),
  CONSTRAINT loan_installments_loan_fk
    FOREIGN KEY (loan_account_id, user_id)
    REFERENCES public.loans(account_id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS loan_installments_user_due_idx
  ON public.loan_installments (user_id, status, due_date);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ledger_payment_groups_installment_fk'
      AND conrelid = 'public.ledger_payment_groups'::regclass
  ) THEN
    ALTER TABLE public.ledger_payment_groups
      ADD CONSTRAINT ledger_payment_groups_installment_fk
      FOREIGN KEY (loan_installment_id, user_id)
      REFERENCES public.loan_installments(id, user_id)
      ON DELETE RESTRICT;
  END IF;
END $$;

-- 8. Updated-at triggers
DROP TRIGGER IF EXISTS ledger_payment_groups_set_updated_at ON public.ledger_payment_groups;
CREATE TRIGGER ledger_payment_groups_set_updated_at
  BEFORE UPDATE ON public.ledger_payment_groups
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS credit_card_details_set_updated_at ON public.credit_card_details;
CREATE TRIGGER credit_card_details_set_updated_at
  BEFORE UPDATE ON public.credit_card_details
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS credit_card_statements_set_updated_at ON public.credit_card_statements;
CREATE TRIGGER credit_card_statements_set_updated_at
  BEFORE UPDATE ON public.credit_card_statements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS loans_set_updated_at ON public.loans;
CREATE TRIGGER loans_set_updated_at
  BEFORE UPDATE ON public.loans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS loan_installments_set_updated_at ON public.loan_installments;
CREATE TRIGGER loan_installments_set_updated_at
  BEFORE UPDATE ON public.loan_installments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 9. Deterministic calendar & account-class helpers (handles Feb, leap years, 30-day months)
CREATE OR REPLACE FUNCTION app_private.clamp_month_day(p_year int, p_month int, p_day int)
RETURNS date
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $$
  SELECT make_date(
    p_year,
    p_month,
    LEAST(
      GREATEST(p_day, 1),
      EXTRACT(
        day FROM (make_date(p_year, p_month, 1) + interval '1 month' - interval '1 day')
      )::int
    )
  );
$$;

CREATE OR REPLACE FUNCTION app_private.card_cycle_dates(p_as_of date, p_statement_day int)
RETURNS TABLE(
  latest_stmt_start date,
  latest_stmt_end date,
  current_cycle_start date,
  current_cycle_end date
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'pg_catalog', 'app_private'
AS $$
DECLARE
  v_y int := EXTRACT(year FROM p_as_of)::int;
  v_m int := EXTRACT(month FROM p_as_of)::int;
  v_this_stmt date := app_private.clamp_month_day(v_y, v_m, p_statement_day);
  v_prev_month date := (make_date(v_y, v_m, 1) - interval '1 month')::date;
  v_prev2_month date := (make_date(v_y, v_m, 1) - interval '2 months')::date;
  v_next_month date := (make_date(v_y, v_m, 1) + interval '1 month')::date;
  v_prev_stmt date;
  v_prev2_stmt date;
  v_next_stmt date;
BEGIN
  v_prev_stmt := app_private.clamp_month_day(
    EXTRACT(year FROM v_prev_month)::int,
    EXTRACT(month FROM v_prev_month)::int,
    p_statement_day
  );
  v_prev2_stmt := app_private.clamp_month_day(
    EXTRACT(year FROM v_prev2_month)::int,
    EXTRACT(month FROM v_prev2_month)::int,
    p_statement_day
  );
  v_next_stmt := app_private.clamp_month_day(
    EXTRACT(year FROM v_next_month)::int,
    EXTRACT(month FROM v_next_month)::int,
    p_statement_day
  );

  IF p_as_of > v_this_stmt THEN
    latest_stmt_end := v_this_stmt;
    latest_stmt_start := v_prev_stmt + 1;
    current_cycle_start := v_this_stmt + 1;
    current_cycle_end := v_next_stmt;
  ELSE
    latest_stmt_end := v_prev_stmt;
    latest_stmt_start := v_prev2_stmt + 1;
    current_cycle_start := v_prev_stmt + 1;
    current_cycle_end := v_this_stmt;
  END IF;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION app_private.card_due_date(
  p_statement_end date,
  p_due_mode text,
  p_due_day int,
  p_due_offset_days int
)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'pg_catalog', 'app_private'
AS $$
DECLARE
  v_y int := EXTRACT(year FROM p_statement_end)::int;
  v_m int := EXTRACT(month FROM p_statement_end)::int;
  v_d int := EXTRACT(day FROM p_statement_end)::int;
  v_next date := (make_date(v_y, v_m, 1) + interval '1 month')::date;
BEGIN
  IF p_due_mode = 'offset_days' THEN
    RETURN p_statement_end + p_due_offset_days;
  END IF;
  IF p_due_day > v_d THEN
    RETURN app_private.clamp_month_day(v_y, v_m, p_due_day);
  END IF;
  RETURN app_private.clamp_month_day(
    EXTRACT(year FROM v_next)::int,
    EXTRACT(month FROM v_next)::int,
    p_due_day
  );
END $$;

CREATE OR REPLACE FUNCTION app_private.expected_account_class(p_type public.account_type)
RETURNS public.account_class
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_catalog'
AS $$
  SELECT CASE p_type
    WHEN 'credit_card'::public.account_type THEN 'liability'::public.account_class
    WHEN 'loan_payable'::public.account_type THEN 'liability'::public.account_class
    WHEN 'personal_debt'::public.account_type THEN 'liability'::public.account_class
    WHEN 'loan_receivable'::public.account_type THEN 'receivable'::public.account_class
    ELSE 'asset'::public.account_class
  END;
$$;

-- 10. Harden guard_financial_account_write() on INSERT and UPDATE
CREATE OR REPLACE FUNCTION public.guard_financial_account_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'app_private', 'pg_temp'
AS $$
DECLARE
  v_expected_class public.account_class;
BEGIN
  v_expected_class := app_private.expected_account_class(NEW.account_type);
  IF NEW.account_class IS DISTINCT FROM v_expected_class THEN
    RAISE EXCEPTION 'Account type % requires account class %.', NEW.account_type, v_expected_class
      USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.currency IS DISTINCT FROM OLD.currency THEN
      RAISE EXCEPTION 'Account identity and currency cannot be changed.';
    END IF;

    IF (NEW.account_class IS DISTINCT FROM OLD.account_class
        OR NEW.account_type IS DISTINCT FROM OLD.account_type)
       AND (
         EXISTS (SELECT 1 FROM public.ledger_postings p WHERE p.account_id = OLD.id)
         OR EXISTS (SELECT 1 FROM public.credit_card_details c WHERE c.account_id = OLD.id)
         OR EXISTS (SELECT 1 FROM public.loans l WHERE l.account_id = OLD.id)
       ) THEN
      RAISE EXCEPTION 'Account type and class cannot be changed once linked or active.';
    END IF;

    IF (NEW.opening_balance_paise IS DISTINCT FROM OLD.opening_balance_paise
        OR NEW.opening_balance_date IS DISTINCT FROM OLD.opening_balance_date)
       AND EXISTS (SELECT 1 FROM public.ledger_postings p WHERE p.account_id = OLD.id) THEN
      RAISE EXCEPTION 'Opening balance cannot be changed after transactions exist. Use balance reconciliation instead.';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS guard_financial_account_write ON public.financial_accounts;
CREATE TRIGGER guard_financial_account_write
  BEFORE INSERT OR UPDATE ON public.financial_accounts
  FOR EACH ROW EXECUTE FUNCTION public.guard_financial_account_write();

-- Extension-table type enforcement triggers
CREATE OR REPLACE FUNCTION app_private.guard_credit_card_details_type()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_type public.account_type;
BEGIN
  SELECT account_type INTO v_type
  FROM public.financial_accounts
  WHERE id = NEW.account_id AND user_id = NEW.user_id;
  IF NOT FOUND OR v_type <> 'credit_card'::public.account_type THEN
    RAISE EXCEPTION 'Credit card details must reference a credit_card account owned by the user.';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_credit_card_details_type ON public.credit_card_details;
CREATE TRIGGER trg_guard_credit_card_details_type
  BEFORE INSERT OR UPDATE ON public.credit_card_details
  FOR EACH ROW EXECUTE FUNCTION app_private.guard_credit_card_details_type();

CREATE OR REPLACE FUNCTION app_private.guard_loans_type()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_type public.account_type;
BEGIN
  SELECT account_type INTO v_type
  FROM public.financial_accounts
  WHERE id = NEW.account_id AND user_id = NEW.user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loan account not found or owned by another user.';
  END IF;
  IF NEW.direction = 'lent' AND v_type <> 'loan_receivable'::public.account_type THEN
    RAISE EXCEPTION 'Lent loans/receivables must use account_type loan_receivable.';
  END IF;
  IF NEW.direction = 'borrowed' AND v_type NOT IN ('loan_payable'::public.account_type, 'personal_debt'::public.account_type) THEN
    RAISE EXCEPTION 'Borrowed loans/debts must use loan_payable or personal_debt.';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_loans_type ON public.loans;
CREATE TRIGGER trg_guard_loans_type
  BEFORE INSERT OR UPDATE ON public.loans
  FOR EACH ROW EXECUTE FUNCTION app_private.guard_loans_type();

-- 11. Strict owner-only InitPlan RLS + RPC-only writes on all 5 new tables
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'ledger_payment_groups',
    'credit_card_details',
    'credit_card_statements',
    'loans',
    'loan_installments'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', v_tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated;', v_tbl);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated;', v_tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', 'read own ' || v_tbl, v_tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));',
      'read own ' || v_tbl,
      v_tbl
    );
  END LOOP;
END $$;

-- 12. Security-invoker summary views (zero clamping of overpayments; historical snapshots preserved)
CREATE OR REPLACE VIEW public.credit_card_summary
WITH (security_invoker = true)
AS
WITH as_of AS (
  SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today_ist
)
SELECT
  a.id AS account_id,
  a.user_id,
  a.name,
  a.status,
  a.institution_name,
  a.description,
  a.opening_balance_paise,
  a.opening_balance_date,
  a.sort_order,
  d.issuer_name,
  d.last4,
  d.network,
  d.credit_limit_paise,
  d.statement_day,
  d.due_mode,
  d.due_day,
  d.due_offset_days,
  d.annual_fee_paise,
  cyc.latest_stmt_start,
  cyc.latest_stmt_end,
  cyc.current_cycle_start,
  cyc.current_cycle_end,
  COALESCE(s.due_date, app_private.card_due_date(cyc.latest_stmt_end, d.due_mode, d.due_day, d.due_offset_days)) AS next_due_date,
  bal.raw_balance_paise,
  GREATEST(0::bigint, -bal.raw_balance_paise)::bigint AS owed_paise,
  GREATEST(0::bigint, bal.raw_balance_paise)::bigint AS overpaid_paise,
  (d.credit_limit_paise - GREATEST(0::bigint, -bal.raw_balance_paise))::bigint AS available_credit_paise,
  (GREATEST(0::bigint, -bal.raw_balance_paise) > d.credit_limit_paise) AS over_limit,
  CASE
    WHEN d.credit_limit_paise > 0
      THEN ROUND((GREATEST(0::bigint, -bal.raw_balance_paise)::numeric * 10000) / d.credit_limit_paise)::int
    ELSE 0
  END AS utilization_bps,
  bal.calc_stmt_balance_paise AS live_stmt_recomputed_paise,
  s.calculated_balance_paise AS snapshot_calculated_balance_paise,
  s.user_statement_balance_paise,
  (s.id IS NOT NULL AND s.calculated_balance_paise IS DISTINCT FROM bal.calc_stmt_balance_paise) AS statement_snapshot_differs,
  COALESCE(s.user_statement_balance_paise, s.calculated_balance_paise, bal.calc_stmt_balance_paise)::bigint AS statement_balance_paise,
  CASE
    WHEN s.user_statement_balance_paise IS NOT NULL THEN 'user_entered'
    WHEN s.id IS NOT NULL THEN 'snapshot'
    ELSE 'estimated'
  END AS statement_source,
  s.min_due_paise,
  bal.payments_after_stmt_paise,
  bal.refunds_after_stmt_paise,
  bal.cashback_credits_after_stmt_paise,
  GREATEST(
    0::bigint,
    COALESCE(s.user_statement_balance_paise, s.calculated_balance_paise, bal.calc_stmt_balance_paise)
      - bal.payments_after_stmt_paise
      - bal.refunds_after_stmt_paise
      - bal.cashback_credits_after_stmt_paise
  )::bigint AS remaining_statement_due_paise,
  bal.unbilled_spend_paise,
  (bal.unbilled_spend_paise - bal.refunds_after_stmt_paise - bal.cashback_credits_after_stmt_paise)::bigint AS unbilled_net_paise,
  bal.posting_count
FROM public.financial_accounts a
JOIN public.credit_card_details d ON d.account_id = a.id AND d.user_id = a.user_id
CROSS JOIN as_of
CROSS JOIN LATERAL app_private.card_cycle_dates(as_of.today_ist, d.statement_day) cyc
LEFT JOIN public.credit_card_statements s
  ON s.account_id = a.id AND s.user_id = a.user_id AND s.period_end = cyc.latest_stmt_end
CROSS JOIN LATERAL (
  SELECT
    (a.opening_balance_paise + COALESCE(sum(p.signed_amount_paise) FILTER (WHERE t.status = 'posted' AND NOT t.is_demo), 0))::bigint AS raw_balance_paise,
    GREATEST(
      0::bigint,
      -(
        (CASE WHEN a.opening_balance_date <= cyc.latest_stmt_end THEN a.opening_balance_paise ELSE 0::bigint END)
        + COALESCE(sum(p.signed_amount_paise) FILTER (WHERE t.status = 'posted' AND NOT t.is_demo AND t.occurred_on <= cyc.latest_stmt_end), 0)
      )
    )::bigint AS calc_stmt_balance_paise,
    COALESCE(sum(p.signed_amount_paise) FILTER (
      WHERE t.status = 'posted' AND NOT t.is_demo AND t.occurred_on > cyc.latest_stmt_end AND p.posting_role = 'transfer_in'
    ), 0)::bigint AS payments_after_stmt_paise,
    COALESCE(sum(p.signed_amount_paise) FILTER (
      WHERE t.status = 'posted' AND NOT t.is_demo AND t.occurred_on > cyc.latest_stmt_end AND p.posting_role = 'refund_in'
    ), 0)::bigint AS refunds_after_stmt_paise,
    COALESCE(sum(p.signed_amount_paise) FILTER (
      WHERE t.status = 'posted' AND NOT t.is_demo AND t.occurred_on > cyc.latest_stmt_end AND p.posting_role = 'income_in'
    ), 0)::bigint AS cashback_credits_after_stmt_paise,
    COALESCE(sum(-p.signed_amount_paise) FILTER (
      WHERE t.status = 'posted' AND NOT t.is_demo AND t.occurred_on > cyc.latest_stmt_end AND p.posting_role = 'expense_out'
    ), 0)::bigint AS unbilled_spend_paise,
    count(p.id) AS posting_count
  FROM public.ledger_postings p
  JOIN public.ledger_transactions t ON t.id = p.transaction_id
  WHERE p.account_id = a.id
) bal
WHERE a.account_type = 'credit_card'::public.account_type;

CREATE OR REPLACE VIEW public.loan_summary
WITH (security_invoker = true)
AS
SELECT
  a.id AS account_id,
  a.user_id,
  a.name,
  a.account_type,
  a.account_class,
  a.status AS account_status,
  a.institution_name,
  a.opening_balance_paise,
  a.opening_balance_date,
  l.direction,
  l.loan_kind,
  l.loan_category,
  l.counterparty_name,
  l.original_principal_paise,
  l.opening_outstanding_paise,
  l.annual_interest_bps,
  l.interest_type,
  l.payment_frequency,
  l.tenure_months,
  l.start_date,
  l.emi_day,
  l.computed_emi_paise,
  l.status AS loan_status,
  l.note,
  bal.raw_balance_paise,
  CASE
    WHEN l.direction = 'borrowed' THEN GREATEST(0::bigint, -bal.raw_balance_paise)::bigint
    ELSE GREATEST(0::bigint, bal.raw_balance_paise)::bigint
  END AS remaining_principal_paise,
  COALESCE(pg.principal_repaid_paise, 0::bigint)::bigint AS principal_repaid_paise,
  COALESCE(pg.interest_paid_paise, 0::bigint)::bigint AS interest_paid_paise,
  COALESCE(pg.fees_paid_paise, 0::bigint)::bigint AS fees_paid_paise,
  COALESCE(pg.write_off_paise, 0::bigint)::bigint AS write_off_paise,
  COALESCE(inst.next_installment_due_date, l.next_due_date) AS next_due_date,
  inst.next_installment_paise,
  COALESCE(inst.upcoming_count, 0)::int AS upcoming_installments_count,
  (l.loan_kind = 'emi_loan') AS is_schedule_estimated,
  bal.posting_count
FROM public.financial_accounts a
JOIN public.loans l ON l.account_id = a.id AND l.user_id = a.user_id
CROSS JOIN LATERAL (
  SELECT
    (a.opening_balance_paise + COALESCE(sum(p.signed_amount_paise) FILTER (WHERE t.status = 'posted' AND NOT t.is_demo), 0))::bigint AS raw_balance_paise,
    count(p.id) AS posting_count
  FROM public.ledger_postings p
  JOIN public.ledger_transactions t ON t.id = p.transaction_id
  WHERE p.account_id = a.id
) bal
LEFT JOIN LATERAL (
  SELECT
    COALESCE(sum(g.principal_paise) FILTER (WHERE g.group_kind IN ('loan_payment', 'debt_settlement')), 0)::bigint AS principal_repaid_paise,
    COALESCE(sum(g.interest_paise), 0)::bigint AS interest_paid_paise,
    COALESCE(sum(g.fee_paise) FILTER (WHERE g.group_kind IN ('loan_payment', 'debt_settlement', 'loan_disbursal')), 0)::bigint AS fees_paid_paise,
    COALESCE(sum(g.principal_paise) FILTER (WHERE g.group_kind = 'debt_write_off'), 0)::bigint AS write_off_paise
  FROM public.ledger_payment_groups g
  WHERE g.primary_account_id = a.id AND g.user_id = a.user_id AND g.status = 'posted'
) pg ON true
LEFT JOIN LATERAL (
  SELECT
    min(i.due_date) AS next_installment_due_date,
    (array_agg(GREATEST(0::bigint, i.estimated_total_paise - i.actual_principal_paise - i.actual_interest_paise) ORDER BY i.due_date, i.installment_no))[1]::bigint AS next_installment_paise,
    count(*) AS upcoming_count
  FROM public.loan_installments i
  WHERE i.loan_account_id = a.id AND i.user_id = a.user_id AND i.status IN ('upcoming', 'partial')
) inst ON true;

-- Always aggregates ALL recorded accounts regardless of module toggle state.
-- Unredeemed reward points and credit limits are NEVER added to cash or tracked net position.
CREATE OR REPLACE VIEW public.net_worth_summary
WITH (security_invoker = true)
AS
SELECT
  ab.user_id,
  COALESCE(sum(ab.current_balance_paise) FILTER (WHERE ab.account_class = 'asset' AND ab.status = 'active'), 0::numeric)::bigint AS liquid_assets_paise,
  COALESCE(sum(ab.current_balance_paise) FILTER (WHERE ab.account_class = 'asset' AND ab.status = 'archived'), 0::numeric)::bigint AS archived_assets_paise,
  COALESCE(sum(GREATEST(0::bigint, -ab.current_balance_paise)) FILTER (WHERE ab.account_type = 'credit_card' AND ab.status = 'active'), 0::numeric)::bigint AS card_owed_paise,
  COALESCE(sum(GREATEST(0::bigint, -ab.current_balance_paise)) FILTER (WHERE ab.account_type = 'credit_card' AND ab.status = 'archived'), 0::numeric)::bigint AS archived_card_owed_paise,
  COALESCE(sum(GREATEST(0::bigint, ab.current_balance_paise)) FILTER (WHERE ab.account_type = 'credit_card'), 0::numeric)::bigint AS card_credit_paise,
  COALESCE(sum(GREATEST(0::bigint, -ab.current_balance_paise)) FILTER (WHERE ab.account_type = 'loan_payable'), 0::numeric)::bigint AS loan_owed_paise,
  COALESCE(sum(GREATEST(0::bigint, -ab.current_balance_paise)) FILTER (WHERE ab.account_type = 'personal_debt'), 0::numeric)::bigint AS other_payable_paise,
  COALESCE(sum(GREATEST(0::bigint, ab.current_balance_paise)) FILTER (WHERE ab.account_class = 'receivable'), 0::numeric)::bigint AS receivables_paise,
  COALESCE(sum(d.credit_limit_paise) FILTER (WHERE ab.account_type = 'credit_card' AND ab.status = 'active'), 0::numeric)::bigint AS total_credit_limit_paise,
  COALESCE(sum(ab.current_balance_paise) FILTER (WHERE ab.status = 'active'), 0::numeric)::bigint AS active_net_position_paise,
  COALESCE(sum(ab.current_balance_paise), 0::numeric)::bigint AS tracked_net_position_paise
FROM public.account_balances ab
LEFT JOIN public.credit_card_details d ON d.account_id = ab.id AND d.user_id = ab.user_id
GROUP BY ab.user_id;

REVOKE ALL ON TABLE public.credit_card_summary FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.loan_summary FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.net_worth_summary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.credit_card_summary TO authenticated;
GRANT SELECT ON TABLE public.loan_summary TO authenticated;
GRANT SELECT ON TABLE public.net_worth_summary TO authenticated;

-- Restrict helper functions (no PUBLIC/anon execute)
REVOKE ALL ON FUNCTION app_private.clamp_month_day(int, int, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_private.card_cycle_dates(date, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_private.card_due_date(date, text, int, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_private.expected_account_class(public.account_type) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_private.guard_credit_card_details_type() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_private.guard_loans_type() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.clamp_month_day(int, int, int) TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.card_cycle_dates(date, int) TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.card_due_date(date, text, int, int) TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.expected_account_class(public.account_type) TO authenticated;
