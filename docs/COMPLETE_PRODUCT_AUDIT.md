# SpendItWise — Comprehensive End-to-End Product Audit

**Audit Date:** 2026-12-30  
**Audited Commit:** `79e3bd1` (`phase1a-security`)  
**Audited Runtime:** Production build at `http://localhost:4173` + live dev Supabase DB `oxsnubephyhdpjrldzqz` (PostgreSQL `41/41` migrations)  
**Mode:** Independent read-only audit (zero application code, schema, calculation, or user-data mutations)

---

## 1. Executive Summary

SpendItWise has a **remarkably strong financial core and polished visual identity** for a pre-launch personal finance app: exact integer-paise PostgreSQL accounting, `security_invoker` views, composite `(id, user_id)` foreign keys, strict RLS (`0` tables unprotected), zero-paisa reconciliation across cash/bank/refunds/transfers/credit-card overpayments/loans/EMIs/investments/net worth, a clean soft-pastel + slim dark rail + offline **Inter Variable** UI with `0` horizontal overflows across all **16 routes** (`320px`–`1920px`), and real offline Expense/Income/Transfer drafting with strict account isolation and Service Worker privacy.

**However, SpendItWise is NOT yet ready for a public launch.** This audit uncovered **multiple concrete P0/P1 blockers** that previous completion reports missed:

1. **Supply-chain security vulnerabilities (`npm audit --omit=dev`):** **1 Critical** (`vite@8.0.0–8.1.6`), **1 High** (`zod < 4.6.6`), and **2 Moderate** (`seroval`, `semver`).
2. **Dead `/auth` route & missing auth lifecycle:** `src/routes/auth.tsx:53–60` unconditionally redirects to `/`, making email/password sign-in, email/password registration, and email verification **100% unreachable**. Password recovery (`resetPasswordForEmail`) and self-service account deletion do not exist anywhere.
3. **Broken account deletion cascade:** `ON DELETE RESTRICT` foreign keys on `ledger_transactions`, `ledger_payment_groups`, `investment_holdings`, and `investment_events` prevent `DELETE FROM auth.users` for any user with loans or investments.
4. **Currency mismatch bug:** `/profile` allows switching display currency to `USD/EUR/GBP/...`, while the ledger enforces `INR` (`₹`) with zero FX conversion — causing mixed `₹82,920` and `$82,920` figures across routes!
5. **Refund inconsistency outside Reports/Budgets:** `insights.tsx`, `add.tsx` (`checkBudget`), and `ai-coach.functions.ts` (`buildSnapshot`) ignore refunds; `ai-coach.functions.ts` and `receipt.functions.ts` also use UTC dates instead of IST (`Asia/Kolkata`).
6. **Blank offline route fallback:** Direct offline navigation to an unvisited route (`/reports`) renders an **empty screen** (`offlineReportsStatus: "empty"`).
7. **Demo-data leakage into legacy expense reads:** `useExpensesSince` and `useExpensesRange` in `data.ts` do not exclude `is_demo = true`, contradicting `ledger_monthly_summary`.
8. **Missing Groups UI & orphaned code:** `useGroups`, `useCreateGroup`, and `scan.functions.ts` (`scanExpenses`) have no UI; **7** `package.json` UI dependencies are unused outside unused shadcn wrappers.
9. **Named-user / Google OAuth completely untested in live DB:** `auth.users` has **29/29 anonymous users and 0 named users**.

---

## 2. Complete Application Inventory (Verified 2026-12-30)

### Routes (16 App Routes + Root)
- **Primary Core:** `/` (Overview), `/transactions` (Activity), `/add` (Add Expense/Income/Transfer), `/accounts` (Accounts & Reconciliation), `/profile` (Settings, Modules, PWA Install, Achievements)
- **Optional / Extended Modules:** `/cards` (Credit Cards), `/loans` (Loans, EMIs & Receivables), `/investments` (Manual Holdings & Complete Net Worth), `/recurring` (Recurring Rules & Calendar), `/budgets` (Category Budgets), `/wishlist` (Plan to Buy), `/reports` (Charts, Exports, Print), `/import` (Client-Side CSV Import), `/simulator` (Loan Prepayment & SIP Calculator), `/friends` (Leaderboard & Friends — guest-locked, **no Groups UI**), `/insights` (Rule-based Nudges + AI Coach stub)
- **Broken/Dead Route:** `/auth` (unconditionally redirects to `/` once session resolves)

### Database Catalog (`oxsnubephyhdpjrldzqz`)
- **Migrations:** `41` local ↔ `41` remote (13 timestamp-prefix mismatches documented in [MIGRATION_MAP.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/MIGRATION_MAP.md))
- **Tables (`27`, `0` RLS disabled):** `blocks`, `budgets`, `categories`, `credit_card_details`, `credit_card_statements`, `expenses`, `financial_accounts`, `friendships`, `group_members`, `groups`, `income_sources`, `investment_events`, `investment_holdings`, `ledger_audit_log`, `ledger_payment_groups`, `ledger_postings`, `ledger_transactions`, `loan_installments`, `loans`, `points_log`, `profiles`, `reactions`, `recurring_rules`, `reports`, `user_badges`, `user_preferences`, `wishlist_items`
- **Views (`7`, ALL `security_invoker=true`, `anon_sel=false`, `auth_sel=true`):** `account_balances`, `complete_net_worth_summary`, `credit_card_summary`, `investment_summary`, `ledger_monthly_summary`, `loan_summary`, `net_worth_summary`
- **Client-Callable `SECURITY DEFINER` RPCs (`30`):** All have `search_path` pinned, `anon_exec=false`, `pub_exec=false`. Trigger/internal functions (`15`) have `auth_exec=false`.
- **Auth Users (Live Count):** `29` total (`29` anonymous, `0` named). `16` tracked synthetic Playwright guest UUIDs remain in `scratch/.playwright_created_users.json` (`13` pre-existing `saver`–`saver12` + others untouched).

### Client Libraries & Server Functions
- `src/lib/` (`31` files), `src/components/` (`27` app components + shadcn `ui/`), `tests/` (`11` passing Vitest suites + `1` skipped HTTP DB suite + `1` SQL catalog script), `e2e/` (`8` Playwright specs + `global-teardown.ts`).
- **Orphaned / Unused:** `src/lib/scan.functions.ts` (`scanExpenses`), `data.ts` (`useGroups`, `useCreateGroup`), `src/routes/auth.tsx` (unreachable), `src/routes/README.md`, and **7** unused npm deps (`cmdk`, `vaul`, `embla-carousel-react`, `input-otp`, `react-day-picker`, `react-hook-form`, `react-resizable-panels`).

### Documentation Drift Discovered
- [MOBILE_PWA_AND_DEPLOY_GUIDE.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/MOBILE_PWA_AND_DEPLOY_GUIDE.md#L51) still references Emerald Light splash colors (`#174C3B` / `#F4F6F2`) instead of `#141517` / `#FFFFFF`.
- [FINANCIAL_ARCHITECTURE.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/FINANCIAL_ARCHITECTURE.md#L3) header says `Last Updated: 2026-12-20` though it includes Phase 3A/3B sections added on 2026-12-30.

---

## 3. Summary of Companion Audit Reports

- [USER_FLOW_AUDIT.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/USER_FLOW_AUDIT.md) — Journey maps, step counts, dead ends, and navigation recommendations.
- [FEATURE_TRACEABILITY_MATRIX.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/FEATURE_TRACEABILITY_MATRIX.md) — Full requirement-to-code-and-evidence traceability table.
- [UI_UX_AUDIT.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/UI_UX_AUDIT.md) — Screenshot-based findings across all 16 routes, contrast, touch targets, and Android/PWA polish.
- [SECURITY_AND_FINANCIAL_AUDIT.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/SECURITY_AND_FINANCIAL_AUDIT.md) — Rolled-back SQL reconciliation (`AUDIT_ALL_PASS`), FK cascades, advisors, `npm audit`, offline/SW privacy, and unverified risks.
- [PRIORITIZED_IMPROVEMENT_PLAN.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/PRIORITIZED_IMPROVEMENT_PLAN.md) — Complete P0–P3 issue catalog with IDs, root causes, fixes, and ordered pre-launch roadmap.

---

## 4. Final Evidence-Based Product Scorecard

| Category | Score (/100) | Evidence Basis & Key Deductions |
| :--- | :---: | :--- |
| **Product completeness** | **80** | All core + Phases 2E–3E modules built; deductions for dead `/auth` route (no reachable email/password auth), missing password reset & account deletion, missing Groups UI, and currency lock mismatch. |
| **User onboarding** | **74** | Clean non-blocking popup & optional setup in `/profile`; deductions for no first-time inline setup cue, no email/password option in popup, and prominent unconfigured AI panels on `/budgets` & `/insights`. |
| **Navigation & user journeys** | **82** | Clean slim rail + Android 5-tab bar + All modules sheet; deductions for unreachable `/auth`, `/friends` copy mentioning missing Groups, and `EditExpenseDialog` 30-day date cap vs 365-day `/add`. |
| **Mobile experience** | **84** | Zero horizontal overflow at `320/360/390/430px` across all 16 routes, crisp bottom bar, safe areas, bottom toasts; deductions for `28–34px` touch targets on secondary tabs/`budgets` Save buttons and unverified physical Android hardware/keyboard behavior. |
| **Desktop experience** | **90** | Reference-matched slim dark rail + `28px` workspace, symmetrical icons, aligned tables, zero overflow across `1024/1440/1920px`; minor deductions for `/budgets` & `/insights` unconfigured AI prominence and `/reports` native month input formatting. |
| **UI/UX consistency** | **88** | Single offline Inter Variable font, cohesive soft pastel palette, zero legacy CSS classes across app routes; deductions for leftover `"jar"` copy on `/wishlist`, `₹0` baseline mismatch on `/investments`, and `PageTitle` / unconfigured AI card polish. |
| **Accessibility** | **78** | `0` unnamed buttons, `0` unlabeled inputs on 9 audited secondary routes, `11.1–18.3:1` primary text contrast, `role="switch"` toggles; deductions for `28–34px` touch targets, unverified screen-reader & full chart-alt/keyboard-dialog testing, and unmeasured `.pastel-sub` contrast token directly. |
| **Financial accuracy** | **91** | `AUDIT_ALL_PASS`: **0 paise discrepancy** across Cash, Bank, Income, Expense, Refund, Transfer, Card Overpayment, Cashback, Reducing & Flat Loans, Investments, and Complete Net Worth; deductions for refund omission in `insights.tsx`/`add.tsx`/`ai-coach.functions.ts`, UTC-vs-IST in server functions, `profile.currency` mismatch, and `is_demo` mixing in legacy expense queries. |
| **Data integrity** | **85** | Composite `(id, user_id)` FKs, soft-voiding, SHA-256 idempotency, metadata spoofing stripped, immutable opening balances; deductions for `ON DELETE RESTRICT` blocking user deletion, `csv-import` missing calendar-date validity checks, and `expenses.note` overwritten by `v_title` on clear. |
| **Security & privacy** | **72** | `0` RLS-disabled tables, `0` `SECURITY DEFINER` missing `search_path`, `0` `anon` RPC grants, `7/7` `security_invoker` views, formula-injection-safe CSV export, `sw.js` blocks private/auth paths; **major deductions** for `npm audit` **Critical (`vite`) + High (`zod`)**, Leaked Password Protection **disabled**, `8` skipped HTTP security tests, and `0` named-user live auth tests. |
| **Performance** | **70** | Fast `38ms` TTFB locally, route code-splitting; deductions for **16 Supabase REST requests** on cold signed-in Home load (fetching disabled modules!), `1,799.3 KB` total assets (`reports` `401 KB`, `useSession` `348 KB`), `coldLoadMs: 5,471ms` / `load: 4,762ms` on local prod build, `7` unused npm UI packages, and `120`-tx cap on Home sparkline. |
| **Offline reliability** | **76** | `e2e/pwa-mobile.spec.ts` verified real offline Expense/Income/Transfer drafts, sync recovery, duplicate prevention, account isolation, and logout queue wipe; deductions for **`offlineReportsStatus: "empty"`** (blank unvisited route offline) and `skipWaiting()` without an update-available banner. |
| **PWA readiness** | **85** | Valid manifest, installable (`in-incognito` only CDP error), `sw.js` v4 activated, `47` safe cached URLs, offline self-hosted Inter Variable, icons + maskable + apple-touch; deductions for physical Android WebAPK/splash testing (**UNVERIFIED**) and missing update prompt. |
| **Code maintainability** | **82** | Clean TS (`0` errors), ESLint (`0` errors/warnings), modular `src/lib/*` math helpers, `93` passing Vitest tests; deductions for dead `auth.tsx`, unused `scan.functions.ts` / `useGroups`, 7 unused npm deps, `.validator` vs `.inputValidator` inconsistency, and duplicated `add.tsx`/`index.tsx` logic. |
| **Production readiness** | **56** | **Not ready for public launch yet.** Requires patching Critical/High npm CVEs, fixing `/auth` + password reset + account deletion FKs, resolving currency & refund inconsistencies, enabling Leaked Password Protection, running `8` HTTP DB tests + live Google OAuth QA, fixing offline route fallback, and configuring Vercel headers/monitoring. |
| **Google OAuth / Real-Device Android / Concurrent DB Races** | **UNVERIFIED** | Explicitly marked unverified: `0` named users in DB, no live Google sign-in / `linkIdentity` run, no physical Android USB test, no parallel Postgres connection concurrency test, and no Lighthouse CLI score run. |
