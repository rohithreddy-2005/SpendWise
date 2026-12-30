# SpendItWise — Security, Database & Financial Reconciliation Audit

**Audit Date:** 2026-12-30  
**Target Supabase Ref:** `oxsnubephyhdpjrldzqz` (dev pre-launch DB, `41/41` migrations applied)  
**Safety:** Zero schema edits or migrations applied; only the user-approved atomic **21-UUID** synthetic test-user cleanup was executed. Zero secrets logged or committed.

---

## 1. Cross-Module Financial Reconciliation (Verified Live SQL + E2E)

Both the rolled-back PostgreSQL reconciliation block (`AUDIT_ALL_PASS`, `0` paise discrepancy across liquid `₹13,015`, CC overpayment `+₹2,500`, reducing loan `₹92,115`, flat loan `₹10,000`, investments `₹9,000`, `CNW = −₹77,600`, income `₹31,500`, net expenses `₹11,600`, surplus `₹19,900`) and **live browser E2E** now pass:

- **`e2e/ledger.spec.ts` PASSED:** Exact `₹40,300` available, `₹30,000` income, `₹700` expenses, `₹29,300` surplus, `₹37,500` HDFC, `₹2,800` Cash; partial `₹200` refund updates to `₹40,500` / `₹500` / `₹29,500` / `₹37,700`.
- **`e2e/phase2c.spec.ts` PASSED:** Refund-adjusted Reports (`₹300`, `Refunds ₹200`, `Ledger CSV` enabled), onboarding module hiding retains direct URL access, Light/Dark CSS tokens verified.
- **`e2e/phase2e.spec.ts`, `e2e/phase3a.spec.ts`, `e2e/phase3_all.spec.ts` PASSED:** Credit cards/cashback/statements/loans/EMIs/receivables, recurring rules/calendar, investments/CNW/CSV import/simulator/manifest.
- **`e2e/smoke.spec.ts` (3/3) & `e2e/pwa-mobile.spec.ts` (1/1) PASSED:** Currency locked to `INR`, Wishlist lifecycle + guest `/auth` reachability, offline drafts/sync/discard/privacy (`42` cached URLs, `sw.js` v5).

---

## 2. Verified 21-UUID Synthetic Test-User Cleanup (Executed 2026-12-30)

- Pre-check confirmed `pg_stat_activity` had no blocking locks and snapshotted the exact sorted **14 non-target `auth.users` IDs** (including empty legacy `USD` profile `ab791457-8fe7-4054-a9fc-137494ca7ac2`).
- Executed atomically with `SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '30s';` deleting topologically across all 17 dependent tables + `auth.users WHERE id = ANY(v_ids) AND is_anonymous = true AND email IS NULL`.
- Independently verified post-cleanup: `total_users = 14`, **exact sorted 14-UUID set identical**, `0` residual rows across all dependent tables, `migrations = 41`, `system_categories = 13`, `system_income_sources = 12`. Deleted prior `scratch/.playwright_created_users.json` **only after** verification.
- **Current live count post-Wave-4 E2E runs (`execute_sql` verified):** `total_users = 42` (`42` anonymous, `0` named) = `14` preserved + **`28`** newly tracked Playwright test guests in `scratch/.playwright_created_users.json` (`global-teardown.ts` refused >20 as designed). **NOT deleted** — awaiting explicit cleanup approval.

---

## 3. `tests/security.test.ts` Count Audit (10 → 9 → 10)

- Wave 1–2 replaced `buildSnapshot()`'s legacy `get_my_private_profile` RPC call with `ledger_monthly_summary`, turning **2** legacy RPC tests into **1** `ledger_monthly_summary` default test (temporarily dropping the suite from `10` → `9`).
- Restored to **`10/10`** in Wave 3–4 by adding a dedicated test verifying `buildSnapshot()` handles Supabase query errors safely without throwing or leaking unrelated spending.
- Latest Vitest result: **`12 passed | 1 skipped (13)`**, **`98 passed | 8 skipped (106)`**.

---

## 4. Database Catalog, Dependencies & Auth Hardening

- **RLS / Views / RPCs (re-verified read-only):** `27/27` tables have RLS enabled (`rls_disabled_tables = 0`), `7/7` views are `security_invoker = true`, `30` client `SECURITY DEFINER` RPCs pin `search_path` with `anon_exec = false`.
- **Dependencies (`SW-P0-01`):** `vite@8.4.6` (`rolldown@1.6.0`), `zod@4.6.7`, `seroval@1.9.12`, `semver@6.3.2`/`7.8.6` → **`npm audit --omit=dev`: `found 0 vulnerabilities`**.
- **Password Policy (`SW-P0-02` — Free Tier):**
  - **Pro-only:** HaveIBeenPwned **Leaked Password Protection** requires Supabase Pro (not upgraded).
  - **Free-tier available:** **Minimum password length** IS configurable server-side on **all plans incl. Free** — set in **Supabase Dashboard → Authentication → Sign In / Providers → Email → Minimum password length = `10`** (matches `/auth` client Zod rule and passphrase tip).
- **365-Day Editing Cap Removal:** Verified live `pg_get_functiondef` for `record_ledger_transaction` and `update_ledger_transaction` enforces **no** 365-day limit (only `opening_balance_date`, `refund >= expense`, and `expense <= earliest_refund`). Updated `EditExpenseDialog.tsx` and `add.tsx` `minDate` to `"1900-01-01"`.
- **Account Deletion Architecture (`SW-P1-03`, PROPOSAL ONLY — NOT APPLIED):** Replaced the risky two-stage RPC + `auth.admin.deleteUser()` design with a **single-transaction atomic `public.delete_my_account()`** RPC (plus Option B durable state-machine fallback) documented in [ACCOUNT_DELETION_PROPOSAL.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/ACCOUNT_DELETION_PROPOSAL.md). Shared groups dissolve safely via `expenses_group_id_fkey ON DELETE SET NULL`, preserving other members' personal expenses.

---

## 5. Offline, Service Worker & Remaining Unverified Risks

- **`public/sw.js` (`spenditwise-shell-v5`):** Precaches `/offline.html` + static assets; excludes `/api/`, `/_server`, `/auth`, `/rest/`, `/functions/`, `/storage/`, `authorization`, `set-cookie`, `no-store`, `private`, and sensitive query params. Verified `42` safe cached URLs, offline drafts, sync recovery, discard confirm, and logout wipe (`e2e/pwa-mobile.spec.ts` **PASSED**).
- **Explicitly Unverified (Wave 5 Launch Gates):**
  - `tests/db-security.test.ts` (**8** HTTP tests skipped by prod-ref guard).
  - Live Google OAuth & `linkIdentity` / email verification / password recovery email click (`0` named users in DB).
  - Parallel multi-connection PostgreSQL loan repayment concurrency race test.
  - Physical Android USB PWA install / WebAPK / soft-keyboard / gesture-back test.
  - Lighthouse CLI & `@axe-core/playwright` / TalkBack / VoiceOver audits.
  - `redesign-audit.spec.ts` was passed prior to Wave 3–4 (not re-run post-Wave-3–4).
