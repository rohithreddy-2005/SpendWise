-- Add covering indexes for composite FKs on public.ledger_postings
CREATE INDEX IF NOT EXISTS ledger_postings_acct_user_idx
  ON public.ledger_postings (account_id, user_id);
CREATE INDEX IF NOT EXISTS ledger_postings_tx_user_idx
  ON public.ledger_postings (transaction_id, user_id);
