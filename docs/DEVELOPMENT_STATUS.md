# SpendWise Development Status & Session Log

**Last Updated:** 2026-12-14  
**Branch:** `phase1a-security`  
**Active Pre-Launch Dev Supabase Ref:** `oxsnubephyhdpjrldzqz` (localhost only, single user, test data only, free tier)  
**Status:** **Phase 1A COMPLETE** — all 5 security migrations applied transactionally on `oxsnubephyhdpjrldzqz`, `src/integrations/supabase/types.ts` regenerated, 7/7 catalog assertions and 76/76 rolled-back PostgreSQL security checks passed, 3/3 Playwright E2E smoke specs passed, 53/53 unit tests passed, typecheck/lint/prettier/build all green. Ready to review **Phase 1B** before starting.

---

## 1. Confirmed Development Strategy

- `oxsnubephyhdpjrldzqz` is the active pre-launch **development database** (no separate `SpendWise-Dev` cloud project, Docker installation, or paid infrastructure at this stage).
- Strict isolation remains enforced against Bots Hub, FitNex AI, and all unrelated Supabase or Vercel projects via the workspace-scoped `spendwise-supabase_db` MCP connection (`spenditwise` fine-grained PAT; `/v1/projects` and `/v1/organizations` return `403`).
- Explicit user approval remains required for destructive DDL/DML (`DROP`, `TRUNCATE`, bulk `DELETE`, DB resets, deleting existing rows), merges into `main`, Vercel config/deployments, paid services, and public launch.
- **Postponed:** Vercel deployment, live AI API integration, paid infrastructure, separate cloud dev database, and public launch.

---

## 2. Completed Work (Phase 1A Cutover — 2026-12-14)

1. **Pre-Flight Checks & Backup**
   - Verified live row counts via `SELECT count(*)`: `auth.users = 11` (all anonymous), `public.profiles = 11`, **`public.categories = 10`** (previous `0` report was a stale `pg_stat` estimate from `list_tables`), and `0` rows in `expenses`, `budgets`, `friendships`, `groups`, `group_members`, and `wishlist_items`.
   - Captured gitignored schema/policy/privilege/routine/trigger snapshot in `scratch/pre-phase1a-backup-20261214.json` (`policies: 43`, `table_privileges: 172`, `routine_defs: 19`, `triggers: 8`).
   - Verified client compatibility: `monthly_income`, `username_changes`, and `username_period_start` are read only via `get_my_private_profile()`; `.from("profiles").update(patch)` writes only the 6 granted columns.
   - Updated [20261214200000_phase1a_seed_default_categories_and_privileges.sql](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/supabase/migrations/20261214200000_phase1a_seed_default_categories_and_privileges.sql) comment accurately and added guarded `REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;`.

2. **Applied All 5 Phase 1A Migrations via `spendwise-supabase_db`**
   - Total remote migrations: **21** (16 baseline + 5 Phase 1A; local `20261016170000` intentionally not re-applied because remote `20261016134125` matches verbatim).
   - Remote applied versions:
     1. `20261214144216` — `phase1a_security_hardening` (`supabase/migrations/20261211180000_phase1a_security_hardening.sql`)
     2. `20261214144254` — `phase1a_profile_private_columns` (`supabase/migrations/20261211180100_phase1a_profile_private_columns.sql`)
     3. `20261214144333` — `phase1a_friendships_update` (`supabase/migrations/20261211180200_phase1a_friendships_update.sql`)
     4. `20261214144342` — `phase1a_profile_select_contract` (`supabase/migrations/20261211180300_phase1a_profile_select_contract.sql`)
     5. `20261214144351` — `phase1a_seed_default_categories_and_privileges` (`supabase/migrations/20261214200000_phase1a_seed_default_categories_and_privileges.sql`)

3. **TypeScript Schema Sync, E2E Fixes & Strategy Docs**
   - Regenerated and Prettier-formatted [types.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/integrations/supabase/types.ts) via `generate_typescript_types` (includes `get_my_private_profile` and PostgREST `17.1` metadata).
   - Fixed 3 stale selectors/flows in [smoke.spec.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/e2e/smoke.spec.ts):
     - Guests see `"Save account with Google"` button instead of `/auth` link on `/friends`.
     - Budget Save button matched `"Save with Google"` in sidebar; updated to `/Save .* budget limit/i`.
     - `/auth` redirects guests straight to `/` without wiping wishlist items (replaced dead email/password form check).
   - Updated [AGENTS.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/AGENTS.md) to codify the active pre-launch dev DB strategy while keeping strict isolation and approval gates.

4. **Earlier Phase 1A Work Preserved (Commits `13e8f55` & `560def8`)**
   - `useCategories()` skips `anon` DB calls when logged out; `isUuid()` guards across mutations.
   - `escapeCsvCell()` formula-injection protection & honest delete feedback in `reports.tsx`.
   - `index.tsx` `useMemo` dep fix, `profile.tsx` guest upgrade wiring & `identity` narrowing, `friends.tsx` error toasts.

---

## 3. Verification & Test Results

| Check                                                        | Result                    | Details                                                                                                                                                                                                                                               |
| :----------------------------------------------------------- | :------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Catalog assertions (`tests/phase1a-catalog-assertions.sql`)  | **PASSED (7/7)**          | Zero duplicate permissive policies; zero `PUBLIC`/`anon` table/RPC grants; zero internal/trigger exec for `authenticated` (incl. `rls_auto_enable`); sensitive profile cols blocked; `>=10` default categories                                        |
| Rolled-back PostgreSQL security suite (`BEGIN ... ROLLBACK`) | **PASSED (76/76)**        | Verified `anon` denials, cross-user isolation, `get_my_private_profile()`, username bypass/quota/validation/missing-profile, category ownership, `group_members`/`expenses.group_id`, guest rules, friendships & blocks; zero synthetic rows retained |
| `npx tsc --noEmit`                                           | **PASSED**                | `0` errors after regenerating `src/integrations/supabase/types.ts`                                                                                                                                                                                    |
| `npm run lint`                                               | **PASSED**                | `0` errors, `19` warnings                                                                                                                                                                                                                             |
| `npx prettier --check`                                       | **PASSED**                | Clean across `src`, `tests`, `e2e`, `AGENTS.md`, `docs/DEVELOPMENT_STATUS.md`                                                                                                                                                                         |
| `npm run build`                                              | **PASSED**                | Clean Vite + Nitro SSR/client bundle (`2.21s`)                                                                                                                                                                                                        |
| `npm run test` (`vitest run`)                                | **53 PASSED / 8 SKIPPED** | `wishlist.test.ts` (`12`), `logic.test.ts` (`31`), `security.test.ts` (`10`) passed; `db-security.test.ts` (`8`) **skipped** because `TEST_SUPABASE_*` (incl. `TEST_SUPABASE_SERVICE_ROLE_KEY`) are not set                                           |
| `e2e/smoke.spec.ts` (Playwright Chrome vs `localhost:8080`)  | **PASSED (3/3)**          | `Mobile 360px` (`10.5s`) and `Plan to buy` (`16.8s`) passed first run; `Desktop` (`17.0s`) passed after fixing stale budget Save selector; zero console/HTTP errors                                                                                   |
| Live post-migration DB counts (`oxsnubephyhdpjrldzqz`)       | **VERIFIED**              | `auth.users = 15` (11 pre-existing + 4 Playwright guest IDs recorded in `scratch/.playwright_created_users.json`), `categories = 10` (`user_id IS NULL`), `expenses = 5`, `budgets = 1`, `wishlist_items = 2`                                         |

### Not Verified / Still Unexecuted

- **Multi-connection `set_username()` race concurrency test** (5 simultaneous HTTP calls) and Vitest HTTP runner for `tests/db-security.test.ts` — requires `TEST_SUPABASE_URL`, `TEST_SUPABASE_ANON_KEY`, `TEST_SUPABASE_SERVICE_ROLE_KEY` on a non-production project (script refuses `oxsnubephyhdpjrldzqz`).
- **Google OAuth sign-in & `linkIdentity` guest-to-Google upgrade** — requires interactive real Google OAuth session in a visible browser.
- **Live AI financial advisor & receipt scanning** — postponed until `AI_API_KEY` / `AI_MODEL` are supplied.
- **Playwright auto-teardown** — `e2e/global-teardown.ts` skips deletion without `SUPABASE_SERVICE_ROLE_KEY`, leaving 4 synthetic anonymous users listed in `scratch/.playwright_created_users.json` (not deleted automatically).

---

## 4. Post-Migration Supabase Advisor Findings

- **Security (`0` errors):**
  - `6` `authenticated_security_definer_function_executable` WARN — all intentional user-facing RPCs (`friends_leaderboard`, `get_my_private_profile`, `search_people`, `set_username`, `sync_gamification`, `username_available`). `rls_auto_enable()` and internal triggers are no longer exposed.
  - `13` `auth_allow_anonymous_sign_ins` WARN — expected for SpendWise guest mode; social/public mutations enforce `is_anonymous = false`.
  - `1` `auth_leaked_password_protection` WARN — enable manually in Supabase Auth Dashboard.
- **Performance (`0` `unindexed_foreign_keys`):**
  - All `11` foreign keys are now covered by indexes from `20261214200000`.
  - `43` `auth_rls_initplan` WARN — scheduled for **Phase 1B** (`(select auth.uid())` / `(select auth.jwt())` optimization).
  - `16` `unused_index` INFO — expected on near-empty dev tables.

---

## 5. Remaining Manual Actions (Optional / User-Only)

1. **Legacy Antigravity OAuth cleanup (does NOT touch CLI credentials used by other projects):**
   - Revoke old org-wide Antigravity OAuth App in **Supabase Dashboard → Account Settings → OAuth Apps**.
   - Delete only the Antigravity entry in PowerShell (leave `Supabase CLI:supabase` untouched if Bots Hub / FitNex AI use it):
     ```powershell
     cmdkey /delete:LegacyGeneric:target=antigravity.plugins:u200c2cabd57db3be/mcp-oauth:supabase:https://mcp.supabase.com/mcp
     ```
2. **Supabase Auth Dashboard:** Enable **Leaked Password Protection** on `oxsnubephyhdpjrldzqz`.
3. **Optional Playwright guest cleanup:** Approve deletion of the 4 synthetic anonymous IDs in `scratch/.playwright_created_users.json` (none of the pre-existing 11 users are listed).

---

## 6. Recommended Next Phase (For User Approval)

- **Phase 1B (Performance, Code Quality & UX Polish):**
  - Optimize all `43` `auth_rls_initplan` RLS policies using `(select auth.uid())` / `(select auth.jwt())` (backward-compatible migration).
  - Clear remaining `19` ESLint warnings (replace `any` usages, fix `auth.tsx` hook deps / fast-refresh splits) and migrate `createServerFn().inputValidator()` to `.validator()`.
  - Add consistent loading skeletons, empty/error states, and refine `auth.tsx` legacy dead code once Google-only decision is confirmed.
- **Phase 2 (Financial Management):** Income tracking (`income_entries` + net balance), paginated/sortable history, recurring transactions, unified savings goals, monthly summaries.
- **Phase 3 (PWA & Safe Offline):** Manifest, icons, static-shell-only service worker, offline indicator.
- **Phase 4 (Live AI Financial Advisor):** Connect provider via `src/lib/ai.server.ts` once `AI_API_KEY` / `AI_MODEL` are provided.
