# SpendItWise Phase 2E Implementation Summary

**Date:** 2026-12-20  
**Branch:** `phase1a-security`  
**Target Pre-Launch Dev DB:** `oxsnubephyhdpjrldzqz` (`34/34` migrations applied)

## 1. Scope Delivered

Phase 2E adds optional, module-gated (`cards: false`, `loans: false` by default — zero paid locks) **Credit Cards, Cashback/Rewards, Loans, EMI Schedules, Personal Debts, Receivables, and Tracked Net Financial Position**, fully integrated with the unified integer-paise (`INR`, `Asia/Kolkata`) financial ledger.

### Database Migrations (`supabase/migrations/`)

1. `20261221100000_phase2e_enums.sql` (`20261220153202`): extends `account_class` (`receivable`) and `account_type` (`credit_card`, `loan_payable`, `loan_receivable`, `personal_debt`).
2. `20261221100100_phase2e_schema_and_views.sql` (`20261220153254`): adds system categories (`Interest & Fees`, `Debt Write-off`), system income sources (`Loan Interest`, `Debt Forgiveness`, `Rewards & Cashback`), updates `user_preferences.enabled_modules` default (`cards: false`, `loans: false`), creates `ledger_payment_groups`, `credit_card_details`, `credit_card_statements`, `loans`, `loan_installments` with owner-only InitPlan RLS & composite `(id, user_id)` FKs, `app_private` calendar/EMI/guard helpers, and `security_invoker` views `credit_card_summary`, `loan_summary`, and `net_worth_summary`.
3. `20261221100200_phase2e_rpcs_core.sql` (`20261220154057`): adds `void_payment_group`, hardens `record_ledger_transaction` (strips reserved metadata keys; blocks direct non-asset income), `update_ledger_transaction`, `void_ledger_transaction` (cascades grouped voids), and `mark_wishlist_bought` (blocks loan/receivable accounts).
4. `20261221100210_phase2e_rpcs_cards.sql` (`20261220154126`): adds `create_credit_card`, `update_credit_card_settings`, `upsert_card_statement`, `record_card_repayment`, `record_card_cashback`, `update_card_cashback`.
5. `20261221100220_phase2e_rpcs_loans.sql` (`20261220154200`): adds `create_loan_with_schedule`, `record_loan_payment`, `record_debt_write_off`, `update_loan_settings`.
6. `20261221100230_phase2e_composite_indexes.sql` (`20261220154223`): adds composite foreign-key covering indexes clearing all 5 Phase 2E `unindexed_foreign_keys` advisor notices.

All 15 Phase 2E RPCs have `EXECUTE` explicitly revoked from `PUBLIC` and `anon` and granted strictly to `authenticated`. All three Phase 2E views deny `anon` `SELECT` access.

### Application Layer

- Pure math module: [finance-math.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/lib/finance-math.ts)
- Data/mutation hooks: [cards.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/lib/cards.ts), [loans.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/lib/loans.ts), [ledger.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/lib/ledger.ts), [preferences.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/lib/preferences.ts)
- Routes & dialogs: [cards.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/cards.tsx), [CreditCardDialog.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/CreditCardDialog.tsx), [CardActionsDialog.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/CardActionsDialog.tsx), [loans.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/loans.tsx), [LoanDialog.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/LoanDialog.tsx), [LoanActionsDialog.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/LoanActionsDialog.tsx)
- Compatibility updates: [accounts.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/accounts.tsx), [add.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/add.tsx), [transactions.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/transactions.tsx), [TransactionDialog.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/TransactionDialog.tsx), [ReceiptScanner.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/ReceiptScanner.tsx), [MarkBoughtDialog.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/MarkBoughtDialog.tsx), [AppShell.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/AppShell.tsx), [index.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/index.tsx)

## 2. Data-Preserving Rollback Strategy

Because PostgreSQL enum values cannot be removed safely once created, rollback is **soft and data-preserving**:

1. Hide the `cards` and `loans` modules via `user_preferences.enabled_modules` (no balances deleted).
2. Restore pre-Phase-2E backup snapshot (`scratch/pre-phase2e-backup-20261220.json`) only if schema reversion is ever explicitly approved.
3. Prefer forward-fix migrations over dropping `credit_card_*`, `loans`, `loan_installments`, or `ledger_payment_groups` tables that may contain user records.

## 3. Known Limitations

- True two-connection simultaneous loan repayment concurrency test cannot run across a single HTTP MCP session (`FOR UPDATE` row locking + SHA-256 `request_fingerprint` idempotency are verified sequentially and in SQL review).
- Live Google OAuth / `linkIdentity` / email-password flows and AI API calls remain postponed/manual.
- `tests/db-security.test.ts` (8 HTTP tests) remains guarded and skipped against `oxsnubephyhdpjrldzqz`.
