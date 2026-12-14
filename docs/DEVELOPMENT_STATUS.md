# SpendWise Development Status & Session Log

**Last Updated:** 2026-12-14  
**Branch:** `phase1a-security`  
**Active Pre-Launch Dev Supabase Ref:** `oxsnubephyhdpjrldzqz` (localhost only, single user, test data only, free tier)  
**Status:** **Phase 1A & Phase 1B COMPLETE** — `auth_rls_initplan` reduced **43 → 0**, ESLint reduced **19 warnings → 0 errors / 0 warnings**, Vite deprecation warnings **0**, **81/81** rolled-back PostgreSQL security checks passed, **7/7** catalog assertions passed, **3/3** Playwright E2E smoke specs passed (all synthetic guest users cleaned up), **53/53** unit tests passed, TypeScript/Prettier/build all green. Ready to review **Phase 2 (Financial Management)** before starting.

---

## 1. Confirmed Development Strategy

- `oxsnubephyhdpjrldzqz` is the active pre-launch **development database** (no separate `SpendWise-Dev` cloud project, Docker installation, or paid infrastructure).
- Strict isolation remains enforced against Bots Hub, FitNex AI, and all unrelated Supabase or Vercel projects via the workspace-scoped `spendwise-supabase_db` MCP connection (`spenditwise` fine-grained PAT; `/v1/projects` and `/v1/organizations` return `403`).
- Explicit user approval remains required for destructive DDL/DML (`DROP`, `TRUNCATE`, bulk `DELETE`, DB resets, deleting existing real records), merges into `main`, Vercel config/deployments, paid services, and public launch.
- **Postponed:** Vercel deployment, live AI API integration, paid infrastructure, separate cloud dev database, public launch, and major architectural changes.

---

## 2. Completed Work (Phase 1B — 2026-12-14)

1. **Phase 1A Cleanup & Migration Reconciliation**
   - Safely verified (`is_anonymous = true AND email IS NULL`) and deleted the **4** synthetic Playwright guest accounts from Phase 1A (`c046c9f9`, `1e3b28c6`, `3a490e55`, `e1b05719`) plus the **3** created during Phase 1B verification (`a39dbb8f`, `5c768cd1`, `7b244a3d`). Live DB returned cleanly to `auth.users = 11`, `profiles = 11`, `categories = 10` (`user_id IS NULL`), `expenses = 0`, `budgets = 0`, `wishlist_items = 0`.
   - Updated [global-teardown.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/e2e/global-teardown.ts) so missing `SUPABASE_SERVICE_ROLE_KEY` emits an explicit warning listing the count of tracked synthetic guest IDs instead of exiting silently.
   - Created [MIGRATION_MAP.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/MIGRATION_MAP.md) reconciling all **22** local migration files ↔ **22** remote `schema_migrations` timestamps and documenting rules to avoid duplicate execution.

2. **Database Performance Optimization & Security Audit**
   - Applied [20261214210000_phase1b_rls_initplan_optimization.sql](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/supabase/migrations/20261214210000_phase1b_rls_initplan_optimization.sql) (remote version **`20261214145415`**), wrapping `auth.uid()` and `auth.jwt()` calls in scalar InitPlan subqueries across all **43** public RLS policies without altering authorization semantics.
   - Audited all **26** functions in `public` and `app_private`: every function sets explicit `search_path`; zero `PUBLIC` or `anon` grants; internal triggers strictly `{postgres,service_role}`.
   - Expanded rolled-back PostgreSQL security checks from **76 → 81** (added `anon` denied `mark_wishlist_bought`, cross-user DELETE checks on `categories`/`wishlist_items`/`groups`/`budgets`, group membership non-leak of personal expenses, `requester_share = 'summary'` hiding budgets, and per-side `addressee_share` update).

3. **Code Quality (19 ESLint Warnings → 0 Errors, 0 Warnings) & Deprecated APIs**
   - Replaced all `any` usages properly: added `is_demo?: boolean` to `ExpenseWithCategory` in [data.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/lib/data.ts); used `err: unknown` narrowing in `MarkBoughtDialog`, `SaveTowardDialog`, `WishlistDialog`, and `wishlist.tsx`; narrowed `AuthError.code` cleanly in `profile.tsx` **and fixed a subtle bug in [SessionProvider.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/SessionProvider.tsx) where `new Error(linkErr.message)` had stripped `AuthError.code` (`identity_already_exists`) during guest-to-Google upgrade!**
   - Fixed `react-hooks/exhaustive-deps` in [auth.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/auth.tsx) (legacy email/password auth preserved untouched).
   - Resolved all 8 `react-refresh/only-export-components` warnings cleanly (zero `eslint-disable` comments): split `categoryIcons.ts`, `badge-variants.ts`, `button-variants.ts`, `toggle-variants.ts`, `navigation-menu-styles.ts`, `form-context.ts`, `sidebar-context.ts`, and `sessionContext.ts` + `SessionProvider.tsx` + `useSession.ts` (replacing `useSession.tsx`).
   - Verified `@tanstack/react-start` `^1.168.60` marks `.inputValidator()` deprecated in favor of `.validator()` and updated all 4 server functions in [ai-coach.functions.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/lib/ai-coach.functions.ts) and [receipt.functions.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/lib/receipt.functions.ts).

4. **Reliability, Validation & UX Polish**
   - Added reusable [QueryState.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/QueryState.tsx) (`QueryErrorBanner` with `role="alert"` + Retry button, and `PanelSkeleton`).
   - Wired loading skeletons and/or error retry banners into [index.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/index.tsx), [budgets.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/budgets.tsx), [reports.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/reports.tsx), [wishlist.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/wishlist.tsx), [friends.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/friends.tsx), and [insights.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/insights.tsx).
   - Prevented duplicate expense submissions (`if (addExpense.isPending) return`) and replaced optimistic Undo toast with `onSuccess`/`onError` callbacks in [add.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/add.tsx).
   - Scoped `"Saving..."` indicator per category row in [budgets.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/budgets.tsx) (`savingId`), disabled empty CSV export in [reports.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/reports.tsx), and added `ev.preventDefault()` on Space-key activation for expense list rows.

---

## 3. Verification & Test Results

| Check                                                        | Result                    | Details                                                                                                                        |
| :----------------------------------------------------------- | :------------------------ | :----------------------------------------------------------------------------------------------------------------------------- |
| Catalog assertions (`tests/phase1a-catalog-assertions.sql`)  | **PASSED (7/7)**          | Zero duplicate policies; zero `PUBLIC`/`anon` grants; internal triggers locked; sensitive profile cols excluded                |
| Rolled-back PostgreSQL security suite (`BEGIN ... ROLLBACK`) | **PASSED (81/81)**        | Zero failures; zero synthetic rows retained; expanded to cover `mark_wishlist_bought`, cross-user DELETE, summary share        |
| `npx tsc --noEmit`                                           | **PASSED**                | `0` errors                                                                                                                     |
| `npm run lint`                                               | **PASSED**                | **`0` errors, `0` warnings** (down from `19` warnings)                                                                         |
| `npx prettier --write` / formatting                          | **PASSED**                | All modified/created `src`, `e2e`, and docs formatted cleanly                                                                  |
| `npm run build`                                              | **PASSED**                | Clean Vite + Nitro SSR/client bundle (`2.62s`), **`0` deprecation warnings**                                                   |
| `npm run test` (`vitest run`)                                | **53 PASSED / 8 SKIPPED** | `wishlist.test.ts` (`12`), `logic.test.ts` (`31`), `security.test.ts` (`10`) passed; `db-security.test.ts` (`8`) skipped       |
| `e2e/smoke.spec.ts` (Playwright Chrome vs `localhost:8080`)  | **PASSED (3/3)**          | Desktop (`18.5s`), Mobile 360px (`6.4s`), Plan to buy (`18.4s`) — all passed, zero console or HTTP ≥400 errors                 |
| Live post-cleanup DB counts (`oxsnubephyhdpjrldzqz`)         | **VERIFIED**              | `auth.users = 11`, `profiles = 11`, `categories = 10` (`user_id IS NULL`), `expenses = 0`, `budgets = 0`, `wishlist_items = 0` |

### Not Verified / Still Unexecuted

- **Vitest HTTP integration runner ([db-security.test.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/tests/db-security.test.ts), 8 skipped)** & **multi-connection `set_username()` concurrent race test**: safety guard intentionally refuses `oxsnubephyhdpjrldzqz`; requires `TEST_SUPABASE_*` against a separate throwaway database (no separate DB requested at this stage).
- **Google OAuth sign-in & `linkIdentity` guest-to-Google upgrade** — requires interactive browser OAuth flow with a real Google account (note `AuthError.code` preservation fix is now ready for this manual test).
- **Live AI financial advisor & receipt scanning** — postponed until `AI_API_KEY` / `AI_MODEL` are supplied.

---

## 4. Supabase Advisor Snapshot (Post-Phase 1B)

- **Performance:** **`0` `auth_rls_initplan` WARN** (down from `43`), **`0` `unindexed_foreign_keys` WARN** (down from `11`), `10` `unused_index` INFO (expected on empty dev tables).
- **Security (`0` errors):** `6` intentional authenticated `SECURITY DEFINER` RPCs, `13` expected anonymous-auth policies for guest mode, `1` `auth_leaked_password_protection` WARN (enable manually in Supabase Auth Dashboard).

---

## 5. Remaining Manual Actions (User-Only)

1. **Legacy Antigravity OAuth cleanup (does NOT touch `Supabase CLI:supabase` used by other projects):**
   - Revoke old org-wide Antigravity OAuth App in **Supabase Dashboard → Account Settings → OAuth Apps**.
   - Remove only that cached entry in PowerShell:
     ```powershell
     cmdkey /delete:LegacyGeneric:target=antigravity.plugins:u200c2cabd57db3be/mcp-oauth:supabase:https://mcp.supabase.com/mcp
     ```
2. **Supabase Auth Dashboard:** Enable **Leaked Password Protection** on `oxsnubephyhdpjrldzqz`.
3. **Manual Google OAuth checklist** (when ready to verify):
   - Fresh visit → popup appears → click **Continue with Google** → verify redirect returns to same page and header shows account.
   - Fresh guest visit → add 1 test expense → **Profile → Save account with Google** with a _new_ Google account → expense preserved.
   - Repeat with an _already-registered_ Google account → confirm the "account already exists" dialog appears (now enabled by preserved `AuthError.code`) and never signs out silently.

---

## 6. Proposed Next Phase (For User Approval)

- **Phase 2 — Core Financial Management:**
  1. Income tracking (`income_entries` table + RLS + net balance on Dashboard & Reports).
  2. Full paginated, sortable transaction history with bulk/date filtering.
  3. Recurring transactions templates (rent, subscriptions, EMIs).
  4. Unified savings goals & monthly financial summaries.
  - _(Confirm scope and whether to merge `phase1a-security` into `main` before starting Phase 2. Vercel deployment, live AI API integration, paid infra, and public launch remain postponed.)_
