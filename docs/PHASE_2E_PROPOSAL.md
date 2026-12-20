# SpendItWise — Phase 2E Architecture & Implementation Proposal

**Status:** **PROPOSAL ONLY — Awaiting Explicit Approval** (no migrations, schema changes, or Phase 2E code written yet)  
**Target Pre-Launch Dev DB:** `oxsnubephyhdpjrldzqz` (free tier, exact integer-paise `INR`, `Asia/Kolkata` IST)  
**Prerequisites Completed:** Phase 1A/1B (security & performance), Phase 2A (unified ledger), Phase 2B (accounts/income/transfers/refunds/history), Phase 2C/2D (Emerald/Obsidian themes, SpendItWise brand, onboarding & toggleable modules, net Reports, clean mobile nav).

---

## 1. Core Accounting Model (Unified Ledger Integration)

Zero second accounting system: **every** credit card purchase, repayment, loan disbursal, personal IOU, and EMI installment posts atomically into existing `public.ledger_transactions` and `public.ledger_postings` (exact `bigint` paise, `INR`, `client_request_id` idempotency, `ledger_audit_log`, soft `voided` reversal).

### Sign Convention (Single Consistent Rule)

Store `signed_amount_paise` per posting relative to the account's natural **asset-equivalent wealth sign** (OR keep strictly positive magnitude in `account_balances` per class). Recommended **unified net-worth sign** (simplest to audit — `SUM(all postings)` always equals net worth delta!):

| Account Class      | `account_type` Values                                              | Normal Balance                          | Meaning of Balance                                       |
| :----------------- | :----------------------------------------------------------------- | :-------------------------------------- | :------------------------------------------------------- |
| `asset` (existing) | `cash`, `savings_bank`, `current_bank`, `digital_wallet`, `custom` | `>= 0`                                  | Liquid money you have (**Available money**)              |
| `liability` (new)  | `credit_card`, `loan_payable`, `personal_debt`                     | `<= 0` (displayed positive as **Owed**) | Money you owe others (`owed_paise = -raw_balance_paise`) |
| `receivable` (new) | `loan_receivable`                                                  | `>= 0`                                  | Money others owe you (**Owed to you**)                   |

> **Why this sign convention is rock-solid:**
>
> - **Liquid Available money** = `SUM(asset balances)` (unchanged from Phase 2B!).
> - **Total Liabilities (Owed)** = `SUM(-liability balances)`.
> - **Receivables (Owed to you)** = `SUM(receivable balances)`.
> - **Net Position** = `Available money + Receivables − Total Liabilities` = `SUM(all active postings + opening balances)` — zero sign confusion, zero double counting!

### Exact Transaction Mechanics

| Scenario                                                                | `tx_type`                            | `ledger_postings`                                                                                  | Income / Expense Impact                                                | Legacy `public.expenses`                           |
| :---------------------------------------------------------------------- | :----------------------------------- | :------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------- | :------------------------------------------------- |
| Credit card purchase `₹1,500` (Food)                                    | `expense`                            | `credit_card`: `-150000` (increases owed by `₹1,500`)                                              | **Expense `+₹1,500`** (counts in budgets & reports once!)              | 1 synced row (`₹1,500`)                            |
| Credit card refund `₹300`                                               | `refund`                             | `credit_card`: `+30000` (reduces owed by `₹300`)                                                   | **Net Expense `−₹300`** (capped at original purchase)                  | Deducted via refund view                           |
| Pay credit card bill `₹1,200` (HDFC → Card)                             | `transfer`                           | `HDFC`: `-120000`, `credit_card`: `+120000`                                                        | **Neither income nor expense** (no double count!)                      | None                                               |
| Loan received `₹1,00,000` (disbursed to HDFC)                           | `transfer`                           | `loan_payable`: `-10000000`, `HDFC`: `+10000000`                                                   | **Neither income nor expense** (cash + liability cancel)               | None                                               |
| Loan given `₹20,000` (from HDFC to friend)                              | `transfer`                           | `HDFC`: `-2000000`, `loan_receivable`: `+2000000`                                                  | **Neither income nor expense** (asset → receivable)                    | None                                               |
| Personal debt repayment (you repay `₹5,000`)                            | `transfer`                           | `HDFC`: `-500000`, `personal_debt`: `+500000`                                                      | **Neither income nor expense**                                         | None                                               |
| Friend repays IOU `₹5,000` (to HDFC)                                    | `transfer`                           | `loan_receivable`: `-500000`, `HDFC`: `+500000`                                                    | **Neither income nor expense**                                         | None                                               |
| EMI / Loan repayment `₹10,000` (`₹8,200` principal + `₹1,800` interest) | `loan_payment` (compound atomic RPC) | `HDFC`: `-1000000`, `loan_payable`: `+820000`, **expense posting/linked child**: `₹1,800` interest | **Expense `+₹1,800` only** (principal reduces liability, NOT expense!) | 1 synced row (`₹1,800` Interest/EMI Fees category) |
| Interest earned on loan given (`₹500`)                                  | `income` (`Interest` source)         | `HDFC`: `+50000`                                                                                   | **Income `+₹500`**                                                     | None                                               |
| Credit card late fee / annual fee (`₹500`)                              | `expense`                            | `credit_card`: `-50000`                                                                            | **Expense `+₹500`**                                                    | 1 synced row                                       |

_(Alternative for EMI split to keep `enforce_ledger_posting_invariants()` crystal simple: a single atomic RPC `record_loan_payment(...)` writes **two linked ledger transactions** under a shared `metadata.payment_group_id` — (1) `transfer` for principal `₹8,200`, (2) `expense` for interest `₹1,800` — both sharing deterministic idempotency keys `.../:principal` and `.../:interest` and atomic voiding together! Zero weakening of existing transfer invariants!)_

---

## 2. Proposed Additive Database Schema (1–2 Migrations, Zero Destructive Changes)

### A. Expand Enums (Additive Only)

- `account_class`: add `'liability'`, `'receivable'` (existing `'asset'` untouched).
- `account_type`: add `'credit_card'`, `'loan_payable'`, `'loan_receivable'`, `'personal_debt'`.
- Seed 1 system expense category: `Loan Interest & Fees` (`user_id IS NULL`) if missing; add `Loan Interest` system income source if missing.

### B. `public.credit_card_details` (1:1 extension of `financial_accounts` where `account_type = 'credit_card'`)

- `account_id uuid PRIMARY KEY REFERENCES public.financial_accounts(id) ON DELETE CASCADE`
- `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
- `issuer_name text` (optional, e.g. `"HDFC"`, `"ICICI"`)
- `last4 text CHECK (last4 IS NULL OR last4 ~ '^[0-9]{4}$')` _(NEVER store full card numbers, CVVs, PINs, or OTPs!)_
- `network text CHECK (network IS NULL OR network IN ('visa','mastercard','rupay','amex','other'))`
- `credit_limit_paise bigint NOT NULL CHECK (credit_limit_paise > 0 AND credit_limit_paise <= 999999999999)`
- `statement_day int NOT NULL CHECK (statement_day BETWEEN 1 AND 31)`
- `due_day int CHECK (due_day IS NULL OR due_day BETWEEN 1 AND 31)` _(or `due_offset_days int` 1–45; pick one rule cleanly!)_
- `annual_fee_paise bigint NOT NULL DEFAULT 0 CHECK (annual_fee_paise >= 0)`
- `created_at`, `updated_at`
- Owner-only InitPlan RLS (`SELECT`, `INSERT`, `UPDATE`), `DELETE`/`PUBLIC`/`anon` revoked, ownership trigger ensuring `financial_accounts.user_id = NEW.user_id AND account_type = 'credit_card'`.

### C. `public.loans` (1:1 extension of `financial_accounts` for `loan_payable`, `loan_receivable`, `personal_debt`)

- `account_id uuid PRIMARY KEY REFERENCES public.financial_accounts(id) ON DELETE CASCADE`
- `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
- `direction text NOT NULL CHECK (direction IN ('borrowed','lent'))`
- `loan_kind text NOT NULL CHECK (loan_kind IN ('emi_loan','personal_debt'))`
- `counterparty_name text NOT NULL CHECK (char_length(btrim(counterparty_name)) BETWEEN 1 AND 120)`
- `principal_paise bigint NOT NULL CHECK (principal_paise > 0 AND principal_paise <= 999999999999)`
- `annual_interest_bps int NOT NULL DEFAULT 0 CHECK (annual_interest_bps BETWEEN 0 AND 10000)` _(basis points: `1050` = `10.50%` p.a., exact integer — zero float drift!)_
- `interest_type text NOT NULL DEFAULT 'none' CHECK (interest_type IN ('none','reducing_balance','simple_flat'))`
- `tenure_months int CHECK (tenure_months IS NULL OR tenure_months BETWEEN 1 AND 480)`
- `start_date date NOT NULL`
- `emi_day int CHECK (emi_day IS NULL OR emi_day BETWEEN 1 AND 31)`
- `computed_emi_paise bigint CHECK (computed_emi_paise IS NULL OR computed_emi_paise > 0)`
- `status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','closed'))`
- `note text CHECK (note IS NULL OR char_length(note) <= 280)`
- `created_at`, `updated_at`

### D. `public.loan_installments` (Pre-Generated Deterministic EMI Schedule)

- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `loan_account_id uuid NOT NULL REFERENCES public.loans(account_id) ON DELETE CASCADE`
- `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
- `installment_no int NOT NULL CHECK (installment_no >= 1)`
- `due_date date NOT NULL`
- `opening_principal_paise bigint NOT NULL CHECK (opening_principal_paise >= 0)`
- `principal_paise bigint NOT NULL CHECK (principal_paise >= 0)`
- `interest_paise bigint NOT NULL CHECK (interest_paise >= 0)`
- `total_paise bigint NOT NULL CHECK (total_paise = principal_paise + interest_paise)`
- `closing_principal_paise bigint NOT NULL CHECK (closing_principal_paise >= 0)`
- `status text NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming','paid','partial','skipped'))`
- `principal_tx_id uuid REFERENCES public.ledger_transactions(id) ON DELETE SET NULL`
- `interest_tx_id uuid REFERENCES public.ledger_transactions(id) ON DELETE SET NULL`
- `paid_on date`
- `UNIQUE (loan_account_id, installment_no)`
- Owner-only InitPlan RLS (`SELECT` only for `authenticated`; schedule rows generated/updated exclusively by atomic RPCs!).

### E. Read-Only `security_invoker = true` Views (Strictly `SELECT` for `authenticated`)

- `public.credit_card_summary`: `account_id`, `user_id`, `name`, `credit_limit_paise`, `owed_paise`, `available_credit_paise`, `utilization_bps` (exact integer basis points, e.g., `2450` = `24.50%`), `current_cycle_start`, `current_cycle_end`, `next_due_date`, `statement_spend_paise`, `unbilled_spend_paise`.
- `public.net_worth_summary`: `user_id`, `liquid_assets_paise`, `receivables_paise`, `liabilities_paise`, `net_worth_paise`.

---

## 3. Exact Integer-Paise Math & Rounding Rules

1. **Credit Utilization (integer bps):** `ROUND(owed_paise * 10000 / credit_limit_paise)` (clamped if over-limit, flagged `over_limit = true`).
2. **Billing Cycle Window (`Asia/Kolkata`):** Clamp `statement_day` to month length (e.g. `31` → `Feb 28/29`). If `today <= clamped_stmt_day`, cycle runs from `(prev_month stmt_day + 1)` to `(this_month stmt_day)`. Next due date derives from `due_day` (next occurrence after `statement_end`).
3. **Reducing-Balance EMI Schedule (exact paise):**
   - Monthly rate $r = \text{annual\_interest\_bps} / 10000 / 12$.
   - If $r = 0$: $\text{base} = \lfloor P / n \rfloor$, remainder distributed `+1` paise on final installment.
   - If $r > 0$: compute standard EMI rounded to nearest integer paise using high-precision formula in SQL (`numeric(30,12)`) or pure TS mirror (`src/lib/loans.ts`).
   - For installments $1 \dots n - 1$: `interest_k = round(opening_k * r)`, `principal_k = min(emi - interest_k, opening_k)`.
   - For installment $n$: **exact residual closure** `principal_n = opening_n`, `interest_n = round(opening_n * r)`, `closing_n = 0`.
   - Invariant enforced in DB & unit tests: `SUM(principal_paise) === original_principal_paise`!
4. **Prepayment / Partial Payment:** Supported in `record_loan_payment` RPC; updates `status = 'partial'` or `'paid'`, re-evaluates `loans.status = 'closed'` when `owed_paise === 0`!

---

## 4. Security & Privacy Safeguards

- **Zero sensitive banking data:** explicit warning & schema validation forbidding full card numbers (only optional `last4`), CVVs, UPI PINs, banking passwords, or OTPs.
- **Explicit auth & ownership in every RPC:** `record_credit_card_repayment`, `create_credit_card`, `create_loan_with_schedule`, `record_loan_payment`, `void_loan_payment` all check `auth.uid()`, account ownership, active status, idempotency key (`client_request_id`), and `FOR UPDATE` row locking.
- **Strict social isolation:** friends/groups NEVER see credit cards, limits, utilization, loans, counterparties, debts, or net worth.
- **Toggleable module:** add `'cards'` and `'loans'` keys to `enabled_modules` in `src/lib/preferences.ts` — default **off** for simple beginners who choose `"Just keeping it simple"`, **on** or toggleable anytime in Profile with zero locks!

---

## 5. Planned UI & Files (Phase 2E Implementation Sequence)

1. `supabase/migrations/20261221XXXXXX_phase2e_cards_and_loans.sql` (enums, 3 tables, 2 views, triggers, atomic RPCs, InitPlan RLS, revoked excess grants).
2. `src/lib/loans.ts` (pure exact-paise EMI/utilization/billing-cycle math + unit tests `tests/loans.test.ts`).
3. `src/lib/cards.ts` (typed hooks & mutations for credit cards, utilization, repayments, statements).
4. `src/routes/cards.tsx` (`/cards`) + `src/components/CreditCardDialog.tsx` + `src/components/CardPaymentDialog.tsx`.
5. `src/routes/loans.tsx` (`/loans`) + `src/components/LoanDialog.tsx` + `src/components/LoanPaymentDialog.tsx`.
6. Minimal Dashboard integration in `src/routes/index.tsx` (optional **Liabilities / Net Worth** card gated by `modules.cards || modules.loans` — **Available money** remains visually distinct from **Net worth**!).
7. Minimal `/add` integration (`src/routes/add.tsx`): credit cards appear in `Paid from` selector for expenses (clearly labeled `"Credit card · ₹X owed / ₹Y avail"`), never confused with bank cash!
8. Update `e2e/phase2e.spec.ts`, rolled-back SQL test suite (card purchase → bill payment → zero double count; loan disbursal → EMI principal/interest split → exact balance closure; cross-user & anon denied).

---

## 6. Decisions Requested Before Implementing Phase 2E

1. **Approve the unified sign convention & dual-tx EMI split** (`transfer` for principal + `expense` for interest, keeping existing `transfer` invariants untouched)?
2. **Due date rule for credit cards:** fixed `due_day` of month (e.g., statement 15th, due 5th of next month) vs `due_offset_days` (e.g., 20 days after statement)?
3. **Opening balances for existing cards/loans:** allow entering an existing `current_owed_paise` opening balance (excluded from income/expense, same safe lock as bank accounts once postings exist)?
4. **Default module visibility:** keep `cards` and `loans` **hidden by default** for `"Just keeping it simple"` / new onboarding users until toggled on (or enabled for `professional`/`business`/`freelancer`)?
5. **Confirm scope:** should we apply Phase 2E migrations to `oxsnubephyhdpjrldzqz` **after** your review of the exact SQL? _(Phase 3A `recurring_rules` draft remains paused and untouched until after Phase 2E!)_
