# SpendItWise — Comprehensive End-to-End Product Audit

**Audit Date:** 2026-12-30  
**Baseline Audit Commit:** `1eef690` (`phase1a-security`, recorded against `79e3bd1`)  
**Wave 1–2 Stabilization Commit:** `cfca98c`  
**Wave 3–4 Stabilization Status:** Complete and verified locally on `http://localhost:4173` (no DB schema migrations applied; **21** previously approved synthetic guest UUIDs atomically cleaned up; **28** newly created Playwright test guests tracked for future approval).  
**Audited Runtime:** Production build (`vite@8.4.6`, `rolldown@1.6.0`, `zod@4.6.7`, `seroval@1.9.12`) at `http://localhost:4173` + live dev Supabase DB `oxsnubephyhdpjrldzqz` (PostgreSQL `41/41` migrations, `13` system categories, `12` system income sources, `0` RLS-disabled tables)

---

## 1. Executive Summary

SpendItWise pairs a **strong integer-paise financial ledger** (`0`-paisa reconciliation across bank, cash, transfers, refunds, credit-card overpayments, loans, EMIs, investments, and complete net worth) with the approved **soft-pastel + slim `#141517` dark rail + offline Inter Variable** UI across all **16 routes** (`0` horizontal overflows at `320/390/1920px`).

Across Waves 1–4, **every P0/P1/P2/P3 application bug that did not require a DB schema migration or paid plan** has been fixed and verified:

- **Security & Dependencies (`SW-P0-01`, `SW-P0-02`):** `npm audit --omit=dev` → **`0 vulnerabilities`** (`vite@8.4.6`, `zod@4.6.7`, `seroval@1.9.12`, `semver@6.3.2`/`7.8.6`). HIBP Leaked Password Protection is **Pro-only**; Free-tier mitigations are in place (10+ char UI rule + documented Supabase Dashboard Free-tier minimum-length setting).
- **21-UUID Synthetic Cleanup:** Atomically deleted the 21 approved Playwright guest UUIDs with `lock_timeout = '5s'`, `statement_timeout = '30s'`, and exact sorted 14-UUID preservation verification (`0` residual rows across all dependent tables, `41` migrations intact). Subsequent Wave 3–4 Playwright runs created **`28`** new tracked guest UUIDs in `scratch/.playwright_created_users.json` (not deleted; awaiting approval).
- **Account Deletion Proposal (`SW-P1-03`):** Single-transaction atomic `public.delete_my_account()` SQL proposal (plus Option B durable state-machine fallback) documented in [ACCOUNT_DELETION_PROPOSAL.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/ACCOUNT_DELETION_PROPOSAL.md) — **proposal only, not applied**.
- **Auth, Financial Accuracy & Offline Reliability:** `/auth` restored (sign-in/up/verify/forgot/`?reset=1`), shared `identity_already_exists` guard, `INR` locked cleanly, shared `netSpentByCategory()`, `is_demo = false` default, IST business dates across client/server, `parseRupeesToPaise()` everywhere, arbitrary 365-day edit cap removed (`minDate = "1900-01-01"`), `theme-color` meta synced (`#16181C`/`#FFFFFF`), `sw.js` v5 + `/offline.html` + update toast + draft discard guard, and **`9/9` Playwright E2E tests passing across all 7 specs** (`ledger`, `phase2c`, `phase2e`, `phase3a`, `phase3_all`, `pwa-mobile`, `smoke` ×3).
- **Wave 3–4 UX & Performance:** `48px` mobile touch targets across secondary routes, clean `December 2026` month picker + `table.sr-only` chart summary on `/reports`, sample CSV + Indian date formats on `/import`, `"Example values only"` note on `/simulator`, `"Check due rules"` on `/recurring`, aligned `/investments` card subtitles, `Customize` cue & 120-tx cap label on `/`, **7** unused shadcn packages (**13** transitive deps) removed, CSS **`106.0 KB → 96.2 KB` (−9.2%)**, and Home Supabase REST calls **`16 → 11` (−31.3%)**.

**Public Launch Status:** **NOT yet launched / NOT ready until Wave 5 gates clear** (`SW-P1-03` account deletion migration approval & implementation, Supabase 10-char password dashboard setting, live Google OAuth / `linkIdentity` QA, `8` skipped HTTP DB security tests, parallel DB loan race test, physical Android USB PWA verification, Lighthouse CLI run, and Vercel security headers/deployment).

---

## 2. Complete Application Inventory (Verified 2026-12-30)

### Routes (16 App Routes + Root)

- **Core:** `/` (Overview), `/transactions` (Activity), `/add` (Add Expense/Income/Transfer), `/accounts` (Accounts & Reconciliation), `/profile` (Settings, Modules, PWA Install, Achievements), `/auth` (Sign In, Sign Up, Email Verification, Forgot Password, `/auth?reset=1` Reset Password)
- **Extended / Optional Modules:** `/cards` (Credit Cards), `/loans` (Loans, EMIs & Receivables), `/investments` (Manual Holdings & Complete Net Worth), `/recurring` (Recurring Rules & Calendar), `/budgets` (Category Budgets), `/wishlist` (Plan to Buy), `/reports` (Charts, Exports, Print), `/import` (Client-Side CSV Import), `/simulator` (Loan Prepayment & SIP Calculator), `/friends` (Leaderboard & Friends — guest-locked, no Groups UI), `/insights` (Rule-based Nudges + collapsed AI Coach stub)

### Database Catalog (`oxsnubephyhdpjrldzqz`, Read-Only Re-Verified Post-Wave-4)

- **Migrations:** `41` local ↔ `41` remote (13 timestamp-prefix mismatches documented in [MIGRATION_MAP.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/MIGRATION_MAP.md))
- **Tables (`27`, `0` RLS disabled):** `blocks`, `budgets`, `categories`, `credit_card_details`, `credit_card_statements`, `expenses`, `financial_accounts`, `friendships`, `group_members`, `groups`, `income_sources`, `investment_events`, `investment_holdings`, `ledger_audit_log`, `ledger_payment_groups`, `ledger_postings`, `ledger_transactions`, `loan_installments`, `loans`, `points_log`, `profiles`, `reactions`, `recurring_rules`, `reports`, `user_badges`, `user_preferences`, `wishlist_items`
- **Views (`7`, ALL `security_invoker=true`, `anon_sel=false`, `auth_sel=true`):** `account_balances`, `complete_net_worth_summary`, `credit_card_summary`, `investment_summary`, `ledger_monthly_summary`, `loan_summary`, `net_worth_summary`
- **Client-Callable `SECURITY DEFINER` RPCs (`30`):** All have `search_path` pinned, `anon_exec=false`, `pub_exec=false`. Trigger/internal functions (`15`) have `auth_exec=false`.
- **System Rows:** `13` system categories, `12` system income sources.
- **Auth Users (Live Count Post-Wave-4):** **`42`** total (`42` anonymous with `email IS NULL`, `0` named) = **`14`** preserved untracked baseline accounts (incl. `1` empty legacy `USD` profile `ab791457-8fe7-4054-a9fc-137494ca7ac2`) + **`28`** newly tracked Playwright test guests in `scratch/.playwright_created_users.json` (awaiting cleanup approval).

### Deliberately Retained Future-Module Code (Keep-vs-Remove Note)

The following files/hooks were **intentionally kept** during Wave 4 cleanup (unlike the 7 proven-unused shadcn packages/8 wrappers that were removed):

| Symbol / File                                      | Keep Case                                                                                                         | Remove Case                                                       | Recommendation                                                                            |
| :------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------- | :---------------------------------------------------------------------------------------- |
| `src/lib/scan.functions.ts` (`scanExpenses`)       | Ready server stub for future multi-line receipt/statement scanning (already IST-standardized & provider-neutral). | Not imported by any active route; adds minor maintenance surface. | **Keep** while AI API integration is postponed; remove if scanning stays out of v1 scope. |
| `useGroups` / `useCreateGroup` (`src/lib/data.ts`) | Maps directly to existing RLS-protected `groups` / `group_members` tables for the planned shared-expenses UI.     | Unused today (`More` sheet copy no longer promises groups).       | **Keep** until Wave 5+ decides whether Groups ships in v1 or moves to v2.                 |

---

## 3. Summary of Companion Audit Reports

- [USER_FLOW_AUDIT.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/USER_FLOW_AUDIT.md) — Journey step counts, friction fixes, and updated Mermaid flow diagram.
- [FEATURE_TRACEABILITY_MATRIX.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/FEATURE_TRACEABILITY_MATRIX.md) — Requirement-to-code-and-evidence traceability table.
- [UI_UX_AUDIT.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/UI_UX_AUDIT.md) — All-16-route Light/Dark visual audit, touch targets, accessibility, and screenshot links.
- [SECURITY_AND_FINANCIAL_AUDIT.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/SECURITY_AND_FINANCIAL_AUDIT.md) — Rolled-back SQL reconciliation, `21`-UUID cleanup evidence, `security.test.ts` 10→9→10 audit, `SW-P0-01`/`SW-P0-02`, offline privacy, and account-deletion link.
- [PRIORITIZED_IMPROVEMENT_PLAN.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/PRIORITIZED_IMPROVEMENT_PLAN.md) — Complete P0–P3 tracking table (ID, previous problem, solution, evidence, limitations, status), Wave 4 perf table, and **Wave 5 Release-Readiness Checklist**.
- [ACCOUNT_DELETION_PROPOSAL.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/ACCOUNT_DELETION_PROPOSAL.md) — Single-transaction atomic `public.delete_my_account()` SQL proposal (**NOT applied**).

---

## 4. Updated Honest Product Scorecard (Post Wave 4)

| Category                                                     | Baseline | Wave 1–2 | Wave 3–4 (/100) | Evidence Basis & Remaining Deductions                                                                                                                                                                 |
| :----------------------------------------------------------- | :------: | :------: | :-------------: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Product completeness**                                     |    80    |    85    |     **86**      | `/auth` restored, `INR` locked, sample CSV + Indian date formats, simulator label, 1900+ edit dates. Missing applied account deletion (`SW-P1-03`) and Groups UI.                                     |
| **User onboarding**                                          |    74    |    80    |     **84**      | `Customize` cue shown on `/` before onboarding completes; `AuthPopup` links to email/password; AI cards collapsed with `Coming soon`.                                                                 |
| **Navigation & user journeys**                               |    82    |    87    |     **91**      | All 9/9 Playwright E2E tests pass across 7 specs (`ledger`, `phase2c`, `phase2e`, `phase3a`, `phase3_all`, `pwa-mobile`, `smoke` ×3); `/auth` guest-upgrade assertion aligned; referrer guard active. |
| **Mobile experience**                                        |    84    |    86    |     **91**      | `0` overflow across all 16 routes (`320/390/1920px`); `0` `<40px` targets on 13/16 routes (`/` chips/links, `/investments` CTA, M3 switches remain compact). Physical Android hardware unverified.    |
| **Desktop experience**                                       |    90    |    92    |     **95**      | Crisp `December 2026` month picker, aligned `/investments` card subtitles, slim dark rail, clean dark mode across all 16 routes (`38` screenshots verified).                                          |
| **UI/UX consistency**                                        |    88    |    91    |     **94**      | All legacy copy fixed (`"goal"`, `"Check due rules"`, `"Example values only"`), `theme-color` synced (`#16181C`/`#FFFFFF`), 120-tx cap labeled.                                                       |
| **Accessibility**                                            |    78    |    83    |     **87**      | `table.sr-only` chart summary on `/reports`, `48px` mobile tabs/buttons on secondary routes, verified AA+/AAA contrast (`6.06–7.95:1` subtext). TalkBack/VoiceOver & full `@axe-core` audit not run.  |
| **Financial accuracy**                                       |    91    |    96    |     **97**      | Live `e2e/ledger.spec.ts` (`₹40,300`→`₹40,500`), `e2e/phase2c.spec.ts` (`₹300`, `Refunds ₹200`), `e2e/phase2e.spec.ts`, `e2e/phase3_all.spec.ts`, `AUDIT_ALL_PASS` (`0` paise error).                 |
| **Data integrity**                                           |    85    |    89    |     **91**      | Arbitrary 365-day edit cap removed cleanly (DB invariants still enforced); `21`-UUID cleanup verified with exact 14-UUID preservation. `expenses.note` clear & `SW-P1-03` await DB work.              |
| **Security & privacy**                                       |    72    |    84    |     **85**      | `0` npm vulns, `0` RLS-disabled tables, `security.test.ts` restored **10/10**, Free-tier 10-char guidance. HIBP Pro-only, `8` skipped HTTP DB tests, and `0` named OAuth users remain launch gates.   |
| **Performance**                                              |    70    |    70    |     **83**      | Home REST calls **`16 → 11` (−31.3%)**, CSS **`106.0 → 96.2 KB` (−9.2%)**, `/reports` SPA **`513 → 177 ms`**, repeat Home **`12.7s → 7.7s`**. Cold load variance & `reports` Recharts chunk remain.   |
| **Offline reliability**                                      |    76    |    92    |     **92**      | `e2e/pwa-mobile.spec.ts` passed (`42` cached URLs, `sw.js` v5 activated, offline drafts/sync/discard/privacy verified); branded `You're offline` card.                                                |
| **PWA readiness**                                            |    85    |    88    |     **89**      | Manifest, `sw.js` v5, `theme-color` synced (`#16181C`/`#FFFFFF`), offline Inter Variable. Physical Android WebAPK/splash/keyboard unverified.                                                         |
| **Code maintainability**                                     |    82    |    87    |     **92**      | `0` TS errors, `0` ESLint errors/warnings, **`98 passed                                                                                                                                               | 8 skipped` Vitest tests** (`12/13`files), **7** unused npm UI deps + **8** wrapper files deleted,`9/9` E2E tests passing. |
| **Production readiness**                                     |    56    |    71    |     **76**      | **Ready for Wave 5 pre-launch checklist — not yet publicly launched.** Clear final gates listed in `PRIORITIZED_IMPROVEMENT_PLAN.md`.                                                                 |
| **Google OAuth / Real-Device Android / Concurrent DB Races** | **UNV.** | **UNV.** | **UNVERIFIED**  | Explicitly unverified: `0` named users in DB, no live Google OAuth / `linkIdentity` run, no physical Android USB test, no parallel Postgres loan race test, no Lighthouse CLI run.                    |
