# SpendItWise Development Status & Session Log

**Last Updated:** 2026-12-14  
**Branch:** `phase1a-security`  
**Active Pre-Launch Dev Supabase Ref:** `oxsnubephyhdpjrldzqz` (localhost only, single user, test data only, free tier)  
**Status:** **Phase 1A, 1B, 2A & 2B COMPLETE** — Unified exact integer-paise INR ledger live across DB + UI (`27/27` migrations reconciled), **12/12** catalog assertions passed, **38/38** rolled-back Phase 2A SQL checks passed, **81/81** Phase 1B security checks passed, **58/58** unit tests passed (`8` HTTP `db-security.test.ts` skipped due to prod-ref guard), **4/4** Playwright E2E specs passed (zero console/HTTP errors, synthetic guests cleaned up), TypeScript/ESLint/Prettier/build all green. Ready to review **Phase 2C** (Emerald/Obsidian visual redesign + onboarding + customizable modules) before starting.

---

## 1. Confirmed Product & Development Strategy

- Official brand is **SpendItWise** (_Your financial life, simplified._; repo and Supabase project stay named `SpendWise`). See [PRODUCT_REQUIREMENTS.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/PRODUCT_REQUIREMENTS.md) and [FINANCIAL_ARCHITECTURE.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/FINANCIAL_ARCHITECTURE.md).
- `oxsnubephyhdpjrldzqz` is the active pre-launch **development database** (no separate `SpendWise-Dev` cloud project, Docker installation, or paid infrastructure).
- Strict isolation remains enforced against Bots Hub, FitNex AI, and all unrelated Supabase or Vercel projects via the workspace-scoped `spendwise-supabase_db` MCP connection (`spenditwise` fine-grained PAT).
- Explicit user approval remains required for destructive DDL/DML (`DROP`, `TRUNCATE`, bulk `DELETE`, DB resets, deleting real records), merges into `main`, Vercel config/deployments, paid services, and public launch.
- **Postponed:** Phase 2C+ (visual redesign, onboarding, module toggles, credit cards, loans/EMIs, investments, CSV import, recurring tx, simulator, PWA offline), Vercel deployment, live AI API integration, paid infrastructure, separate cloud dev DB, and public launch.

---

## 2. Completed Work

### Phase 1A (`e9539ab`) & Phase 1B (`61b960b`)

- Hardened RLS, column-level privileges (`profiles`, `friendships`, `group_members`), RPC grants, server env validation, and `auth_rls_initplan` (`43 → 0`).
- Resolved all ESLint warnings (`19 → 0 errors / 0 warnings`), Vite deprecation warnings (`0`), and `SessionProvider.tsx` `AuthError.code` preservation bug.

### Phase 2A — Unified Financial Ledger (`b82b54a` + 2 follow-up hardening migrations)

- Applied **5** new migrations on `oxsnubephyhdpjrldzqz` (total **27** reconciled in [MIGRATION_MAP.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/MIGRATION_MAP.md)):
  - `20261214160126` (`20261214220000_phase2a_ledger_schema.sql`): enums, `financial_accounts`, `income_sources` (7 system defaults), `ledger_transactions`, `ledger_postings`, `ledger_audit_log`, `account_balances` & `ledger_monthly_summary` `security_invoker=true` views, deferred posting invariants, owner-only InitPlan RLS, revoked direct writes on `expenses` / `ledger_*` / `financial_accounts` deletes.
  - `20261214160202` (`20261214220100_phase2a_ledger_rpcs.sql`): `record_ledger_transaction`, `update_ledger_transaction`, `void_ledger_transaction`, `reconcile_account_balance`, `set_financial_account_status`, single 6-arg `mark_wishlist_bought`, `seed_demo_expenses`, `clear_demo_expenses`.
  - `20261214160254` (`20261214220200_phase2a_ledger_composite_indexes.sql`): composite indexes on `ledger_postings`.
  - `20261214161113` (`20261214220300_phase2a_view_privileges_hardening.sql`): caught by expanded catalog assertions — revoked Supabase default `INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER` privileges on `account_balances` and `ledger_monthly_summary` views from `authenticated` (strictly `SELECT` only).
  - `20261214161330` (`20261214220400_fix_handle_new_user_race.sql`): caught by parallel Playwright guest signups — added `pg_advisory_xact_lock` + `unique_violation` retry loop in `handle_new_user()` so concurrent anonymous/email signups never fail with `500: Database error saving new user`.
- Pre-Phase-2A snapshot saved locally to gitignored `scratch/pre-phase2a-backup-20261214.json`; recovery guide in [phase2a-rollback.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/docs/phase2a-rollback.md).
- Regenerated [types.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/integrations/supabase/types.ts) and added exact integer-paise utilities in [money.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/lib/money.ts).

### Phase 2B — Accounts, Income, Transfers, Refunds & Unified History

- **Ledger client layer ([ledger.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/lib/ledger.ts)):** typed queries & mutations for accounts, income sources, monthly summary, paginated/filterable transactions, refunds, reconciliation, status changes, and preferred account persistence.
- **Compatibility bridges:** [data.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/lib/data.ts), [MarkBoughtDialog.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/MarkBoughtDialog.tsx), [ReceiptScanner.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/ReceiptScanner.tsx), and [profile.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/profile.tsx) (demo seeding/clearing) all route through ledger RPCs.
- **UI & Routes:**
  - [accounts.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/accounts.tsx) (`/accounts`) & [QuickAccountDialog.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/QuickAccountDialog.tsx): active total, archived non-zero balance warning, edit (opening balance locked after postings exist), reconcile via adjustment tx, archive/restore.
  - [transactions.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/transactions.tsx) (`/transactions`) & [TransactionDialog.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/TransactionDialog.tsx): type/status/account/category/date/search/sort filters, pagination, edit, linked partial/full refunds with remaining cap, soft void with confirmation, optional `?account=` search param.
  - [add.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/add.tsx) (`/add`): `Expense | Income | Transfer` tabs, inline first-account creation prompt (never auto-creates accounts), account pill strip, idempotency key per draft, preserves form values on error.
  - [index.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/index.tsx), [budgets.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/budgets.tsx), [reports.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/reports.tsx), [AppShell.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/components/AppShell.tsx): 4-card financial snapshot (Available money, Monthly income, net Monthly expenses after refunds, Monthly surplus), Accounts strip, Recent activity from `ledger_transactions`, nav links for `Accounts` & `Transactions`, net expense deduction across Dashboard & Budgets/Reports totals.
- **E2E tests:** updated [smoke.spec.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/e2e/smoke.spec.ts) (inline Cash creation + `/accounts` & `/transactions` 360px overflow checks) and added [ledger.spec.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/e2e/ledger.spec.ts) verifying exact mandatory INR math + ₹200 partial refund.
- Updated [AGENTS.md](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/AGENTS.md) with SpendItWise brand and unified ledger invariants.

---

## 3. Verification & Test Results

| Check                                                         | Result                    | Details                                                                                                                                   |
| :------------------------------------------------------------ | :------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------- |
| Expanded catalog assertions (`public` + Phase 2A + views)     | **PASSED (12/12)**        | Zero duplicate policies; zero `PUBLIC`/`anon` grants; read-only views strictly `SELECT`; direct writes revoked on `expenses` & `ledger_*` |
| Rolled-back Phase 1B security checks (`BEGIN ... ROLLBACK`)   | **PASSED (81/81)**        | Verified in Phase 1B prior to Phase 2A additive tables                                                                                    |
| Rolled-back Phase 2A ledger checks (`BEGIN ... ROLLBACK`)     | **PASSED (38/38)**        | Exact INR math, idempotency retry/mismatch, refund caps, void/edit, wishlist reset, reconcile, archive/restore, cross-user/guest/anon     |
| `npx tsc --noEmit`                                            | **PASSED**                | `0` errors (after making `?account=` search param optional in `transactions.tsx`)                                                         |
| `npm run lint`                                                | **PASSED**                | `0` errors, `0` warnings                                                                                                                  |
| `npx prettier --check` (all modified `src`, `e2e`, docs)      | **PASSED**                | Clean formatting across all touched files                                                                                                 |
| `npm run build`                                               | **PASSED**                | Clean Vite + Nitro client & SSR bundle (`2.02s`)                                                                                          |
| `npm run test` (`vitest run`)                                 | **58 PASSED / 8 SKIPPED** | `wishlist.test.ts` (`12`), `money.test.ts` (`5`), `logic.test.ts` (`31`), `security.test.ts` (`10`) passed; `db-security.test.ts` (`8`)   |
| Playwright E2E (`smoke.spec.ts` + `ledger.spec.ts`)           | **PASSED (4/4)**          | Desktop (`18.8s`), Ledger exact INR + refund (`19.1s`), Mobile 360px (`9.5s`), Wishlist (`15.5s`) — zero console or HTTP ≥400 errors      |
| Live post-cleanup DB counts (`oxsnubephyhdpjrldzqz`)          | **VERIFIED**              | `auth_users=11`, `profiles=11`, `system_categories=10`, `system_income_sources=7`, `accounts/txs/postings/audit/expenses/budgets/wish=0`  |
| Concurrent guest signup test (2 Playwright workers, 21µs gap) | **VERIFIED**              | `b06890e5` & `815f7046` both succeeded cleanly with `0` HTTP 500s after `fix_handle_new_user_race`                                        |

### Not Verified / Still Unexecuted

- **Vitest HTTP integration runner ([db-security.test.ts](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/tests/db-security.test.ts), 8 skipped)** & **multi-connection `set_username()` concurrent race test**: safety guard intentionally refuses `oxsnubephyhdpjrldzqz`; requires `TEST_SUPABASE_*` against a separate throwaway database.
- **Google OAuth sign-in & `linkIdentity` guest-to-Google upgrade** — requires interactive browser OAuth flow with real Google accounts.
- **Live AI financial advisor & receipt scanning** — postponed until `AI_API_KEY` / `AI_MODEL` are supplied.
- **Manual verification note:** in [reports.tsx](file:///c:/Users/andem/Desktop/SpendWise/SpendWise/src/routes/reports.tsx), net totals and daily average deduct refunds, while daily trend & category breakdown charts still reflect gross `expenses` (candidate refinement for Phase 2C).

---

## 4. Supabase Advisor Snapshot (Post-Phase 2B)

- **Performance:** **`0` `auth_rls_initplan` WARN**, **`0` `unindexed_foreign_keys` WARN**, `12` `unused_index` INFO (expected on empty dev tables; down from `18` after E2E runs exercised ledger indexes).
- **Security (`0` errors):** `14` intentional authenticated `SECURITY DEFINER` RPCs, `18` expected anonymous-auth policies for guest mode, `1` `auth_leaked_password_protection` WARN (enable manually in Supabase Auth Dashboard).

---

## 5. Remaining Manual Actions (User-Only)

1. **Legacy Antigravity OAuth cleanup (does NOT touch `Supabase CLI:supabase` used by other projects):**
   - Revoke old org-wide Antigravity OAuth App in **Supabase Dashboard → Account Settings → OAuth Apps**.
   - Remove only that cached entry in PowerShell:
     ```powershell
     cmdkey /delete:LegacyGeneric:target=antigravity.plugins:u200c2cabd57db3be/mcp-oauth:supabase:https://mcp.supabase.com/mcp
     ```
2. **Supabase Auth Dashboard:** Enable **Leaked Password Protection** on `oxsnubephyhdpjrldzqz`.
3. **Manual Google OAuth checklist:** test fresh Google sign-in, guest-to-Google `linkIdentity` with a new Google account (verify accounts/transactions persist), and `identity_already_exists` confirmation dialog with an existing Google account.

---

## 6. Proposed Next Phase (For User Approval — Do Not Start Unprompted)

- **Phase 2C — Visual Redesign, Onboarding & Customizable Modules:**
  1. Apply SpendItWise Emerald Light & Obsidian Dark themes (`#F4F6F2` / `#174C3B` / `#68B391` and `#101010` / `#1D1D1D` / `#C6E8A0`), tabular numerals, and brand rename from `SpendWise` → `SpendItWise` in UI strings.
  2. Goal-based onboarding with optional occupation/lifestyle and individually toggleable advanced modules (zero permanent locks).
  3. Refund-adjusted category/daily trend charts in Reports.
  - _(Confirm scope before starting. Vercel deployment, live AI API integration, paid infra, and merging into `main` remain postponed.)_
