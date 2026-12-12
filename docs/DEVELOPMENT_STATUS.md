# SpendWise Development Status & Session Log

**Date:** 2026-12-12  
**Branch:** `phase1a-security`  
**Target Production Supabase Ref:** `oxsnubephyhdpjrldzqz`  
**Status:** Supabase project-scoped MCP authenticated & verified read-only; local dev server fixed; Phase 1A migrations tested via unit/build checks locally and pending Option B dev DB testing before production cutover.

---

## 1. Completed Work Today

1. **Local Development Environment Fixed (`http://localhost:8080`)**
   - Resolved HTTP `500` SSR errors (`Missing server env`) by populating non-`VITE_` `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in gitignored `.env` using the SpendWise (`oxsnubephyhdpjrldzqz.supabase.co`) URL and publishable key.
   - Verified `vite dev --port 8080` serves all 8 routes (`HTTP 200` on `/`) with zero server configuration errors.
   - Confirmed `.env` remains gitignored (`.gitignore`).

2. **Strict SpendWise-Only Supabase MCP Configuration**
   - Updated gitignored `.agents/plugins/spendwise-supabase/mcp_config.json` to authenticate via a fine-grained project-scoped Personal Access Token (`spenditwise`, 30-day expiry, read/write database & migrations) targeting strictly `https://mcp.supabase.com/mcp?project_ref=oxsnubephyhdpjrldzqz&features=database,debugging,development,docs`.
   - Disabled the global unrestricted `supabase` Antigravity plugin (`enabled: false`).
   - Verified MCP tool isolation (`12` single-project tools only; zero `list_projects`/`list_organizations` tools) and credential-level isolation (`GET /v1/projects` and `GET /v1/organizations` return `403 missing_permissions`, while `oxsnubephyhdpjrldzqz` endpoints return `200`).

3. **Git Transport TLS Fix (Without Disabling Verification)**
   - Configured repo-local Git OpenSSL CA handling (`http.sslBackend = openssl`, `http.sslCAInfo` pointing to `ca-bundle.crt`, cleanly overridden by `GIT_SSL_CAINFO` inside the sandbox proxy) so `git ls-remote` succeeds with TLS verification active.

4. **Permanent Integrated Development Workflow**
   - Updated `AGENTS.md` with the 11-step end-to-end development workflow, workspace-scoped MCP rules, secret/TLS guardrails, and mandatory approval gates before production database writes, destructive SQL, or deployments.

5. **Vercel & AI Scope Kept Deferred**
   - Cleared the unscoped `https://mcp.vercel.com` entry from `~/.gemini/config/mcp_config.json` and prepared local `.agents/plugins/spendwise-vercel/` files (deferred/unauthenticated until tomorrow).
   - Kept `src/lib/ai.server.ts` stub intact pending `AI_API_KEY` / `AI_MODEL`.

---

## 2. Verification & Test Results

| Check                                       | Result                    | Details                                                                                                                                                                                             |
| :------------------------------------------ | :------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx tsc --noEmit`                          | **PASSED**                | `0` type errors                                                                                                                                                                                     |
| `npm run lint`                              | **PASSED**                | `0` errors, `20` pre-existing warnings                                                                                                                                                              |
| `npx prettier --check`                      | **PASSED**                | Formatting clean across checked source, test, config, and docs files                                                                                                                                |
| `npm run build`                             | **PASSED**                | Vite + Nitro SSR/client bundle built cleanly                                                                                                                                                        |
| `npm run test` (`vitest run`)               | **51 PASSED / 8 SKIPPED** | `tests/wishlist.test.ts` (`12`), `tests/logic.test.ts` (`29`), `tests/security.test.ts` (`10`) passed; `tests/db-security.test.ts` (`8` tests) skipped because `TEST_SUPABASE_*` env vars are unset |
| Local dev server (`http://localhost:8080/`) | **PASSED**                | Returns `HTTP 200` (`Your month — SpendWise`) with zero `DEV_STDERR`                                                                                                                                |
| `e2e/smoke.spec.ts` (3 Playwright specs)    | **NOT EXECUTED**          | Deferred until Option B `SpendWise-Dev` DB is available (avoids creating test users in production)                                                                                                  |

---

## 3. Supabase Connection & Migration Status

- **Active MCP Server:** `spendwise-supabase_db` (`https://oxsnubephyhdpjrldzqz.supabase.co`)
- **Non-Destructive Capabilities Verified:**
  - `get_project_url`, `list_tables` (`13` `public.*` tables, all `rls_enabled: true`, `0` rows), `list_migrations`, `list_extensions`, `execute_sql` (`current_user = postgres`, `43` RLS policies, `19` routines), `query_logs`, `get_advisors` (`security`), and `generate_typescript_types`.
- **Write / DDL Capabilities:**
  - `apply_migration` and write `execute_sql` are exposed with `postgres` role privileges and `spenditwise` read/write permissions; intentionally **not executed** on production without approval.
- **Migration History Reconciliation:**
  - Live `oxsnubephyhdpjrldzqz` holds `16` applied migrations (`20260827195953` through `20261016160000`, plus `20261016134125` `atomic_mark_wishlist_bought`, whose executable SQL matches local `supabase/migrations/20261016170000_atomic_mark_wishlist_bought.sql` verbatim). Keep `20261016170000` locally so fresh dev DBs run `20261016160000` before `170000`; do **not** re-apply `170000` on production.
- **Pending Local Phase 1A Migrations (4 — Unapplied):**
  1. `supabase/migrations/20261211180000_phase1a_security_hardening.sql` (Expand/Harden: `profiles` UPDATE columns, `set_username` `FOR UPDATE`, guest profile read restriction, block-aware `are_friends()` & group expenses, `group_members` policies/trigger, `can_use_category()` ownership checks, `search_path` hardening, RPC/table grant revocations)
  2. `supabase/migrations/20261211180100_phase1a_profile_private_columns.sql` (Expand: adds `get_my_private_profile()` RPC)
  3. `supabase/migrations/20261211180200_phase1a_friendships_update.sql` (Harden: `friendships` INSERT/UPDATE/DELETE policies & immutability/default triggers)
  4. `supabase/migrations/20261211180300_phase1a_profile_select_contract.sql` (Contract: removes direct `SELECT` on `monthly_income`, `username_changes`, `username_period_start` from `public.profiles` — apply **only after** deploying compatible app code)
- **TypeScript Schema Sync:** `src/integrations/supabase/types.ts` currently matches live `oxsnubephyhdpjrldzqz` (pre-Phase 1A); regenerate via `generate_typescript_types` after applying Phase 1A migrations.

---

## 4. Remaining Security Tasks & Legacy Credential Cleanup

### Legacy Global Supabase Credential Cleanup (Manual)

Even though the global `supabase` plugin is disabled (`"enabled": false`), the legacy unrestricted credentials from earlier setup still exist and should be cleaned up:

1. **Revoke Server-Side OAuth App:** Open **Supabase Dashboard → Account Settings → OAuth Apps → Authorized apps**, select the old Antigravity / Supabase MCP app, and click **Revoke access**.
2. **Delete Cached Windows Credential Manager Targets:** Run locally in PowerShell:
   ```powershell
   cmdkey /delete:LegacyGeneric:target=antigravity.plugins:u200c2cabd57db3be/mcp-oauth:supabase:https://mcp.supabase.com/mcp
   cmdkey /delete:LegacyGeneric:target=Supabase CLI:supabase
   ```
3. _(Optional)_ Remove stale schema cache files at `C:\Users\andem\.gemini\antigravity\mcp\supabase_mcp` or uninstall the disabled global plugin via Customizations UI.

### Open Database & Auth Security Items

- **Live `get_advisors` (`security`) findings still present pre-Phase 1A:**
  - `auth_leaked_password_protection` disabled in Supabase Auth settings.
  - `4` `SECURITY DEFINER` trigger/helper functions executable by `anon` (`guard_guest_profile_update`, `on_expense_points`, `rls_auto_enable`, `sync_gamification`) and `8` executable by `authenticated` (`20261211180000` hardens SpendWise functions after dev DB verification).
- **GitHub CLI Auth Blocker:** `gh auth status` reports an invalid keyring token (`gh:github.com:rohithreddy-2005`) and `gh` cannot validate the sandbox proxy CA behind Antigravity (`x509: certificate signed by unknown authority`). Re-authenticate with `gh auth login -h github.com` in a standard host terminal before pushing/opening PRs.

---

## 5. Tomorrow's Development Plan

1. **Finish Credential Hygiene & GitHub Push:** Complete the legacy OAuth revocation + `cmdkey /delete` cleanup and run `gh auth login -h github.com` in your host terminal; push `phase1a-security` to GitHub.
2. **Provision Isolated `SpendWise-Dev` Database (Option B):** Create a dedicated throwaway dev Supabase project with its own project-scoped PAT and local `TEST_SUPABASE_URL`, `TEST_SUPABASE_ANON_KEY`, `TEST_SUPABASE_SERVICE_ROLE_KEY`, and `TEST_DATABASE_URL`.
3. **Run Full PostgreSQL Security & E2E Tests:** Apply all local migrations (`20260827`–`20261211`) to `SpendWise-Dev`, execute the 8 integration tests in `tests/db-security.test.ts` + catalog assertions in `tests/phase1a-catalog-assertions.sql`, and run Playwright smoke tests (`e2e/smoke.spec.ts`) against dev.
4. **Approved Production Phase 1A Cutover:** Upon explicit approval, apply Expand migrations (`180000`–`180200`) to `oxsnubephyhdpjrldzqz`, regenerate `src/integrations/supabase/types.ts`, verify Vercel runtime configuration & deploy updated app code, apply Contract migration (`180300`), and verify `get_advisors` cleanly.
5. **Connect Vercel MCP (`spendwise` Only) & Check Domain/Env:** Authenticate workspace-scoped Vercel MCP (`rohithreddy-2005/spendwise`), audit Production env vars (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `VITE_*` as `Config`, non-localhost `VITE_AUTH_REDIRECT_URL`), and inspect `spendwise.vercel.app` ownership/alias status.
6. **AI Provider Integration (Phase 2):** Implement the configured AI provider inside `src/lib/ai.server.ts` once `AI_API_KEY` and `AI_MODEL` are supplied.
