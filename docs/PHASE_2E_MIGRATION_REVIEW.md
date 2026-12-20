# SpendItWise — Phase 2E Final Migration Review & Exact SQL

**Status:** **STOPPED FOR APPROVAL — NOT APPLIED**  
**Target Pre-Launch Dev Database:** `oxsnubephyhdpjrldzqz` (confirmed via `supabase/config.toml` and live MCP)  
**Baseline:** `28/28` applied migrations (latest: `20261220144251` = `phase2c_user_preferences`), branch `phase1a-security`, commit `c10d5de` (authenticated repo-locally as `rohithreddy-2005`).  
**Preserved Untouched:** `supabase/migrations/20261220203000_phase3a_recurring_rules.sql` (unapplied Phase 3A draft — NOT modified or applied).

---

## 1. Entity-Relationship Overview

```mermaid
erDiagram
  financial_accounts ||--o| credit_card_details : "1:1 (credit_card)"
  credit_card_details ||--o{ credit_card_statements : "frozen cycle snapshots"
  financial_accounts ||--o| loans : "1:1 (loan_payable / loan_receivable / personal_debt)"
  loans ||--o{ loan_installments : "estimated EMI schedule"
  ledger_payment_groups ||--o{ ledger_transactions : "atomic linked legs"
  loan_installments ||--o{ ledger_payment_groups : "actual linked payments"
  ledger_transactions ||--|{ ledger_postings : "exact paise postings"
  financial_accounts ||--o{ ledger_postings : "balance ledger"
```

All cross-table links enforce **same-user composite foreign keys** (`(account_id, user_id)`, `(payment_group_id, user_id)`, `(loan_account_id, user_id)`, `(loan_installment_id, user_id)`), preventing cross-user references at the database constraint level.

> **Why 3 split migrations?** PostgreSQL requires newly added enum labels (`ALTER TYPE ... ADD VALUE`) to commit before later DDL, views, or functions reference them. Each migration runs atomically inside its own transaction.

---

## 2. Exact Migration 1 — `supabase/migrations/20261221100000_phase2e_enums.sql`

```sql
-- Phase 2E (1/3): Additive enum values only.
-- Must commit before Migration 2 and Migration 3 reference the new labels.

ALTER TYPE public.account_class ADD VALUE IF NOT EXISTS 'receivable';

ALTER TYPE public.account_type ADD VALUE IF NOT EXISTS 'credit_card';
ALTER TYPE public.account_type ADD VALUE IF NOT EXISTS 'loan_payable';
ALTER TYPE public.account_type ADD VALUE IF NOT EXISTS 'loan_receivable';
ALTER TYPE public.account_type ADD VALUE IF NOT EXISTS 'personal_debt';
```

---

## 3. Exact Migration 2 — `supabase/migrations/20261221100100_phase2e_schema_and_views.sql`

```sql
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
```

---

## 4. Exact Migration 3 — `supabase/migrations/20261221100200_phase2e_rpcs.sql`

```sql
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

-- J. Strict least-privilege RPC grants (revoked from PUBLIC and anon; granted strictly to authenticated)
REVOKE ALL ON FUNCTION public.void_payment_group(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_ledger_transaction(public.ledger_tx_type, bigint, date, text, uuid, uuid, uuid, uuid, uuid, uuid, text, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_ledger_transaction(uuid, bigint, date, text, uuid, uuid, uuid, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_ledger_transaction(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_wishlist_bought(uuid, boolean, uuid, date, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_credit_card(text, bigint, int, text, int, int, bigint, date, text, text, text, bigint, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_credit_card_settings(uuid, text, bigint, int, text, int, int, text, text, text, bigint, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.upsert_card_statement(uuid, date, bigint, date, date, bigint, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_card_repayment(uuid, uuid, bigint, date, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_card_cashback(text, uuid, bigint, date, text, uuid, uuid, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_card_cashback(uuid, uuid, bigint, date, text, uuid, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_loan_with_schedule(text, text, text, text, text, bigint, date, bigint, boolean, uuid, bigint, int, text, text, int, int, date, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_loan_payment(uuid, uuid, bigint, bigint, bigint, date, uuid, uuid, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_debt_write_off(uuid, bigint, date, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_loan_settings(uuid, text, text, date, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.void_payment_group(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_ledger_transaction(public.ledger_tx_type, bigint, date, text, uuid, uuid, uuid, uuid, uuid, uuid, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_ledger_transaction(uuid, bigint, date, text, uuid, uuid, uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_ledger_transaction(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_wishlist_bought(uuid, boolean, uuid, date, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_credit_card(text, bigint, int, text, int, int, bigint, date, text, text, text, bigint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_credit_card_settings(uuid, text, bigint, int, text, int, int, text, text, text, bigint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_card_statement(uuid, date, bigint, date, date, bigint, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_card_repayment(uuid, uuid, bigint, date, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_card_cashback(text, uuid, bigint, date, text, uuid, uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_card_cashback(uuid, uuid, bigint, date, text, uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_loan_with_schedule(text, text, text, text, text, bigint, date, bigint, boolean, uuid, bigint, int, text, text, int, int, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_loan_payment(uuid, uuid, bigint, bigint, bigint, date, uuid, uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_debt_write_off(uuid, bigint, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_loan_settings(uuid, text, text, date, text) TO authenticated;
```

---

## 5. Security, Concurrency & Default-Account Compatibility Audit

### A. Verified Existing Default Account Selection Risks (Found & Planned to Fix in Phase 2E Client Code)

Currently `useAccounts()` in `src/lib/ledger.ts` returns ALL rows of `public.account_balances`, and 6 call sites filter ONLY `status === "active"` (without filtering `account_class === "asset"`):

| File & Line                                 | Current Behavior                                        | Phase 2E Fix Required                                                                                     |
| :------------------------------------------ | :------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------- |
| `src/routes/add.tsx:70,111,518`             | `activeAccounts[0]` used for **income**, expense & xfer | Filter **income** strictly to `asset`; **expense** to `asset` + `credit_card`; **transfer** to all active |
| `src/components/ReceiptScanner.tsx:19,87`   | Falls back to `activeAccounts[0]`                       | Filter strictly to `asset` + `credit_card` (never loan/receivable)                                        |
| `src/components/MarkBoughtDialog.tsx:33,65` | Falls back to `activeAccounts[0]`                       | Filter strictly to `asset` + `credit_card` (also enforced in `mark_wishlist_bought` SQL)                  |
| `src/components/TransactionDialog.tsx:45`   | Shows all active accounts for edits                     | Filter by `tx_type` (`income`: `asset`, or `asset`+`credit_card` for cashback; `expense`: `asset`+`card`) |
| `src/routes/accounts.tsx:98`                | `activeTotalPaise` sums all active accounts             | Filter liquid `Available money` strictly to `account_class === "asset"`                                   |
| `src/routes/index.tsx:117`                  | Dashboard `Available money` sums active accounts        | Filter liquid `Available money` strictly to `account_class === "asset"`; show Net Position separately     |

### B. Security & Authorization Guarantees

- **No bypass of ownership or `tx_type` restrictions:** Every `SECURITY DEFINER` RPC verifies `auth.uid()`, checks row ownership explicitly with `user_id = v_uid`, locks rows with `FOR UPDATE`, sets `search_path = 'public', 'app_private', 'pg_temp'`, and revokes `PUBLIC`/`anon` execution.
- **No metadata spoofing:** `record_ledger_transaction` strips reserved keys (`kind`, `cashback_kind`, `payment_group_id`, `leg`) from caller-supplied `p_metadata`, so clients cannot forge `card_cashback` tags to post general salary income onto credit cards.
- **No direct table writes on new tables:** `INSERT`, `UPDATE`, `DELETE` are revoked from `authenticated`, `anon`, and `PUBLIC` on all 5 new tables.
- **No sensitive card storage:** Only optional `last4` (`^[0-9]{4}$`). Zero PAN, CVV, PIN, OTP, or banking passwords.
- **Social isolation:** Friends and group members NEVER see credit cards, limits, utilization, cashback, loans, counterparties, debts, or net position.
- **Unredeemed reward points:** Excluded from `financial_accounts`, `ledger_postings`, `Available money`, and `tracked_net_position_paise`.

### C. Concurrency & Idempotency Mechanisms

- **Deterministic UUID lock ordering** (`IF a < b THEN lock a, b ELSE lock b, a`) in `record_ledger_transaction`, `update_ledger_transaction`, `record_card_repayment`, and `record_loan_payment`.
- **Fresh statement snapshot inside lock (`READ COMMITTED`):** Concurrent loan repayments serialize on `loans FOR UPDATE` + `financial_accounts FOR UPDATE`; the second transaction reads the freshly committed `account_balances.current_balance_paise` and cleanly rejects any payment exceeding remaining principal.
- **SHA-256 `request_fingerprint` replay protection** + `EXCEPTION WHEN unique_violation` handler across `record_ledger_transaction`, `record_card_repayment`, `record_card_cashback`, `create_loan_with_schedule` (both existing-loan and disbursal paths!), `record_loan_payment`, and `record_debt_write_off`.

---

## 6. Financial Calculation Rules

- **Sign convention:** `asset >= 0`, `liability <= 0` (`owed_paise = GREATEST(0, -raw)`), `receivable >= 0`.
- **Credit card overpayment:** `overpaid_paise = GREATEST(0, raw)` — preserved in `credit_card_summary` and `net_worth_summary` (`tracked_net_position_paise = SUM(all raw balances)`), never clamped or lost.
- **Credit limit vs cash:** `available_credit_paise = credit_limit_paise - owed_paise`, `utilization_bps = ROUND(owed_paise * 10000 / credit_limit_paise)`. Credit limit is **never** added to liquid cash or tracked net position.
- **Cashback classification:**
  - `card_cashback`, `statement_credit`, `reward_redemption` → `income` (`Rewards & Cashback`), reduces owed (or increases `overpaid_paise`) and reduces `remaining_statement_due_paise`.
  - `bank_cashback` → `income` (`Rewards & Cashback`) into bank/cash/wallet.
  - `purchase_rebate` → `refund` linked to original posted expense, reduces net expense & budgets without inflating income.
- **Historical statements:** `credit_card_statements.calculated_balance_paise` freezes on insert; backdated edits trigger `statement_snapshot_differs = true` instead of silently rewriting history; `user_statement_balance_paise` takes precedence over snapshots and estimates.
- **Disabled modules:** `net_worth_summary` reads `account_balances` directly — hiding `cards` or `loans` hides UI without dropping balances from financial totals.
- **Existing compatibility:** `account_balances`, `ledger_monthly_summary`, budgets, reports, wishlist, friends, and groups remain 100% compatible.

---

## 7. Data-Preserving Rollback & Recovery Strategy

1. **Migration 1 (`enums`):** Unused additive enum labels cannot be dropped safely in PostgreSQL and are harmless to leave intact.
2. **Migration 2 (`schema_and_views`):**
   - *Before real data exists:* drop the 3 views, restore prior `guard_financial_account_write()`, revert `user_preferences.enabled_modules` default, drop `ledger_transactions.payment_group_id`, drop the 5 new tables.
   - *After real data exists (data-preserving):* **never drop populated tables.** Revoke `EXECUTE` on Phase 2E RPCs from `authenticated`, hide `cards`/`loans` modules in app code, retain all tables and summary views read-only for audit/export until a forward patch ships.
3. **Migration 3 (`rpcs`):** Re-apply prior `record_ledger_transaction`, `update_ledger_transaction`, `void_ledger_transaction`, and `mark_wishlist_bought` definitions if needed — while keeping `void_payment_group` active if any `ledger_payment_groups` rows exist so linked payments cannot be half-voided.

---

## 8. Mandatory Verification Test Plan (After Approval)

1. **Credit card:** Bank `₹50,000`, limit `₹1,25,000`, purchase `₹10,000`, repayment `₹4,000` → Bank `₹46,000`, Card owed `₹6,000`, Expenses `₹10,000`, Income `₹0`, Available credit `₹1,19,000`, Utilization `4.8%` (`480 bps`), Tracked net position `₹40,000`.
2. **Card cashback & rebates:** `card_cashback`, `bank_cashback`, `statement_credit`, `reward_redemption`, `purchase_rebate` (linked refund cap, edit via `update_card_cashback`, void, reserved-metadata spoof attempt blocked, `overpaid_paise` preserved when paid in full).
3. **Loan:** Bank `₹50,000`, disbursal `₹1,00,000`, payment `₹4,000` principal + `₹1,000` interest → Bank `₹1,45,000`, Loan owed `₹96,000`, Income `₹0`, Expenses `₹1,000`, Tracked net position `₹49,000`.
4. **Personal lending:** Bank `₹50,000`, lend `₹10,000`, repay `₹3,000` → Bank `₹43,000`, Receivable `₹7,000`, Income `₹0`, Expenses `₹0`, Tracked net position `₹50,000`.
5. **Edge cases:** EMI schedule principal sum exactness, zero-interest & final installment rounding, early repayment & foreclosure + atomic void restoration, concurrent loan repayments preventing over-repayment, atomic linked-tx failure rollback, opening liability balance lock, Feb/leap-year/30-day cycle dates, frozen historical statement snapshot (`statement_snapshot_differs`), debt write-off & forgiveness, cross-user & `anon` denial, `mark_wishlist_bought` blocking loans, default-account selection never picking credit cards/liabilities for cash income, module toggle persistence while keeping balances in totals, and existing income/expense/transfer/budget/wishlist regression suite.

---

## 9. Forensic Evidence — Two Extra Preserved Anonymous Guest Accounts

**Both accounts remain PRESERVED (not deleted).** Origin verified read-only:

| UUID                                   | Username  | Created (UTC)                | `auth.sessions.user_agent`                                                                                | Accounts / Txs / Expenses / Prefs |
| :------------------------------------- | :-------- | :--------------------------- | :-------------------------------------------------------------------------------------------------------- | :-------------------------------- |
| `54f36803-9f7b-46b3-85eb-b5ff7fa91309` | `saver11` | `2026-12-20 15:08:35.471448` | `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.4 ...` | `0 / 0 / 0 / 0`                   |
| `7c351043-6319-4734-8ee0-5d9b58ee3b05` | `saver12` | `2026-12-20 15:08:36.074827` | `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.4 ...` | `0 / 0 / 0 / 0`                   |

**Three independent proofs of synthetic Playwright origin:**
1. **`devices['Desktop Chrome'].userAgent`** in Playwright returns `... Chrome/156.0.8078.4 Safari/537.36` — byte-for-byte identical to both sessions (`node_modules/playwright-core/browsers.json` = `156.0.8078.4`). Installed system Google Chrome is **`159.0.8154.108`**, and prior Android session `saver10` is `Chrome/158.0.0.0`.
2. **`task-2808.log`** timestamp (`2026-12-20 20:38:34+05:30` = **`15:08:34Z`**) finished `capture_mobile_fix.mjs` (which clicked `Browse first`, zero signups) and launched `npx playwright test` (`Running 5 tests using 3 workers`) **1.47s before `saver11`** and **2.07s before `saver12`** were created.
3. The server restarted at `15:10:06Z`, killing `task-2808` before teardown/tracking completed; the clean rerun `task-2818` (`15:11:15Z`) created `saver13`–`saver17` (already deleted atomically). Both `saver11` and `saver12` have `is_anonymous = true`, `email IS NULL`, `identities_cnt = 0`, empty metadata, and zero financial rows.

**Exact proposed 2-UUID cleanup SQL (DO NOT RUN until approved):**

```sql
DO $$
DECLARE
  v_target_ids uuid[] := ARRAY[
    '54f36803-9f7b-46b3-85eb-b5ff7fa91309'::uuid,
    '7c351043-6319-4734-8ee0-5d9b58ee3b05'::uuid
  ];
  v_matched int;
  v_valid int;
  v_pre_other uuid[];
  v_post_other uuid[];
  v_deleted int;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '20s', true);

  SELECT count(*), count(*) FILTER (WHERE is_anonymous = true AND email IS NULL)
    INTO v_matched, v_valid
  FROM auth.users WHERE id = ANY(v_target_ids);
  IF v_matched <> 2 OR v_valid <> 2 THEN
    RAISE EXCEPTION 'Target revalidation failed: matched=%, valid=%', v_matched, v_valid;
  END IF;

  IF EXISTS (SELECT 1 FROM public.financial_accounts WHERE user_id = ANY(v_target_ids))
     OR EXISTS (SELECT 1 FROM public.ledger_transactions WHERE user_id = ANY(v_target_ids))
     OR EXISTS (SELECT 1 FROM public.expenses WHERE user_id = ANY(v_target_ids))
     OR EXISTS (SELECT 1 FROM public.groups WHERE owner_id = ANY(v_target_ids))
     OR EXISTS (SELECT 1 FROM public.friendships WHERE requester_id = ANY(v_target_ids) OR addressee_id = ANY(v_target_ids)) THEN
    RAISE EXCEPTION 'Target users unexpectedly own data; aborting';
  END IF;

  SELECT array_agg(id ORDER BY id) INTO v_pre_other
  FROM auth.users WHERE NOT (id = ANY(v_target_ids));
  IF COALESCE(array_length(v_pre_other, 1), 0) <> 11 THEN
    RAISE EXCEPTION 'Expected 11 remaining users, found %', COALESCE(array_length(v_pre_other, 1), 0);
  END IF;

  DELETE FROM auth.users
  WHERE id = ANY(v_target_ids) AND is_anonymous = true AND email IS NULL;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted <> 2 THEN
    RAISE EXCEPTION 'Deleted count mismatch: % (expected 2)', v_deleted;
  END IF;

  SELECT array_agg(id ORDER BY id) INTO v_post_other FROM auth.users;
  IF v_post_other IS DISTINCT FROM v_pre_other THEN
    RAISE EXCEPTION 'Remaining user set changed unexpectedly';
  END IF;
END $$;
```
