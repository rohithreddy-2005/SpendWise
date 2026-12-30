# SpendItWise Financial Architecture & Calculation Rules

**Last Updated:** 2026-12-20 (Phase 2E: Credit Cards, Cashback, Loans, EMIs & Receivables)  
**Migrations:** `20261214220000`–`20261214220400` (Phase 2A) + `20261221100000`–`20261221100230` (Phase 2E)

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

## 6. Phase 2E Extensions — Credit Cards, Cashback, Loans, EMIs & Receivables

- **Sign convention:**
  - `asset` (bank/cash/wallet): positive balance = money owned.
  - `liability` (`credit_card`, `loan_payable`, `personal_debt`): negative balance = amount owed.
  - `credit_card` intentional overpayment: positive raw balance is **preserved** as `overpaid_paise` (never silently clamped to `0`) and added back inside `net_worth_summary`.
  - `receivable` (`loan_receivable`, money lent): positive balance = money owed to you.
- **Available money vs Tracked net financial position (`net_worth_summary`):**
  - `Available money` remains strictly active `account_class = 'asset'` accounts.
  - `Tracked net financial position = liquid_assets + archived_assets + card_credit + receivables − card_owed − archived_card_owed − loan_owed − other_payable`.
  - Credit limits and unredeemed reward points are **never** included in Available money or Tracked net financial position.
  - Disabling the `cards` or `loans` UI module hides navigation only — balances remain included in `net_worth_summary`.
- **Credit card billing cycles & frozen statements:**
  - Calendar day clamping handles February (`28`/`29` leap year) and `30`-day months via `app_private.clamp_month_day`.
  - Supports both `fixed_day` and `offset_days` payment due date rules.
  - `credit_card_statements.calculated_balance_paise` is frozen at save time; backdated edits/inserts flag `statement_snapshot_differs = true` without silently rewriting historical statements.
  - Never stores full card numbers, CVVs, PINs, OTPs, or banking credentials (optional `last4` only).
- **Cashback & monetary rewards (`record_card_cashback` / `update_card_cashback`):**
  - Five explicit kinds: `card_cashback`, `bank_cashback`, `statement_credit`, `reward_redemption` (recorded as income under `Rewards & Cashback` by default) and `purchase_rebate` (recorded as a capped linked `refund` adjusting net expense).
  - Reserved `metadata` keys (`kind`, `cashback_kind`, `payment_group_id`, `leg`) are stripped inside `record_ledger_transaction` to prevent client spoofing.
- **Loans, EMIs, atomic payment groups & debt adjustments:**
  - EMI schedules (`loan_installments`) are **estimated only** (never auto-posted); `none` (0%), `reducing_balance`, and `simple_flat` close the final installment with exact integer-paise residual principal so `SUM(estimated_principal_paise) = principal`.
  - `record_loan_payment` atomically splits **principal** (`transfer`), **interest** (`expense` for borrowed / `income` for lent), and **fee** (`expense` under `Interest & Fees`) inside one `ledger_payment_groups` row.
  - `void_payment_group` reverses all legs atomically, restores installment statuses, and blocks voiding `loan_disbursal` while active repayments exist.
  - `record_debt_write_off` posts bad lent debts as `Debt Write-off` expense and waived payables as `Debt Forgiveness` income.

## 7. Phase 3A Extensions — Recurring Rules, Reminders & Calendar

- `public.recurring_rules` stores schedule templates only (authoritative money state stays strictly in `ledger_transactions` via `record_recurring_rule`).
- Composite `(account_id, user_id)` / `(to_account_id, user_id)` foreign keys plus `guard_recurring_rule_write()` enforce Phase 2E account-type rules (`expense` → `asset` or `credit_card`; `income` → `asset` only; `transfer` → distinct owned accounts).
- `app_private.advance_recurring_date` clamps shorter months and leap years while preserving anchor day (e.g. `Jan 31 → Feb 28 → Mar 31`, `Feb 29 → Feb 28 → Feb 29`).
- Every posted occurrence uses deterministic idempotency key `recurring:<rule_id>:<due_date>` so retries and bounded `process_due_auto_recurring()` catch-ups (`12`/rule, `50`/call) can never double-post.

## 8. Phase 3B Extensions — Manual Investments & Complete Net Worth

- `public.investment_holdings` stores units as exact integer micros (`1 unit = 1,000,000 micros`) and cost basis / manual unit prices as exact integer paise (zero live market APIs).
- Cash `buy` transfers cash from a bank/cash account into an `investment_account` (never inflates expenses).
- `sell` reduces proportional average-cost basis, transfers `min(proceeds, cost_removed)` back to cash, and records profit (`Realized Capital Gains` income) or loss (`Investment Loss` expense) atomically so `investment_account` balance stays aligned with remaining cost basis.
- `dividend` posts `Dividends & Interest` income; `valuation` updates `current_price_paise` only (never income/expense).
- `complete_net_worth_summary` computes `non_investment_net_paise + investment_market_value_paise` so investments are **never double-counted**.
