# SpendItWise — Prioritized Improvement Plan (Pre-Launch)

**Audit Date:** 2026-12-30  
**Basis:** Findings verified in [COMPLETE_PRODUCT_AUDIT.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/COMPLETE_PRODUCT_AUDIT.md), [USER_FLOW_AUDIT.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/USER_FLOW_AUDIT.md), [UI_UX_AUDIT.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/UI_UX_AUDIT.md), and [SECURITY_AND_FINANCIAL_AUDIT.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/SECURITY_AND_FINANCIAL_AUDIT.md).

---

## P0 — Critical Security, Data-Loss & Dependency Issues

| ID | Affected Area | Issue & Evidence | Root Cause | Recommended Fix & Regression Test |
| :--- | :--- | :--- | :--- | :--- |
| **SW-P0-01** | `package.json` / `package-lock.json` | `npm audit --omit=dev`: **`vite` Critical** (6 GHSAs incl. RCE/script exec), **`zod` High** (memory exhaustion), **`seroval` & `semver` Moderate**. | Outdated transitive/direct versions (`vite@8.1.5`, `zod@3.24.2`). | Upgrade `vite >= 8.4.6`, apply `npm audit fix` for `seroval`/`semver`, plan `zod` v4 migration (testing all schemas). **Tests:** `tsc`, `lint`, `vitest`, `vite build`, Playwright smoke + PWA. |
| **SW-P0-02** | Supabase Auth Settings | **Leaked Password Protection disabled** (`get_advisors` security WARN). | Auth dashboard toggle off. | Enable Leaked Password Protection + review anonymous sign-in rate limits before public launch. **Test:** re-run `get_advisors(security)`. |

---

## P1 — Broken Functionality, Financial Inconsistency & Launch Blockers

| ID | Affected Area | Issue & Evidence | Root Cause | Recommended Fix & Regression Test |
| :--- | :--- | :--- | :--- | :--- |
| **SW-P1-01** | `src/routes/auth.tsx`, `AuthPopup.tsx` | `/auth` unconditionally redirects to `/` (`auth.tsx:53–60`); **email/password sign-in, sign-up & verification UI are unreachable**. | Added during popup-auth transition without keeping `/auth` accessible. | Remove unconditional redirect for unauthenticated users (keep redirect only when signed in unless upgrading guest); add `"Use email & password"` link in `AuthPopup`. **Test:** E2E email/password signup/login/verify. |
| **SW-P1-02** | Auth lifecycle | **No password recovery** (`resetPasswordForEmail` missing) & **no account deletion** UI/RPC. | Deferred during pre-launch dev. | Add forgot/reset password flow + self-service account deletion RPC/Edge Function + data export prompt. **Test:** Full auth lifecycle E2E on non-prod project. |
| **SW-P1-03** | DB FKs (`ledger_transactions`, `ledger_payment_groups`, `investment_*`) | `DELETE FROM auth.users` fails with `ON DELETE RESTRICT` when user has loan payment groups or investments. | Restrictive intra-user FKs block `auth.users` cascade. | Add ordered server-side deletion RPC/procedure (delete postings → events → holdings → txs → payment groups → accounts → auth user) or evaluate scoped `ON DELETE CASCADE` safely. **Test:** Rolled-back SQL deletion of user with cards + loans + investments. |
| **SW-P1-04** | `src/routes/profile.tsx` + `spendwise.ts` vs `money.ts` | Switching `profiles.currency` to `USD/EUR/...` mixes `$`/`€` on Reports/Budgets/Wishlist/Insights with hardcoded `₹` on Home/Accounts/Activity/Cards/Loans/Investments (**zero FX conversion!**). | Ledger locked to `INR`; legacy profile selector remained editable. | Lock selector to `INR` (with honest `"Multi-currency coming later"` note) until FX/account-currency model is designed. **Test:** Verify profile shows `INR` lock cleanly. |
| **SW-P1-05** | `src/routes/insights.tsx`, `src/routes/add.tsx` (`checkBudget`), `src/lib/ai-coach.functions.ts` | Refunds are **not subtracted** from spending totals or budget warnings (contradicts `/budgets` & `/reports`). | Legacy `expenses` queries used without `useRefundsRange()`. | Subtract posted refunds by category across `insights.tsx`, `add.tsx`, and `buildSnapshot()`. **Test:** Vitest + E2E partial-refund scenario confirming all 4 surfaces match. |
| **SW-P1-06** | `src/lib/ai-coach.functions.ts`, `receipt.functions.ts`, `scan.functions.ts` | Server functions compute dates/months in **UTC** (`toISOString().slice(0,10)`) instead of **IST** (`Asia/Kolkata`). | Missing `todayIST()` helper reuse. | Replace with `todayIST()` / `monthStartISO()` from `src/lib/money.ts`; swap `buildSnapshot` income to `ledger_monthly_summary`. **Test:** Unit test at `2026-12-30T20:00:00Z` (`2026-12-31` IST). |
| **SW-P1-07** | `public/sw.js` | Navigating directly to unvisited route (`/reports`) offline returns **empty screen** (`offlineReportsStatus: "empty"`). | `/` shell fallback lacks lazy JS chunk for unvisited route. | Return a crisp branded offline fallback card/message with `"Go to Home / Add offline draft"` button (never blank page!), or precache critical offline route JS bundles (`/`, `/add`). **Test:** Playwright offline direct `/reports` & `/add` test. |
| **SW-P1-08** | `src/routes/friends.tsx:86` | `Save account with Google` calls `upgradeWithGoogle()` without catching `identity_already_exists` modal (unlike `profile.tsx`). | Missing modal/error wrapper. | Reuse a shared `useGoogleUpgradeFlow` hook/modal across `profile.tsx` and `friends.tsx`. **Test:** Mock `identity_already_exists` error test. |
| **SW-P1-09** | `tests/db-security.test.ts` + Live Google OAuth + Concurrency | `8` HTTP security tests skipped; `0` named users in DB; concurrent loan repayments untested under parallel Postgres sessions. | Prod-ref guard + no separate staging DB yet. | Before public launch, run against a throwaway dev branch/project + execute manual Google OAuth & `linkIdentity` QA + parallel `pg_sleep`/two-session loan test. |

---

## P2 — Important UX, Performance, Integrity & Accessibility Improvements

| ID | Affected Area | Issue & Evidence | Recommended Fix |
| :--- | :--- | :--- | :--- |
| **SW-P2-01** | `src/routes/index.tsx` | **16 Supabase REST requests** on cold signed-in Home load (queries disabled modules `cards`/`loans`/`investments` + `income_sources` unused on Home!). | Gate `useCreditCards`/`useLoans`/`useCompleteNetWorth` behind `enabled` module flags or single combined RPC; defer `WishlistDashboardCard` or reuse query cache. |
| **SW-P2-02** | `src/routes/index.tsx:121`, `src/lib/ledger.ts:264` | Home sparkline silently caps at `120` tx; Activity client-side account/search filters cap at `400` rows. | Add server-side search/account RPC or pagination + dedicated daily liquid-balance aggregation RPC for `1W–ALL`. |
| **SW-P2-03** | `src/lib/data.ts:201, 226` | `useExpensesSince` and `useExpensesRange` do **not** filter `is_demo = false`, mixing demo expenses into Reports/Budgets/Insights. | Add `.eq("is_demo", false)` (or explicit `includeDemo` toggle matching ledger rules). |
| **SW-P2-04** | `src/components/EditExpenseDialog.tsx:41` | Date cap is **30 days** vs **365 days** on `/add` and `TransactionDialog`; uses `parseFloat(amount)`. | Align to 365-day bound + `parseRupeesToPaise()`. |
| **SW-P2-05** | `src/lib/csv-import.ts:128, 138` | Invalid calendar dates (`31/02/2026`, `31/13/26`) pass regex without calendar check. | Validate with `Date.UTC` round-trip check & month `1–12` bounds. |
| **SW-P2-06** | `src/routes/budgets.tsx`, `wishlist.tsx`, `recurring.tsx`, `loans.tsx`, `simulator.tsx`, `insights.tsx` | Touch targets **`28–34px`** tall (below `48px` Android target; 13 `Save` buttons on `/budgets` at `32px`). | Raise tabs, chips, and `Save` buttons to `min-h-11` (`44px`) / `min-h-12` (`48px`) on mobile. |
| **SW-P2-07** | `src/routes/budgets.tsx`, `src/routes/insights.tsx` | Unconfigured AI panels (`Auto-budget`, `Your AI coach`) sit prominently **above** real financial tools and return `"coming soon"`. | Collapse below real data with a subtle `"Coming soon"` badge until live AI is enabled. |
| **SW-P2-08** | `src/routes/friends.tsx`, `AppShell.tsx`, `data.ts` | `More` sheet promises `"groups"`; `useGroups`/`useCreateGroup` & `scan.functions.ts` are orphaned. | Remove `"groups"` wording until Groups UI ships (or implement Groups cleanly); remove/wire orphaned `scan.functions.ts`. |
| **SW-P2-09** | `public/sw.js` | Immediate `skipWaiting()` without reload prompt risks lazy-chunk hash mismatches on open tabs. | Add `"Update available — Reload"` toast on `waiting` SW state. |
| **SW-P2-10** | `package.json` & `.output/` | `7` unused npm UI deps (`cmdk`, `vaul`, `embla-carousel-react`, `input-otp`, `react-day-picker`, `react-hook-form`, `react-resizable-panels`); `reports` chunk `401 KB` (Recharts). | Prune unused packages (verify build), lazy-load Recharts only when data exists, remove dead `auth` bloat if refactored. |
| **SW-P2-11** | `docs/MOBILE_PWA_AND_DEPLOY_GUIDE.md`, `FINANCIAL_ARCHITECTURE.md` | Stale Emerald splash hexes (`#174C3B`/`#F4F6F2`) and stale `Last Updated: 2026-12-20`. | Sync docs with current `#141517`/`#FFFFFF` design system & dates. |
| **SW-P2-12** | `src/routes/index.tsx` + `UI_UX_AUDIT.md` | Re-verify `.pastel-sub` / `.dark-feature-sub` contrast directly + add screen-reader summary table for Recharts + test physical Android WebAPK/keyboard/back button. | Run `@axe-core/playwright` + manual USB Android test + Lighthouse CLI. |

---

## P3 — Optional Polish & Refinements

- **SW-P3-01 (`wishlist.tsx`):** Replace leftover `"and a jar"` copy with `"and a goal"`.
- **SW-P3-02 (`investments.tsx`):** Wrap `₹0` card figures consistently so all 4 pastel cards align vertically.
- **SW-P3-03 (`reports.tsx`):** Replace native `<input type="month">` (renders `"December , 2026"` on Chrome) with a clean custom month label button + stepper.
- **SW-P3-04 (`import.tsx`):** Add downloadable sample CSV template + list supported date formats.
- **SW-P3-05 (`simulator.tsx`):** Clearly label default inputs `"Example values (does not read your loans)"` or add `"Load from my loan"` button.
- **SW-P3-06 (`update_ledger_transaction` SQL):** Clear `public.expenses.note` to `NULL` instead of `COALESCE(v_note, v_title)` when user clears a note.
- **SW-P3-07 (`ai-coach.functions.ts` / `receipt.functions.ts`):** Standardize `.validator()` → `.inputValidator()` to match TanStack Start v1.168 (`scan.functions.ts`).
- **SW-P3-08 (`AppShell.tsx:346`):** Guard mobile back arrow against navigating out of the app when landing directly from an external referrer.
- **SW-P3-09 (Tracked Test Cleanup):** Clean up the **16** anonymous Playwright guest UUIDs in `scratch/.playwright_created_users.json` once approved via topological FK-safe SQL.

---

## Recommended Execution Order

1. **Wave 1 (Security & Launch Gates):** `SW-P0-01` (upgrade `vite`, `seroval`, `semver`, `zod`), `SW-P0-02` (Leaked Password Protection), `SW-P1-03` (FK-safe account deletion).
2. **Wave 2 (Financial & Auth Correctness):** `SW-P1-01` (restore `/auth`), `SW-P1-02` (password reset + delete account), `SW-P1-04` (currency lock), `SW-P1-05` (refunds in Insights/Add/AI), `SW-P1-06` (IST in server fns), `SW-P1-08` (Friends Google upgrade error handling), `SW-P2-03` (`is_demo` exclusion), `SW-P2-04` (`EditExpenseDialog` 365d + exact paise), `SW-P2-05` (`csv-import` date bounds).
3. **Wave 3 (Offline, Perf & Mobile Polish):** `SW-P1-07` (offline route fallback), `SW-P2-09` (SW update prompt), `SW-P2-01` (Home request reduction), `SW-P2-02` (sparkline & ledger pagination), `SW-P2-06` (`44–48px` touch targets), `SW-P2-07` (collapse unconfigured AI cards), `SW-P2-08` (Groups copy / dead code), `SW-P2-10` (prune unused deps), `SW-P3-*` polish.
4. **Wave 4 (Final Launch Verification):** `SW-P1-09` (`tests/db-security.test.ts` on staging project + parallel loan race test + live Google OAuth + physical Android USB PWA + Lighthouse + `@axe-core/playwright`), then Vercel security headers & deployment approval.
