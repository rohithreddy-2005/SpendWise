# SpendWise Development Status & Session Log

**Last Updated:** 2026-12-14  
**Branch:** `phase1a-security`  
**Target Production Supabase Ref:** `oxsnubephyhdpjrldzqz`  
**Status:** Strict project-scoped Supabase MCP (`spendwise-supabase_db`) verified operational; critical live category-seed gap & security/UX bugs patched locally; **blocked on Option B `SpendWise-Dev` creation** before executing the 8 skipped DB security tests, Playwright E2E, and approving Phase 1A production cutover.

---

## 1. Completed Work (2026-12-14 Session)

1. **Re-verified Environment & Strict Supabase Isolation**
   - `spendwise-supabase_db` MCP natively connected with `spenditwise` PAT (`sbp_...`, `oxsnubephyhdpjrldzqz` only; 12 single-project tools, zero multi-project tools).
   - Confirmed global `supabase` plugin remains `"enabled": false` in Antigravity `config.json`.
   - Re-verified credential-level isolation: `/v1/projects` and `/v1/organizations` return **`403 missing_permissions`**, while `/v1/projects/oxsnubephyhdpjrldzqz`, `/database/migrations`, and `/types/typescript` return **`200 OK`**.
   - Confirmed live DB state: `public.profiles` has **`1` row**; all other `12` tables (including `public.categories`!) have **`0` rows**. `anon` still holds full table grants on 12 of 13 live tables (fixed locally by `20261211180000`), and `authenticated` still holds `TRUNCATE`/`TRIGGER`/`REFERENCES` + excess `user_badges` write grants (fixed locally by `20261214200000`).

2. **Fixed Critical Bugs Found During Full-Stack Audit**
   - **Empty Live `public.categories` & Non-UUID Fallback Masking**:
     - Added [20261214200000_phase1a_seed_default_categories_and_privileges.sql](file:///C:/Users/andem/Desktop/SpendWise/SpendWise/supabase/migrations/20261214200000_phase1a_seed_default_categories_and_privileges.sql) to idempotently seed the 10 system default categories (`ON CONFLICT (lower(name)) WHERE user_id IS NULL DO NOTHING`), revoke `TRUNCATE`/`TRIGGER`/`REFERENCES` from `authenticated` (plus `INSERT`/`UPDATE`/`DELETE` on `points_log` and `user_badges`), and add covering indexes for all 11 `unindexed_foreign_keys`.
     - Updated [src/lib/data.ts](file:///C:/Users/andem/Desktop/SpendWise/SpendWise/src/lib/data.ts) so `useCategories()` skips `anon` DB calls when logged out (preventing post-Phase-1A `403` errors) and returns real DB rows when signed in (no fake `"default-food"` fallback masked as DB categories). Added `isUuid()` guards across expense, budget, wishlist, and demo-seed mutations.
   - **CSV Formula Injection & Delete Feedback ([src/lib/spendwise.ts](file:///C:/Users/andem/Desktop/SpendWise/SpendWise/src/lib/spendwise.ts), [src/routes/reports.tsx](file:///C:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/reports.tsx))**:
     - Added `escapeCsvCell()` neutralizing `=`, `+`, `-`, `@`, `\t`, and `\r` formula prefixes alongside RFC-4180 quote escaping.
     - Fixed `reports.tsx` delete button to report success/error via `onSuccess`/`onError` callbacks instead of showing `"Expense deleted"` optimistically before the DB request resolves.
   - **Profile, Dashboard & Friends Fixes**:
     - [src/routes/index.tsx](file:///C:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/index.tsx): added missing `nextMonth` dependency to dashboard `useMemo`.
     - [src/routes/profile.tsx](file:///C:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/profile.tsx): narrowed overly broad `msg.includes("identity")` match (prevented false switch-account warnings), wired guest `"Create an account to use this →"` directly to `handleUpgradeClick`, added `void` on `performSignOut()`, and guarded `seedDemo()` against non-UUID preview categories.
     - [src/routes/friends.tsx](file:///C:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/friends.tsx): added `onError` toast feedback to cheer, accept, decline, remove, block, unblock, and privacy mutations.
   - **Test & Assertion Updates**:
     - Added `escapeCsvCell` and `isUuid` unit tests in [tests/logic.test.ts](file:///C:/Users/andem/Desktop/SpendWise/SpendWise/tests/logic.test.ts).
     - Extended [tests/phase1a-catalog-assertions.sql](file:///C:/Users/andem/Desktop/SpendWise/SpendWise/tests/phase1a-catalog-assertions.sql) with checks for `10` system default categories and zero excess `authenticated` table privileges.
     - Updated [e2e/smoke.spec.ts](file:///C:/Users/andem/Desktop/SpendWise/SpendWise/e2e/smoke.spec.ts) with `ensureGuestSession(page)` so all 3 Playwright specs work with the `AuthPopup` onboarding dialog.
     - Updated [docs/phase1a-rollback.md](file:///C:/Users/andem/Desktop/SpendWise/SpendWise/docs/phase1a-rollback.md) with safe rollback guidance for `20261214200000`.

3. **Earlier Session Checkpoint (Preserved)**
   - Local `.env` configured with non-`VITE_` `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` (`http://localhost:8080` serves all 8 routes HTTP `200`).
   - Repo-local Git OpenSSL TLS configured (`http.sslBackend = openssl` + `ca-bundle.crt`).
   - `AGENTS.md` enforces the 11-step integrated workflow and approval gates.
   - Vercel MCP (`.agents/plugins/spendwise-vercel/`) and AI API (`src/lib/ai.server.ts`) remain deferred.

---

## 2. Verification & Test Results

> Latest run executed after 2026-12-14 edits (recorded below once updated by verification pass).

| Check                                    | Result                    | Details                                                                                                                                                                                                |
| :--------------------------------------- | :------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx tsc --noEmit`                       | **PASSED**                | `0` type errors                                                                                                                                                                                        |
| `npm run lint`                           | **PASSED**                | `0` errors, `19` warnings (down from `20` after fixing `index.tsx` `useMemo` dep)                                                                                                                      |
| `npx prettier --check`                   | **PASSED**                | Clean across all checked source, test, E2E, config, and docs files                                                                                                                                     |
| `npm run build`                          | **PASSED**                | Vite + Nitro SSR/client bundle built cleanly (`2.51s`)                                                                                                                                                 |
| `npm run test` (`vitest run`)            | **53 PASSED / 8 SKIPPED** | `tests/wishlist.test.ts` (`12`), `tests/logic.test.ts` (`31`), `tests/security.test.ts` (`10`) passed; `tests/db-security.test.ts` (`8` tests) skipped until `TEST_SUPABASE_*` env vars are configured |
| `e2e/smoke.spec.ts` (3 Playwright specs) | **NOT EXECUTED**          | Deferred until Option B `SpendWise-Dev` DB is available (avoids creating test users in production)                                                                                                     |

---

## 3. Supabase Connection & Pending Migrations

- **Active MCP Server:** `spendwise-supabase_db` (`https://oxsnubephyhdpjrldzqz.supabase.co`, `postgres` role).
- **Applied Remote Migrations (16):** `20260827195953` through `20261016160000`, plus `20261016134125` (`atomic_mark_wishlist_bought`, identical SQL to local `20261016170000_atomic_mark_wishlist_bought.sql` — do **not** re-apply `170000` on production; keep locally for fresh dev setup ordering).
- **Pending Local Phase 1A Migrations (5 — NOT Applied to Production):**
  1. `supabase/migrations/20261211180000_phase1a_security_hardening.sql` (Expand/Harden)
  2. `supabase/migrations/20261211180100_phase1a_profile_private_columns.sql` (Expand: `get_my_private_profile()`)
  3. `supabase/migrations/20261211180200_phase1a_friendships_update.sql` (Harden: `friendships` INSERT/UPDATE/DELETE)
  4. `supabase/migrations/20261211180300_phase1a_profile_select_contract.sql` (Contract: apply **only after** deploying compatible app code)
  5. `supabase/migrations/20261214200000_phase1a_seed_default_categories_and_privileges.sql` (Seed 10 default categories + revoke excess `authenticated` grants + add 11 FK indexes)
- **Live Advisor Findings (Pre-Cutover):**
  - Security: `auth_leaked_password_protection` disabled; `4` `anon_security_definer_function_executable`; `8` `authenticated_security_definer_function_executable`.
  - Performance: `11` `unindexed_foreign_keys` (addressed by `20261214200000`); `43` `auth_rls_initplan` warnings (scheduled for Phase 1B policy `(select auth.uid())` tuning).
- **TypeScript Schema Sync:** `src/integrations/supabase/types.ts` remains synced to pre-Phase-1A live DB; regenerate via `generate_typescript_types` after Phase 1A cutover.

---

## 4. Remaining Blockers & Manual Cleanup

1. **Option B `SpendWise-Dev` Project Not Created Yet (Highest-Priority Blocker)**
   - Local `docker`, `supabase` CLI, and `psql` are absent; `TEST_SUPABASE_*` env vars are unset.
   - Free-tier setup required from user:
     1. Create a free Supabase project named **`SpendWise-Dev`** (ensure it is separate from `oxsnubephyhdpjrldzqz`).
     2. Create a **separate** fine-grained PAT (`sbp_fc...`) scoped **only** to `SpendWise-Dev` (Database + Migrations Read/Write) and add it locally as `"dev_db"` in gitignored `.agents/plugins/spendwise-supabase/mcp_config.json` (never commit or paste in chat).
     3. Populate local test-only env vars (`TEST_SUPABASE_URL`, `TEST_SUPABASE_ANON_KEY`, `TEST_SUPABASE_SERVICE_ROLE_KEY`, optional `TEST_DATABASE_URL`) pointing strictly to `SpendWise-Dev` (never `oxsnubephyhdpjrldzqz` or `VITE_*`).
     4. Enable Anonymous Sign-Ins & Email/Password Auth on `SpendWise-Dev` for `tests/db-security.test.ts` and `e2e/smoke.spec.ts`.
2. **Legacy Credential Cleanup (Manual)**
   - Revoke old org-wide Antigravity OAuth App in **Supabase Dashboard → Account Settings → OAuth Apps → Authorized apps**.
   - Delete two leftover Windows Credential Manager entries in PowerShell:
     ```powershell
     cmdkey /delete:LegacyGeneric:target=antigravity.plugins:u200c2cabd57db3be/mcp-oauth:supabase:https://mcp.supabase.com/mcp
     cmdkey /delete:LegacyGeneric:target=Supabase CLI:supabase
     ```
3. **Production Auth Hardening (Manual Dashboard Toggle)**
   - Enable **Leaked Password Protection** in Supabase Auth (`oxsnubephyhdpjrldzqz`).
   - _(Note: Vercel MCP, `gh auth login`, and AI API key remain deferred per user request.)_

---

## 5. Prioritized Development Roadmap

- **Phase 1A (Current — Complete After `SpendWise-Dev` Verification):**
  - Apply all 17 baseline + 5 Phase 1A migrations to `SpendWise-Dev` via MCP (`dev_db`).
  - Run `tests/phase1a-catalog-assertions.sql`, all 8 tests in `tests/db-security.test.ts`, and all 3 Playwright specs in `e2e/smoke.spec.ts`.
  - With explicit approval, apply Expand migrations (`180000`–`180200` + `200000`) to `oxsnubephyhdpjrldzqz`, regenerate `src/integrations/supabase/types.ts`, verify/deploy app code, then apply Contract migration (`180300`).
- **Phase 1B (UX, Performance & Quality):**
  - Replace `any` usages (remove remaining 20 ESLint warnings), switch `createServerFn().inputValidator()` to `.validator()`, add route loading skeletons & consistent error banners, optimize 43 `auth_rls_initplan` policies with `(select auth.uid())`, verify 360px mobile layout live in Chrome.
- **Phase 2 (Financial Management):**
  - Income tracking (`income_entries` table + RLS + dashboard net balance), full paginated/sortable transaction history, recurring transactions templates, unified savings goals, monthly summaries.
- **Phase 3 (PWA & Safe Offline):**
  - Web app manifest + app icons + install prompt handling + static-shell-only service worker (never caching authenticated financial API JSON), online/offline banner, safe local draft queue.
- **Phase 4 (Live AI Financial Advisor):**
  - Plug provider adapter into `src/lib/ai.server.ts` once `AI_API_KEY`/`AI_MODEL` supplied, per-user rate limiting, privacy-minimized financial snapshots, strict schema validation, and resilient fallback UX.
