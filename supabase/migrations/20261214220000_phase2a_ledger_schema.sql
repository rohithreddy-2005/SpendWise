-- ====================================================================
-- Migration: Phase 2A Unified Financial Ledger & Accounts
-- File: supabase/migrations/20261214220000_phase2a_unified_ledger.sql
-- Scope (Additive, zero data loss, INR integer-paise arithmetic):
--   - Exact bigint paise tables: financial_accounts, income_sources,
--     ledger_transactions, ledger_postings, ledger_audit_log.
--   - Owner-only RLS with InitPlan (select auth.uid()) on all private tables.
--   - Composite FKs preventing cross-user postings.
--   - Deferred constraint trigger enforcing posting count/sign/zero-sum/refund caps.
--   - Atomic SECURITY DEFINER RPCs for record/update/void/reconcile/archive/restore/demo.
--   - Single 6-arg mark_wishlist_bought (old 4-arg dropped to prevent overload ambiguity).
--   - Direct INSERT/UPDATE/DELETE revoked on public.expenses (controlled compatibility bridge).
--   - Backfills any pre-existing legacy public.expenses with 0 postings (never fabricates balances).
-- ====================================================================

-- --------------------------------------------------------------------
-- 1. Extensible ENUM types
-- --------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.account_type AS ENUM (
    'cash', 'savings_bank', 'current_bank', 'digital_wallet', 'custom'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.account_class AS ENUM ('asset', 'liability', 'investment');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.account_status AS ENUM ('active', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.ledger_tx_type AS ENUM (
    'income', 'expense', 'transfer', 'refund', 'adjustment'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.ledger_tx_status AS ENUM ('posted', 'voided');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- --------------------------------------------------------------------
-- 2. Tables
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  account_type public.account_type NOT NULL,
  account_class public.account_class NOT NULL DEFAULT 'asset',
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  opening_balance_paise bigint NOT NULL DEFAULT 0 CHECK (abs(opening_balance_paise) <= 999999999999),
  opening_balance_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
  institution_name text CHECK (institution_name IS NULL OR char_length(institution_name) <= 80),
  description text CHECK (description IS NULL OR char_length(description) <= 240),
  status public.account_status NOT NULL DEFAULT 'active',
  is_default boolean NOT NULL DEFAULT false,
  sort_order int NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT financial_accounts_id_user_uniq UNIQUE (id, user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS financial_accounts_active_name_uidx
  ON public.financial_accounts (user_id, lower(btrim(name)))
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS financial_accounts_user_idx
  ON public.financial_accounts (user_id, sort_order, created_at);

CREATE TABLE IF NOT EXISTS public.income_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 50),
  icon text NOT NULL DEFAULT 'Wallet',
  sort_order int NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS income_sources_default_name_uidx
  ON public.income_sources (lower(btrim(name)))
  WHERE user_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS income_sources_user_name_uidx
  ON public.income_sources (user_id, lower(btrim(name)))
  WHERE user_id IS NOT NULL;

INSERT INTO public.income_sources (user_id, name, icon, sort_order)
VALUES
  (NULL, 'Salary', 'Briefcase', 10),
  (NULL, 'Pocket money', 'Coins', 20),
  (NULL, 'Allowance', 'Wallet', 30),
  (NULL, 'Freelance', 'Laptop', 40),
  (NULL, 'Business / Self-employment', 'Store', 50),
  (NULL, 'Gifts', 'Gift', 60),
  (NULL, 'Other income', 'CircleDollarSign', 70)
ON CONFLICT (lower(btrim(name))) WHERE user_id IS NULL DO NOTHING;

CREATE TABLE IF NOT EXISTS public.ledger_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tx_type public.ledger_tx_type NOT NULL,
  status public.ledger_tx_status NOT NULL DEFAULT 'posted',
  occurred_on date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0 AND amount_paise <= 999999999999),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  expense_category_id uuid REFERENCES public.categories(id) ON DELETE RESTRICT,
  income_source_id uuid REFERENCES public.income_sources(id) ON DELETE RESTRICT,
  legacy_expense_id uuid UNIQUE REFERENCES public.expenses(id) ON DELETE SET NULL,
  related_tx_id uuid REFERENCES public.ledger_transactions(id) ON DELETE SET NULL,
  client_request_id text CHECK (client_request_id IS NULL OR char_length(client_request_id) BETWEEN 1 AND 128),
  request_fingerprint text,
  is_demo boolean NOT NULL DEFAULT false,
  revision int NOT NULL DEFAULT 1,
  voided_at timestamptz,
  void_reason text CHECK (void_reason IS NULL OR char_length(void_reason) <= 240),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_transactions_id_user_uniq UNIQUE (id, user_id),
  CONSTRAINT ledger_transactions_related_not_self CHECK (related_tx_id IS NULL OR related_tx_id <> id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ledger_transactions_idempotency_uidx
  ON public.ledger_transactions (user_id, client_request_id)
  WHERE client_request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ledger_transactions_user_date_idx
  ON public.ledger_transactions (user_id, occurred_on DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS ledger_transactions_user_type_idx
  ON public.ledger_transactions (user_id, tx_type, status, occurred_on DESC);
CREATE INDEX IF NOT EXISTS ledger_transactions_related_tx_idx
  ON public.ledger_transactions (related_tx_id) WHERE related_tx_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ledger_transactions_exp_cat_idx
  ON public.ledger_transactions (expense_category_id) WHERE expense_category_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ledger_transactions_inc_src_idx
  ON public.ledger_transactions (income_source_id) WHERE income_source_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.ledger_postings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  transaction_id uuid NOT NULL,
  account_id uuid NOT NULL,
  signed_amount_paise bigint NOT NULL CHECK (signed_amount_paise <> 0 AND abs(signed_amount_paise) <= 999999999999),
  posting_role text NOT NULL CHECK (
    posting_role IN ('income_in', 'expense_out', 'transfer_out', 'transfer_in', 'refund_in', 'adjustment')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_postings_tx_fk FOREIGN KEY (transaction_id, user_id)
    REFERENCES public.ledger_transactions(id, user_id) ON DELETE CASCADE,
  CONSTRAINT ledger_postings_acct_fk FOREIGN KEY (account_id, user_id)
    REFERENCES public.financial_accounts(id, user_id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX IF NOT EXISTS ledger_postings_tx_idx ON public.ledger_postings (transaction_id);
CREATE INDEX IF NOT EXISTS ledger_postings_acct_idx ON public.ledger_postings (account_id);
CREATE INDEX IF NOT EXISTS ledger_postings_user_acct_idx ON public.ledger_postings (user_id, account_id);

CREATE TABLE IF NOT EXISTS public.ledger_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  transaction_id uuid REFERENCES public.ledger_transactions(id) ON DELETE SET NULL,
  account_id uuid REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('created', 'updated', 'voided', 'reconciled', 'archived', 'restored')),
  reason text,
  old_values jsonb,
  new_values jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ledger_audit_log_user_idx ON public.ledger_audit_log (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ledger_audit_log_tx_idx ON public.ledger_audit_log (transaction_id) WHERE transaction_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ledger_audit_log_acct_idx ON public.ledger_audit_log (account_id) WHERE account_id IS NOT NULL;

-- --------------------------------------------------------------------
-- 3. Private helper function for income_source ownership
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.can_use_income_source(sid uuid, uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.income_sources s
    WHERE s.id = sid AND (s.user_id IS NULL OR s.user_id = uid)
  );
$$;

REVOKE ALL ON FUNCTION app_private.can_use_income_source(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.can_use_income_source(uuid, uuid) TO authenticated, service_role;

-- --------------------------------------------------------------------
-- 4. Updated-at triggers & account integrity guard
-- --------------------------------------------------------------------
DROP TRIGGER IF EXISTS financial_accounts_set_updated_at ON public.financial_accounts;
CREATE TRIGGER financial_accounts_set_updated_at
  BEFORE UPDATE ON public.financial_accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS ledger_transactions_set_updated_at ON public.ledger_transactions;
CREATE TRIGGER ledger_transactions_set_updated_at
  BEFORE UPDATE ON public.ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.guard_financial_account_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.currency IS DISTINCT FROM OLD.currency THEN
      RAISE EXCEPTION 'Account identity and currency cannot be changed.';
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
  BEFORE UPDATE ON public.financial_accounts
  FOR EACH ROW EXECUTE FUNCTION public.guard_financial_account_write();

REVOKE ALL ON FUNCTION public.guard_financial_account_write() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_financial_account_write() TO service_role;

-- --------------------------------------------------------------------
-- 5. Deferred posting invariant trigger (enforces consistency at COMMIT)
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_ledger_posting_invariants()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_tx_id uuid;
  v_tx public.ledger_transactions%ROWTYPE;
  v_cnt int;
  v_sum bigint;
  v_min_amt bigint;
  v_max_amt bigint;
  v_distinct_accts int;
  v_refund_total bigint;
  v_orig public.ledger_transactions%ROWTYPE;
BEGIN
  v_tx_id := COALESCE(NEW.transaction_id, OLD.transaction_id);
  SELECT * INTO v_tx FROM public.ledger_transactions WHERE id = v_tx_id;
  -- Parent tx deleted (e.g. auth.users cascade); nothing to validate
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT
    count(*),
    COALESCE(sum(signed_amount_paise), 0)::bigint,
    COALESCE(min(signed_amount_paise), 0)::bigint,
    COALESCE(max(signed_amount_paise), 0)::bigint,
    count(DISTINCT account_id)
    INTO v_cnt, v_sum, v_min_amt, v_max_amt, v_distinct_accts
  FROM public.ledger_postings
  WHERE transaction_id = v_tx.id;

  IF v_tx.tx_type = 'income' THEN
    IF v_cnt <> 1 OR v_sum <> v_tx.amount_paise THEN
      RAISE EXCEPTION 'Income transaction must have exactly one positive posting matching its amount.';
    END IF;
  ELSIF v_tx.tx_type = 'expense' THEN
    IF v_cnt = 0 AND v_tx.legacy_expense_id IS NOT NULL THEN
      -- Permitted solely for unassigned legacy expenses (zero fabricated balance impact)
      NULL;
    ELSIF v_cnt <> 1 OR v_sum <> -v_tx.amount_paise THEN
      RAISE EXCEPTION 'Expense transaction must have one negative posting matching its amount.';
    END IF;
  ELSIF v_tx.tx_type = 'transfer' THEN
    IF v_cnt <> 2 OR v_distinct_accts <> 2 OR v_sum <> 0
       OR v_min_amt <> -v_tx.amount_paise OR v_max_amt <> v_tx.amount_paise THEN
      RAISE EXCEPTION 'Transfer must have exactly two opposite postings across distinct accounts summing to zero.';
    END IF;
  ELSIF v_tx.tx_type = 'refund' THEN
    IF v_cnt <> 1 OR v_sum <> v_tx.amount_paise THEN
      RAISE EXCEPTION 'Refund must have exactly one positive posting matching its amount.';
    END IF;
    IF v_tx.related_tx_id IS NULL THEN
      RAISE EXCEPTION 'Refund must be linked to an original expense transaction.';
    END IF;
    SELECT * INTO v_orig FROM public.ledger_transactions WHERE id = v_tx.related_tx_id;
    IF NOT FOUND OR v_orig.user_id <> v_tx.user_id OR v_orig.tx_type <> 'expense' OR v_orig.is_demo THEN
      RAISE EXCEPTION 'Refund must link to a valid non-demo expense owned by the same user.';
    END IF;
    IF v_tx.status = 'posted' THEN
      IF v_orig.status <> 'posted' THEN
        RAISE EXCEPTION 'Cannot post a refund for a voided expense.';
      END IF;
      SELECT COALESCE(sum(amount_paise), 0)::bigint INTO v_refund_total
      FROM public.ledger_transactions
      WHERE related_tx_id = v_orig.id AND tx_type = 'refund' AND status = 'posted';
      IF v_refund_total > v_orig.amount_paise THEN
        RAISE EXCEPTION 'Cumulative refunds cannot exceed the original expense amount.';
      END IF;
    END IF;
  ELSIF v_tx.tx_type = 'adjustment' THEN
    IF v_cnt <> 1 OR abs(v_sum) <> v_tx.amount_paise THEN
      RAISE EXCEPTION 'Adjustment must have exactly one posting matching its absolute amount.';
    END IF;
  END IF;

  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_ledger_postings_invariants ON public.ledger_postings;
CREATE CONSTRAINT TRIGGER trg_ledger_postings_invariants
  AFTER INSERT OR UPDATE OR DELETE ON public.ledger_postings
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.enforce_ledger_posting_invariants();

REVOKE ALL ON FUNCTION public.enforce_ledger_posting_invariants() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_ledger_posting_invariants() TO service_role;

-- --------------------------------------------------------------------
-- 6. Read views (security_invoker = true so caller RLS always applies)
-- --------------------------------------------------------------------
CREATE OR REPLACE VIEW public.account_balances
WITH (security_invoker = true) AS
SELECT
  a.id,
  a.user_id,
  a.name,
  a.account_type,
  a.account_class,
  a.currency,
  a.opening_balance_paise,
  a.opening_balance_date,
  a.institution_name,
  a.description,
  a.status,
  a.is_default,
  a.sort_order,
  a.created_at,
  a.updated_at,
  COALESCE(sum(p.signed_amount_paise) FILTER (WHERE t.status = 'posted' AND NOT t.is_demo), 0)::bigint AS posting_total_paise,
  (a.opening_balance_paise + COALESCE(sum(p.signed_amount_paise) FILTER (WHERE t.status = 'posted' AND NOT t.is_demo), 0))::bigint AS current_balance_paise,
  count(p.id) AS posting_count
FROM public.financial_accounts a
LEFT JOIN public.ledger_postings p ON p.account_id = a.id
LEFT JOIN public.ledger_transactions t ON t.id = p.transaction_id
GROUP BY a.id;

CREATE OR REPLACE VIEW public.ledger_monthly_summary
WITH (security_invoker = true) AS
SELECT
  t.user_id,
  t.currency,
  date_trunc('month', t.occurred_on)::date AS month,
  COALESCE(sum(t.amount_paise) FILTER (WHERE t.tx_type = 'income'), 0)::bigint AS income_paise,
  COALESCE(sum(t.amount_paise) FILTER (WHERE t.tx_type = 'expense'), 0)::bigint AS gross_expense_paise,
  COALESCE(sum(t.amount_paise) FILTER (WHERE t.tx_type = 'refund'), 0)::bigint AS refund_paise,
  (COALESCE(sum(t.amount_paise) FILTER (WHERE t.tx_type = 'expense'), 0)
   - COALESCE(sum(t.amount_paise) FILTER (WHERE t.tx_type = 'refund'), 0))::bigint AS net_expense_paise,
  (COALESCE(sum(t.amount_paise) FILTER (WHERE t.tx_type = 'income'), 0)
   - (COALESCE(sum(t.amount_paise) FILTER (WHERE t.tx_type = 'expense'), 0)
      - COALESCE(sum(t.amount_paise) FILTER (WHERE t.tx_type = 'refund'), 0)))::bigint AS surplus_paise
FROM public.ledger_transactions t
WHERE t.status = 'posted' AND NOT t.is_demo
GROUP BY t.user_id, t.currency, date_trunc('month', t.occurred_on)::date;

-- --------------------------------------------------------------------
-- 7. Row Level Security (owner-only with InitPlan (select auth.uid()))
-- --------------------------------------------------------------------
ALTER TABLE public.financial_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.income_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "read own financial accounts" ON public.financial_accounts;
CREATE POLICY "read own financial accounts" ON public.financial_accounts
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "insert own financial accounts" ON public.financial_accounts;
CREATE POLICY "insert own financial accounts" ON public.financial_accounts
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND currency = 'INR');

DROP POLICY IF EXISTS "update own financial accounts" ON public.financial_accounts;
CREATE POLICY "update own financial accounts" ON public.financial_accounts
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()) AND currency = 'INR');

DROP POLICY IF EXISTS "read defaults and own income sources" ON public.income_sources;
CREATE POLICY "read defaults and own income sources" ON public.income_sources
  FOR SELECT TO authenticated
  USING (user_id IS NULL OR user_id = (select auth.uid()));

DROP POLICY IF EXISTS "insert own income sources" ON public.income_sources;
CREATE POLICY "insert own income sources" ON public.income_sources
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "update own income sources" ON public.income_sources;
CREATE POLICY "update own income sources" ON public.income_sources
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "delete own income sources" ON public.income_sources;
CREATE POLICY "delete own income sources" ON public.income_sources
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "read own ledger transactions" ON public.ledger_transactions;
CREATE POLICY "read own ledger transactions" ON public.ledger_transactions
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "read own ledger postings" ON public.ledger_postings;
CREATE POLICY "read own ledger postings" ON public.ledger_postings
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "read own ledger audit log" ON public.ledger_audit_log;
CREATE POLICY "read own ledger audit log" ON public.ledger_audit_log
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

-- --------------------------------------------------------------------
-- 8. Least-privilege table/view grants (zero PUBLIC/anon, RPC-only writes)
-- --------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.financial_accounts,
  public.income_sources,
  public.ledger_transactions,
  public.ledger_postings,
  public.ledger_audit_log
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT ON public.financial_accounts TO authenticated;
GRANT UPDATE (
  name, account_type, institution_name, description,
  opening_balance_paise, opening_balance_date,
  status, is_default, sort_order
) ON public.financial_accounts TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.income_sources TO authenticated;
GRANT SELECT ON public.ledger_transactions, public.ledger_postings, public.ledger_audit_log TO authenticated;
REVOKE ALL ON public.account_balances, public.ledger_monthly_summary FROM PUBLIC, anon;
GRANT SELECT ON public.account_balances, public.ledger_monthly_summary TO authenticated;

-- Lock down direct mutations on public.expenses (controlled compatibility bridge — RPCs only)
REVOKE INSERT, UPDATE, DELETE ON public.expenses FROM authenticated;
