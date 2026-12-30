CREATE OR REPLACE FUNCTION app_private.advance_recurring_date(
  p_date date,
  p_frequency text,
  p_interval int,
  p_anchor_day int DEFAULT NULL
)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
SET search_path = 'pg_catalog'
AS $$
DECLARE
  v_target_month date;
  v_last_dom int;
  v_desired int;
BEGIN
  IF p_date IS NULL OR p_interval IS NULL OR p_interval < 1 THEN
    RAISE EXCEPTION 'Invalid recurring schedule parameters.' USING ERRCODE = '22023';
  END IF;
  IF p_frequency = 'daily' THEN
    RETURN p_date + p_interval;
  ELSIF p_frequency = 'weekly' THEN
    RETURN p_date + (p_interval * 7);
  ELSIF p_frequency = 'monthly' THEN
    v_target_month := (date_trunc('month', p_date)::date + make_interval(months => p_interval))::date;
    v_last_dom := EXTRACT(DAY FROM (v_target_month + interval '1 month' - interval '1 day'))::int;
    v_desired := COALESCE(p_anchor_day, EXTRACT(DAY FROM p_date)::int);
    RETURN (v_target_month + (LEAST(GREATEST(v_desired, 1), v_last_dom) - 1))::date;
  ELSIF p_frequency = 'yearly' THEN
    v_target_month := (date_trunc('month', p_date)::date + make_interval(years => p_interval))::date;
    v_last_dom := EXTRACT(DAY FROM (v_target_month + interval '1 month' - interval '1 day'))::int;
    v_desired := COALESCE(p_anchor_day, EXTRACT(DAY FROM p_date)::int);
    RETURN (v_target_month + (LEAST(GREATEST(v_desired, 1), v_last_dom) - 1))::date;
  END IF;
  RAISE EXCEPTION 'Unsupported recurring frequency: %', p_frequency USING ERRCODE = '22023';
END $$;

REVOKE ALL ON FUNCTION app_private.advance_recurring_date(date, text, int, int) FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.recurring_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  tx_type public.ledger_tx_type NOT NULL CHECK (tx_type IN ('expense', 'income', 'transfer')),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0 AND amount_paise <= 999999999999),
  frequency text NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'yearly')),
  interval_count int NOT NULL DEFAULT 1 CHECK (interval_count BETWEEN 1 AND 24),
  day_of_month int CHECK (day_of_month IS NULL OR day_of_month BETWEEN 1 AND 31),
  start_date date NOT NULL,
  next_due_date date NOT NULL,
  end_date date,
  account_id uuid NOT NULL,
  to_account_id uuid,
  expense_category_id uuid REFERENCES public.categories(id) ON DELETE RESTRICT,
  income_source_id uuid REFERENCES public.income_sources(id) ON DELETE RESTRICT,
  note text CHECK (note IS NULL OR char_length(note) <= 280),
  auto_record boolean NOT NULL DEFAULT false,
  reminder_days_before int NOT NULL DEFAULT 1 CHECK (reminder_days_before BETWEEN 0 AND 30),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed')),
  last_recorded_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT recurring_rules_account_fk
    FOREIGN KEY (account_id, user_id)
    REFERENCES public.financial_accounts(id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT recurring_rules_to_account_fk
    FOREIGN KEY (to_account_id, user_id)
    REFERENCES public.financial_accounts(id, user_id)
    ON DELETE CASCADE,
  CHECK (end_date IS NULL OR end_date >= start_date),
  CHECK (
    (tx_type = 'expense' AND expense_category_id IS NOT NULL AND income_source_id IS NULL AND to_account_id IS NULL)
    OR (tx_type = 'income' AND income_source_id IS NOT NULL AND expense_category_id IS NULL AND to_account_id IS NULL)
    OR (tx_type = 'transfer' AND to_account_id IS NOT NULL AND to_account_id <> account_id AND expense_category_id IS NULL AND income_source_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS recurring_rules_user_due_idx ON public.recurring_rules (user_id, status, next_due_date);
CREATE INDEX IF NOT EXISTS recurring_rules_acct_user_idx ON public.recurring_rules (account_id, user_id);
CREATE INDEX IF NOT EXISTS recurring_rules_to_acct_user_idx ON public.recurring_rules (to_account_id, user_id) WHERE to_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS recurring_rules_expense_cat_idx ON public.recurring_rules (expense_category_id) WHERE expense_category_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS recurring_rules_income_src_idx ON public.recurring_rules (income_source_id) WHERE income_source_id IS NOT NULL;

ALTER TABLE public.recurring_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.recurring_rules FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.recurring_rules TO authenticated;

CREATE POLICY recurring_rules_select_own ON public.recurring_rules FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY recurring_rules_insert_own ON public.recurring_rules FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY recurring_rules_update_own ON public.recurring_rules FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY recurring_rules_delete_own ON public.recurring_rules FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

CREATE OR REPLACE FUNCTION public.guard_recurring_rule_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public', 'app_private', 'pg_temp' AS $$
DECLARE v_acct public.financial_accounts%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.id <> OLD.id OR NEW.user_id <> OLD.user_id) THEN
    RAISE EXCEPTION 'Recurring rule owner and id cannot be changed.' USING ERRCODE = '42501';
  END IF;
  NEW.title := btrim(NEW.title);
  NEW.note := NULLIF(btrim(COALESCE(NEW.note, '')), '');
  IF NEW.frequency IN ('monthly', 'yearly') AND NEW.day_of_month IS NULL THEN
    NEW.day_of_month := EXTRACT(DAY FROM NEW.start_date)::int;
  END IF;
  SELECT * INTO v_acct FROM public.financial_accounts a WHERE a.id = NEW.account_id AND a.user_id = NEW.user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account not found or not owned by you.' USING ERRCODE = '42501';
  END IF;
  IF NEW.tx_type = 'transfer' THEN
    IF NOT EXISTS (SELECT 1 FROM public.financial_accounts a WHERE a.id = NEW.to_account_id AND a.user_id = NEW.user_id) THEN
      RAISE EXCEPTION 'Destination account not found or not owned by you.' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.tx_type = 'expense' THEN
    IF v_acct.account_class <> 'asset' AND v_acct.account_type <> 'credit_card' THEN
      RAISE EXCEPTION 'Recurring expenses must use a bank, cash, wallet, or credit card account.' USING ERRCODE = '22023';
    END IF;
    IF NOT app_private.can_use_category(NEW.expense_category_id, NEW.user_id) THEN
      RAISE EXCEPTION 'Please select a valid expense category.' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.tx_type = 'income' THEN
    IF v_acct.account_class <> 'asset' THEN
      RAISE EXCEPTION 'Recurring income must use a bank, cash, or wallet account.' USING ERRCODE = '22023';
    END IF;
    IF NOT app_private.can_use_income_source(NEW.income_source_id, NEW.user_id) THEN
      RAISE EXCEPTION 'Please select a valid income source.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.guard_recurring_rule_write() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER recurring_rules_guard_write BEFORE INSERT OR UPDATE ON public.recurring_rules FOR EACH ROW EXECUTE FUNCTION public.guard_recurring_rule_write();
CREATE TRIGGER recurring_rules_set_updated_at BEFORE UPDATE ON public.recurring_rules FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
