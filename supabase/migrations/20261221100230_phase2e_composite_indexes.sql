-- Phase 2E composite FK covering indexes (clears all 5 unindexed_foreign_keys INFO lints).

CREATE INDEX IF NOT EXISTS credit_card_statements_acct_user_idx
  ON public.credit_card_statements (account_id, user_id);

CREATE INDEX IF NOT EXISTS ledger_payment_groups_acct_user_idx
  ON public.ledger_payment_groups (primary_account_id, user_id);

CREATE INDEX IF NOT EXISTS ledger_payment_groups_inst_user_idx
  ON public.ledger_payment_groups (loan_installment_id, user_id)
  WHERE loan_installment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ledger_transactions_pg_user_idx
  ON public.ledger_transactions (payment_group_id, user_id)
  WHERE payment_group_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS loan_installments_loan_user_idx
  ON public.loan_installments (loan_account_id, user_id);
