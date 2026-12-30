# SpendItWise — Security, Database & Financial Reconciliation Audit

**Audit Date:** 2026-12-30  
**Target Supabase Ref:** `oxsnubephyhdpjrldzqz` (dev pre-launch DB, `41/41` migrations applied)  
**Safety:** Zero schema edits, zero data mutations persisted (all SQL tests raised a sentinel rollback exception), zero secrets printed or inspected beyond variable names.

---

## 1. Cross-Module Financial Reconciliation (Live Rolled-Back SQL)

Executed directly against PostgreSQL on `oxsnubephyhdpjrldzqz` using 3 isolated synthetic users (`audit_a`, `audit_b`, `audit_g`) inside a single rolled-back `DO $$ ... RAISE EXCEPTION 'AUDIT_ALL_PASS: ...' $$` block:

| Metric                           | Manual Hand Calculation                                                                                                                               | PostgreSQL Actual (paise) | Discrepancy |
| :------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- | :-----------------------: | :---------: |
| Liquid Assets (`Bank + Cash`)    | Bank `10,000 + 30,000 − 500 + 200 − 2,000 − 12,000 − 8,985 − 10,000 + 500 + 3,000 = ₹10,215` + Cash `1,000 + 2,000 − 200 = ₹2,800` → **`₹13,015.00`** |         `1301500`         | **0 paise** |
| Credit Card Overpayment          | `−10,000 + 12,000 + 500 = +₹2,500.00` (preserved, NOT clamped)                                                                                        |    `250000` (`owed=0`)    | **0 paise** |
| Reducing-Balance Loan Remaining  | `1,00,000 − 7,885 = ₹92,115.00` (`12`-mo schedule `SUM(principal)=10000000p`)                                                                         |         `9211500`         | **0 paise** |
| Flat-Interest 3-Mo Loan Residual | `SUM(estimated_principal_paise) = ₹10,000.00`                                                                                                         |         `1000000`         | **0 paise** |
| Investment Market Value          | `75 units × ₹120 = ₹9,000.00`                                                                                                                         |         `900000`          | **0 paise** |
| Investment Cost Basis            | `₹10,000 − ₹2,500 = ₹7,500.00`                                                                                                                        |         `750000`          | **0 paise** |
| Complete Net Worth (`CNW`)       | `13,015 + 2,500 + 9,000 − 92,115 − 10,000 = −₹77,600.00` (zero double-count!)                                                                         |        `-7760000`         | **0 paise** |
| Monthly Income                   | Salary `30,000` + Cashback `500` + Dividend `500` + Gain `500` = **`₹31,500.00`**                                                                     |         `3150000`         | **0 paise** |
| Monthly Net Expenses             | Lunch `500` − Refund `200` + Tea `200` + Laptop `10,000` + Interest `1,000` + Fee `100` = **`₹11,600.00`**                                            |         `1160000`         | **0 paise** |
| Monthly Surplus                  | `31,500 − 11,600 = ₹19,900.00`                                                                                                                        |         `1990000`         | **0 paise** |

### Negative Integrity Assertions (All Passed in Same Rolled-Back Block)

- Idempotency replay returns original `tx_id`; tampered payload with same `client_request_id` raises `SQLSTATE 22023`.
- Voiding an expense with active refund is **blocked**.
- Pre-opening-balance transaction is **blocked**.
- Direct `INSERT` on `public.expenses` by `authenticated` raises `insufficient_privilege`.
- Loan principal over-repayment is **blocked**.
- Reserved metadata keys (`kind`, `payment_group_id`, `leg`) are **stripped** by `record_ledger_transaction`.
- Cross-user reads return `0` rows across `financial_accounts`, `ledger_transactions`, `complete_net_worth_summary`; direct `monthly_income` SELECT denied; cross-user posting blocked.
- Guest (`is_anonymous=true`) `set_username` & `friendships` INSERT blocked; `search_people('Audit')` returned `0`.
- `anon` role table read on `financial_accounts` raises `insufficient_privilege`.

---

## 2. Client-Side Financial & Timezone Defects Found

1. **Currency mismatch (`P1`):** `profile.tsx` allows switching `profiles.currency` to `USD/EUR/GBP/AUD/CAD/SEK/BRL`, while DB ledger checks `currency = 'INR'` and `formatPaise()` always prints `₹`. Non-INR routes (`reports`, `budgets`, `wishlist`, `insights`) format the same rupee numbers with `$`/`€`/`£` with zero FX conversion.
2. **Refund omission (`P1`):** `insights.tsx`, `add.tsx` (`checkBudget`), and `ai-coach.functions.ts` (`buildSnapshot`) do **not** subtract posted refunds (only `reports.tsx`, `budgets.tsx`, and `index.tsx` do).
3. **Demo-data contamination (`P2`):** `useExpensesSince` and `useExpensesRange` (`src/lib/data.ts:201, 226`) do not filter `is_demo = false`, contradicting `ledger_monthly_summary` when demo data is loaded.
4. **Timezone inconsistencies (`P1` for future AI / `P2` local):** `ai-coach.functions.ts`, `receipt.functions.ts`, and `scan.functions.ts` compute dates in **UTC** (`toISOString().slice(0,10)`); `spendwise.ts` uses **browser local timezone**; PostgreSQL uses **`Asia/Kolkata` (IST)**. Between 00:00 and 05:30 IST, UTC returns yesterday's date.
5. **Sparkline history truncation (`P2`):** `index.tsx:121` caps `allActiveTx` at `120` rows, so `3M`/`6M`/`1Y`/`ALL` balance trends silently drop older history.
6. **Legacy note overwrite (`P3`):** `update_ledger_transaction` writes `COALESCE(v_note, v_title)` into `public.expenses.note` when clearing a note on `ledger_transactions`.
7. **CSV import date validation (`P2`):** `csv-import.ts:128, 138` accepts invalid calendar dates like `31/02/2026` or 2-digit-year `31/13/26` without verifying `Date.UTC` round-trip. _(CSV **export** properly escapes `=+-@\t\r` via `escapeCsvCell`.)_

---

## 3. Database Schema & Foreign Key Integrity

- **Tables:** `27/27` have RLS enabled.
- **Views:** `7/7` have `security_invoker=true`, `anon_sel=false`, `auth_sel=true`.
- **Functions:** `0` `SECURITY DEFINER` functions missing `search_path`; `0` executable by `anon` or `PUBLIC`; all `15` trigger/internal functions have `auth_exec=false`.
- **CRITICAL Account-Deletion Blocker (`P1`):** `ON DELETE RESTRICT` foreign keys on `ledger_transactions_payment_group_fk`, `ledger_payment_groups_acct_fk`, `ledger_payment_groups_installment_fk`, `investment_holdings_account_fk`, and `investment_events_cash_acct_fk` (plus `DEFERRABLE` `ledger_postings_acct_fk` without `ON DELETE CASCADE`) will **fail `DELETE FROM auth.users`** for any user who has recorded a loan payment group or investment holding!
- **Supabase Security Advisors:**
  - `auth_leaked_password_protection` — **WARN (Disabled!)** — enable in Supabase Auth before public launch.
  - `authenticated_security_definer_function_executable` — `30` WARNs (intentional RPC surface; verify each periodically).
  - `auth_allow_anonymous_sign_ins` — `27` WARNs (expected while guest mode is enabled; monitor anon rate limits).
  - Performance Advisor: `41` `unused_index` INFO notices (normal for low-traffic dev DB with 29 users).

---

## 4. Dependency Security (`npm audit --omit=dev`) — RESOLVED 2026-12-30

Upgraded cleanly with `npm install` + `npm update seroval semver` (removed stale `rolldown: 1.2.1` override; **no** `--force` used). Current result: **`found 0 vulnerabilities`**.

| Package       | Before                                  | After                             |    Status    |
| :------------ | :-------------------------------------- | :-------------------------------- | :----------: |
| **`vite`**    | `8.1.5` (Critical, 6 GHSAs)             | **`8.4.6`** (`rolldown@1.6.0`)    | **RESOLVED** |
| **`zod`**     | `3.25.76` (High, `GHSA-mrhx-c7xc-m3w5`) | **`4.6.7`** (deduped w/ TanStack) | **RESOLVED** |
| **`seroval`** | `1.6.9` (Moderate, 2 GHSAs)             | **`1.9.12`**                      | **RESOLVED** |
| **`semver`**  | `6.3.1` / `7.8.5` (Moderate, ReDoS)     | **`6.3.2` / `7.8.6`**             | **RESOLVED** |

### `SW-P0-02` — Supabase Leaked Password Protection (Free Tier Check)

- Confirmed via Supabase documentation: **Leaked Password Protection (HaveIBeenPwned)** is gated to **Pro Plan and above** (grayed out on Free tier). No paid upgrade performed.
- **Free-tier mitigations applied/available:** `/auth` enforces **10+ character** minimum passwords for new sign-ups and password resets with passphrase guidance (sign-in remains permissive for older passwords). Also recommended in Supabase Auth Dashboard: raise minimum length to `10–12` and require character mix.

## 5. Offline, Service Worker & Storage Privacy — UPDATED 2026-12-30

- **`public/sw.js` (`spenditwise-shell-v5`):** Precaches `/offline.html` alongside `/` and static Inter/icon assets; strict exclusion rules unchanged (`/api/`, `/_server`, `/auth`, `/rest/`, `/functions/`, `/storage/`, `authorization`, `set-cookie`, `no-store`, `private`, sensitive query params).
- **Verified via `e2e/pwa-mobile.spec.ts` (`1 passed, 1.6m`):** `42` safe static cached URLs (incl. `/offline.html`), real offline Expense/Income/Transfer drafts, sync recovery, **Discard unsynced draft?** confirmation modal, duplicate prevention, account isolation, and logout queue wipe.
- **Verified via `verify_stabilization.mjs`:** Direct offline navigation to unvisited `/reports` renders branded **`You're offline`** card (`Try again`, `Go to Overview`, `Log offline draft`) — zero blank screen.
- **SW Update Safety:** Forced `self.skipWaiting()` removed; `__root.tsx` prompts `"Update available — Reload"` and only reloads when the user clicks **Reload** (fixing the first-visit `clients.claim()` reload bug caught during live testing).
- **Secret Hygiene:** No hardcoded API keys/tokens found in `src/`, `public/`, or `e2e/`; `.env` and MCP configs remain gitignored and untracked.

## 6. Legacy `USD` Profile & Tracked Synthetic Users (Read-Only Verified)

- **Profile currencies in live DB (`oxsnubephyhdpjrldzqz`):** `INR: 29`, `USD: 1` (`ab791457-8fe7-4054-a9fc-137494ca7ac2`, anonymous pre-existing user from `2026-10-14` with `0` accounts and `0` expenses — **untouched**).
- **Tracked synthetic Playwright guest UUIDs:** **`21`** UUIDs in `scratch/.playwright_created_users.json` (all `is_anonymous = true`, `email IS NULL`; `35` total `auth.users`, `14` untracked preserved). Dependent counts across the 21 UUIDs: `audit_log: 38`, `postings: 43`, `inv_events: 4`, `inv_holdings: 2`, `ledger_tx: 35`, `pay_groups: 0`, `cc_details: 3`, `rec_rules: 1`, `expenses: 17`, `accounts: 36`, `prefs: 3`, `profiles: 21`, `points_log: 11`, `badges: 8` (`0` loans/wishlist/budgets/custom categories/custom income sources/social rows).
- **Explicitly Unverified / Skipped:** `tests/db-security.test.ts` (**8** HTTP tests skipped by prod-ref guard), parallel multi-connection loan repayment race test, live Google OAuth / `linkIdentity` / email verification QA (`0` named users in DB), anonymous sign-in rate limits, physical Android USB test, and legacy `8080` Playwright specs (`smoke`, `ledger`, `phase2c`, `phase2e`, `phase3a`, `phase3_all`).
- **Topological delete live dry-run:** `NOT EXECUTED` (combined `DO $$` test timed out at the Supabase MCP gateway after 3m0s; `total_users` verified unchanged; FK order verified directly from `pg_constraint` and `enforce_ledger_posting_invariants()`).

## 7. Proposed `SW-P1-03` Account-Deletion Design (Proposal Only — NOT Applied)

Because `investment_*`, `ledger_payment_groups`, `ledger_transactions`, `expenses`, and `recurring_rules` enforce `ON DELETE RESTRICT` (and `ledger_postings_acct_fk` is `DEFERRABLE NO ACTION`), direct `DELETE FROM auth.users` fails. Proposed design for approval:

1. Create a `SECURITY DEFINER` RPC `app_private.delete_user_account_data(p_uid uuid)` (NOT directly callable by `anon`/`authenticated`; invoked only by an authenticated server route/Edge Function after verifying fresh session auth + explicit user confirmation + optional CSV export prompt).
2. Inside one transaction, delete in strict topological order (relying on `enforce_ledger_posting_invariants()` returning `NULL` once parent `ledger_transactions` row is removed): `ledger_audit_log` → `investment_events` → `investment_holdings` → `ledger_transactions` (`tx_type = 'refund'` first, then all remaining; cascades `ledger_postings`) → `ledger_payment_groups` → `recurring_rules` → `wishlist_items` → `budgets` → `expenses` → `credit_card_statements` → `credit_card_details` → `loan_installments` → `loans` → `financial_accounts` → user-owned `categories` (`WHERE user_id = p_uid`) → user-owned `income_sources` (`WHERE user_id = p_uid`).
3. Server route calls `auth.admin.deleteUser(userId)` (cascading `profiles`, `user_preferences`, `points_log`, `user_badges`, `reports`, `reactions`, `blocks`, `friendships`, `groups`, `group_members`, `auth.identities`, `auth.sessions`). Client clears `offline-queue` for that `userId` and sends `CLEAR_SHELL_NAV` to `sw.js`.
