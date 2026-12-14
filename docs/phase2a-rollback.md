# Phase 2A Rollback & Data-Preserving Recovery Guide

**Rule:** Never drop populated `financial_accounts`, `ledger_transactions`, or `ledger_postings` tables as a routine rollback step once users have recorded real financial history.

## Scenario A — Immediate Recovery (0 Real Ledger Data Recorded)

1. Export/snapshot `financial_accounts`, `ledger_transactions`, `ledger_postings`, and `ledger_audit_log` to gitignored `scratch/` first.
2. Restore the previous 4-arg `mark_wishlist_bought` signature from `scratch/pre-phase2a-backup-20261214.json`.
3. Re-grant direct `INSERT, UPDATE, DELETE ON public.expenses TO authenticated;` only if rolling back application code to pre-Phase-2A.
4. Keep existing `public.expenses`, `budgets`, `categories`, `wishlist_items`, `profiles`, and social tables completely untouched.

## Scenario B — Recovery After Users Have Recorded Real Ledger Data

1. **Freeze writes, keep data:** Do **not** `DROP TABLE` on ledger tables. Revoke `EXECUTE` on write RPCs temporarily or place the app in maintenance notice while diagnosing.
2. **Fix forward:** Write a new backward-compatible migration repairing the offending RPC, view, or trigger without erasing `ledger_transactions`, `ledger_postings`, or `ledger_audit_log`.
3. **Verify invariants:** Re-run `tests/phase1a-catalog-assertions.sql` and the rolled-back PostgreSQL ledger security suite before re-enabling writes.
