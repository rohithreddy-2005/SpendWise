# SpendItWise — Security, Database & Financial Reconciliation Audit

**Audit Date:** 2026-12-30  
**Target Supabase Ref:** `oxsnubephyhdpjrldzqz` (dev pre-launch DB, `41/41` migrations applied)  
**Safety:** Zero schema edits, zero data mutations persisted (all SQL tests raised a sentinel rollback exception), zero secrets printed or inspected beyond variable names.

---

## 1. Cross-Module Financial Reconciliation (Live Rolled-Back SQL)

Executed directly against PostgreSQL on `oxsnubephyhdpjrldzqz` using 3 isolated synthetic users (`audit_a`, `audit_b`, `audit_g`) inside a single rolled-back `DO $$ ... RAISE EXCEPTION 'AUDIT_ALL_PASS: ...' $$` block:

| Metric | Manual Hand Calculation | PostgreSQL Actual (paise) | Discrepancy |
| :--- | :--- | :---: | :---: |
| Liquid Assets (`Bank + Cash`) | Bank `10,000 + 30,000 − 500 + 200 − 2,000 − 12,000 − 8,985 − 10,000 + 500 + 3,000 = ₹10,215` + Cash `1,000 + 2,000 − 200 = ₹2,800` → **`₹13,015.00`** | `1301500` | **0 paise** |
| Credit Card Overpayment | `−10,000 + 12,000 + 500 = +₹2,500.00` (preserved, NOT clamped) | `250000` (`owed=0`) | **0 paise** |
| Reducing-Balance Loan Remaining | `1,00,000 − 7,885 = ₹92,115.00` (`12`-mo schedule `SUM(principal)=10000000p`) | `9211500` | **0 paise** |
| Flat-Interest 3-Mo Loan Residual | `SUM(estimated_principal_paise) = ₹10,000.00` | `1000000` | **0 paise** |
| Investment Market Value | `75 units × ₹120 = ₹9,000.00` | `900000` | **0 paise** |
| Investment Cost Basis | `₹10,000 − ₹2,500 = ₹7,500.00` | `750000` | **0 paise** |
| Complete Net Worth (`CNW`) | `13,015 + 2,500 + 9,000 − 92,115 − 10,000 = −₹77,600.00` (zero double-count!) | `-7760000` | **0 paise** |
| Monthly Income | Salary `30,000` + Cashback `500` + Dividend `500` + Gain `500` = **`₹31,500.00`** | `3150000` | **0 paise** |
| Monthly Net Expenses | Lunch `500` − Refund `200` + Tea `200` + Laptop `10,000` + Interest `1,000` + Fee `100` = **`₹11,600.00`** | `1160000` | **0 paise** |
| Monthly Surplus | `31,500 − 11,600 = ₹19,900.00` | `1990000` | **0 paise** |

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
7. **CSV import date validation (`P2`):** `csv-import.ts:128, 138` accepts invalid calendar dates like `31/02/2026` or 2-digit-year `31/13/26` without verifying `Date.UTC` round-trip. *(CSV **export** properly escapes `=+-@\t\r` via `escapeCsvCell`.)*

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

## 4. Dependency Security (`npm audit --omit=dev`)

| Package | Severity | Advisory / Issue | Fix Path |
| :--- | :---: | :--- | :--- |
| **`vite` (`8.0.0–8.1.6`)** | **CRITICAL** | `GHSA-p4f5-76q4-ffq7`, `GHSA-9jrq-w75r-8gcw`, `GHSA-698v-4r3x-3vcv`, `GHSA-r825-w8mm-5pxw`, `GHSA-587h-7wmj-h5pm`, `GHSA-rq7h-c2jc-7f22` | Upgrade to `vite >= 8.4.6` (re-test Nitro/TanStack build!) |
| **`zod` (`< 4.6.6`)** | **HIGH** | `GHSA-mrhx-c7xc-m3w5` (memory exhaustion on oversized constrained collections) | Plan upgrade to `zod@4.6.7` (breaking major version) |
| **`seroval` (`1.5.5–1.6.10`)** | **MODERATE** | `GHSA-f86p-h4j2-7qgj`, `GHSA-9wx9-5pv9-3349` | `npm audit fix` |
| **`semver` (`6.0.0–6.3.1`)** | **MODERATE** | `GHSA-rfgr-cjwv-66j6` (ReDoS) | `npm audit fix` |

---

## 5. Offline, Service Worker & Storage Privacy

- **`public/sw.js` (`spenditwise-shell-v4`):** Blocks `/api/`, `/_server`, `/auth`, `/rest/`, `/functions/`, `/storage/`, `authorization`, `set-cookie`, `no-store`, `private`, sensitive query params, and non-GET requests. `e2e/pwa-mobile.spec.ts` confirmed `47` safe static cached URLs and logout queue wipe.
- **Defect (`P1`):** Navigating directly to an unvisited route (`/reports`) while offline yielded **`offlineReportsStatus: "empty"`**.
- **Defect (`P2`):** Immediate `skipWaiting()` + `clients.claim()` with no `"Update available"` reload prompt risks chunk-hash mismatch on open tabs across deployments.
- **Secret Hygiene:** No hardcoded API keys/tokens found in `src/`, `public/`, or `e2e/`; `.env` and MCP configs are gitignored and untracked.

---

## 6. Explicitly Unverified / Skipped Security Checks

- `tests/db-security.test.ts` (**8** HTTP integration tests) — **SKIPPED** by prod-ref safety guard against `oxsnubephyhdpjrldzqz`.
- **Concurrent multi-connection loan repayment race test** — **NOT EXECUTED** (single-session rolled-back DO block only).
- **Live Google OAuth / `linkIdentity` / Email-password verification** — **NOT EXECUTED** (`0` named users in `auth.users`).
- **Anonymous sign-in rate limiting & abuse throttling** — **UNVERIFIED** (dashboard setting).
- **Legacy `8080` Playwright specs** (`smoke`, `ledger`, `phase2c`, `phase2e`, `phase3a`, `phase3_all`) — **NOT RE-RUN** after the final `79e3bd1` redesign commit.
- **Tracked synthetic guest cleanup:** **16** anonymous Playwright guest UUIDs sit in `scratch/.playwright_created_users.json` (not deleted; awaiting explicit approval + topological FK-safe SQL).
