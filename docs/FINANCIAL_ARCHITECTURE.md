# SpendItWise Financial Architecture & Calculation Rules

**Last Updated:** 2026-12-14  
**Migration:** `supabase/migrations/20261214220000_phase2a_unified_ledger.sql`

## 1. Core Principles

- **Single authoritative source of truth:** `ledger_transactions` + `ledger_postings`.
- **Controlled compatibility bridge:** `public.expenses` preserves compatibility with budgets, groups, friends, gamification (`on_expense_points`, `sync_gamification`), and `wishlist_items.bought_expense_id`. Direct client `INSERT`/`UPDATE`/`DELETE` on `public.expenses` is **revoked** from `authenticated` — every mutation passes atomically through `SECURITY DEFINER` RPCs.
- **Private workspace isolation:** `financial_accounts`, `ledger_transactions`, `ledger_postings`, and `ledger_audit_log` are strictly owner-only (`user_id = (select auth.uid())`). Private account names, balances, and income are never exposed to friends or group members.
- **Soft voiding:** Deleting a transaction sets `status = 'voided'`, records `voided_at` / `void_reason` / audit entry, preserves the idempotency key (`client_request_id`) to stop offline sync resurrection, and removes the linked `public.expenses` row so budgets update immediately.

## 2. Exact Monetary Arithmetic (Integer Paise)

- Currency for Phase 2A & 2B: **`INR`** (`1 INR = 100 paise`).
- Server storage: PostgreSQL `bigint` paise bounded to `[-999,999,999,999, +999,999,999,999]` (`±₹9,999,999,999.99`), matching `public.expenses.amount numeric(12,2)` and safely inside JS `Number.MAX_SAFE_INTEGER`.
- Client math: `src/lib/money.ts` parses decimal strings via digit splitting (`parseRupeesToPaise`) — zero floating-point multiplication!
- Formatting: `Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" })`.

## 3. Financial Calculation Definitions

- **Timezone & business date:** `Asia/Kolkata` (IST). Dates stored as PostgreSQL `date` (`YYYY-MM-DD`).
- **Account balance (`account_balances` view):**
  `opening_balance_paise + SUM(signed_amount_paise)` across `status = 'posted' AND NOT is_demo` postings.
- **Available money:** `SUM(current_balance_paise)` across `account_class = 'asset'` and `status = 'active'`. Any **archived** asset account with a non-zero balance is displayed separately so funds never vanish silently.
- **Monthly Income:** `SUM(amount_paise)` where `tx_type = 'income'`, `status = 'posted'`, `NOT is_demo`, within `[monthStart, nextMonthStart)`. Opening balances, transfers, adjustments, and refunds are **excluded**.
- **Monthly Expenses (net):** `SUM(expense) − SUM(refund)` where `status = 'posted'`, `NOT is_demo`, within `[monthStart, nextMonthStart)`. Transfers and adjustments are **excluded**.
- **Monthly Surplus:** `Monthly Income − Monthly Expenses (net)`. Distinct from **Available money**.
- **Demo data:** Always flagged `is_demo = true` and strictly excluded from account balances, `ledger_monthly_summary`, and gamification.

## 4. Posting & Integrity Invariants

| Transaction Type | Postings Required                                  | Linked Record Rules                                                  |
| :--------------- | :------------------------------------------------- | :------------------------------------------------------------------- |
| `income`         | 1 posting (`+amount_paise`, `income_in`)           | Valid `income_source_id` (`NULL` default or own)                     |
| `expense`        | 1 posting (`-amount_paise`, `expense_out`)         | Valid `expense_category_id`; synced `public.expenses` row            |
| `expense` legacy | 0 postings (`legacy_expense_id IS NOT NULL`)       | Displayed as "Unassigned account"; never fabricates balance          |
| `transfer`       | 2 postings across distinct accounts summing to `0` | Excluded from income/expense/surplus; accounts locked in UUID order  |
| `refund`         | 1 posting (`+amount_paise`, `refund_in`)           | Linked `related_tx_id` posted expense; cumulative refunds ≤ original |
| `adjustment`     | 1 posting (`±abs(diff)`, `adjustment`)             | Created strictly via `reconcile_account_balance()` under row lock    |

## 5. Pre-Opening Dates, Editing, Voiding & Idempotency

- **Opening balances:** Immutable via direct edit once any posting references the account (`guard_financial_account_write`). Use `reconcile_account_balance()` for adjustments.
- **Transactions before `opening_balance_date`:** Rejected inside RPCs so historical activity already inside the opening balance is never double-counted.
- **Refund protections:** Original expenses cannot be lowered below cumulative posted refunds or voided while posted refunds remain.
- **Wishlist consistency:** Voiding a wishlist-linked expense resets `wishlist_items.status = 'planned'` and clears `bought_expense_id`.
- **Idempotency:** `client_request_id` stores a SHA-256 `request_fingerprint`. Exact retries return the original transaction ID; reusing the key with different details fails with `ERRCODE '22023'`.
