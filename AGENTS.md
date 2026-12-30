# Agent Guidelines for SpendWise

Guidelines and best practices for automated agents working on the SpendWise codebase:

## Development & Workflow Rules

- **Branch Integrity**: Keep commits organized and clean. Run checks (`npx tsc --noEmit`, `npm run lint`, `npm run test`, and `npm run build`) before committing changes. Do not push branches, create PRs, or merge into `main` without explicit user authorization.
- **Secrets & Security**: Never log, echo, print, or commit sensitive credentials (API keys, service role keys, PATs, OAuth tokens) found in `.env` or configuration files. Never place server secrets or service-role keys in `VITE_`-prefixed variables.
- **TLS & Transport Safety**: Never disable SSL/TLS certificate verification (`sslVerify = false`, insecure TLS bypass flags, or similar).
- **Provider-Neutral Architecture**: All AI functionalities route through `src/lib/ai.server.ts`. When adding or modifying AI features, keep abstractions modular and provider-neutral.
- **Database & RLS**: SpendItWise uses Supabase PostgreSQL with strict Row Level Security (RLS). Never weaken or disable RLS to fix errors, and never bypass RLS in client-facing server functions or client queries. Only use service role operations in trusted server/admin contexts.
- **Unified Financial Ledger & Brand**: Official product brand is **SpendItWise** (repository and Supabase project remain named `SpendWise`). Authoritative financial state lives in `financial_accounts`, `income_sources`, `ledger_transactions`, `ledger_postings`, `ledger_payment_groups`, `credit_card_details`, `credit_card_statements`, `loans`, `loan_installments`, `recurring_rules`, `investment_holdings`, `investment_events`, and `ledger_audit_log` (exact integer paise, `INR`, integer-micro investment units, default business/reporting timezone `Asia/Kolkata` / IST). Liability balances are negative and receivables positive; intentional credit card overpayments remain positive (`overpaid_paise`); credit limits and unredeemed points are excluded from available money, `tracked_net_position_paise`, and `complete_net_worth_paise`. `complete_net_worth_summary` never double-counts investment cost basis. `public.expenses` is an RPC-only compatibility bridge (direct `INSERT`/`UPDATE`/`DELETE` revoked from `authenticated`). Never fabricate opening balances, auto-create accounts silently, collect full card numbers/CVVs/PINs/OTPs/banking credentials, or delete authoritative ledger rows instead of voiding them.

## Supabase, Vercel & Project Isolation Rules

- **Strict Project Isolation**: Connect exclusively to the authorized SpendWise Supabase project (project reference `oxsnubephyhdpjrldzqz`, currently designated as the active pre-launch **development database** — localhost only, single user, test data only, free tier). Do not create additional cloud Supabase projects, install Docker, or add paid infrastructure without explicit user approval. Verify the target project reference in `supabase/config.toml` / `.env` / `.agents/plugins/spendwise-supabase/mcp_config.json` before every database modification. Never access, inspect, modify, delete, or manage Bots Hub, FitNex AI, or any other Supabase or Vercel project (existing or future), and never enable unrestricted global/organization-wide Supabase MCP access.
- **Workspace Scoping & Git Hygiene**: Keep the SpendWise Supabase MCP configuration strictly scoped inside the SpendWise workspace (`.agents/plugins/spendwise-supabase/mcp_config.json` or `.agents/mcp_config.json`), never in global `~/.gemini/config/mcp_config.json`. Never commit `.env`, `.agents/mcp_config.json`, `.agents/plugins/*/mcp_config.json`, or `.env.mcp` to Git.
- **Mandatory Approval Gates**: Keep tool approval controls enabled. Never reset the database, wipe/delete existing financial data, run destructive DDL/DML (`DROP`, `TRUNCATE`, bulk `DELETE`), introduce paid services, modify Vercel environment config, trigger deployments, merge into `main`, or publicly launch without explicit user approval. Once the user authorizes a database change or migration plan, execute it directly through the authorized SpendWise MCP connection (`apply_migration`) rather than asking the user to paste SQL into the Supabase dashboard. (Vercel deployment and live AI API integration remain postponed until explicitly requested.)
- **Pre-Launch Migration & Decision Discipline**: Discuss significant architectural, product, infrastructure, or financial decisions with the user before implementing them. Before applying migrations to `oxsnubephyhdpjrldzqz`, inspect live schema/records, capture a gitignored backup snapshot in `scratch/` when practical, and keep migrations backward-compatible and transactional.

## Permanent Integrated Development Workflow

Whenever the user requests a feature, bug fix, or improvement, execute this end-to-end loop:

1. **Inspect existing code**: Read relevant frontend routes, components, hooks, server functions, and tests.
2. **Inspect authorized SpendWise database**: Check live tables, policies, functions, and `supabase_migrations` via the project-pinned `spendwise-supabase` MCP connection (`oxsnubephyhdpjrldzqz`).
3. **Design full-stack changes**: Determine coordinated frontend, backend, and SQL schema/RLS updates.
4. **Create version-controlled migrations**: Write backward-compatible SQL migrations in `supabase/migrations/` (never edit or rename previously applied migration files; use expand-and-contract steps when tightening column or RPC privileges; keep `docs/MIGRATION_MAP.md` updated with local filename ↔ remote timestamp pairs).
5. **Implement application changes**: Update TypeScript types, UI, queries/mutations, server functions, and tests cleanly.
6. **Apply authorized migrations directly**: Execute approved database migrations directly via the authorized SpendWise MCP connection (with explicit user approval before destructive or production-impacting writes).
7. **Synchronize TypeScript types**: Regenerate `src/integrations/supabase/types.ts` via `generate_typescript_types` whenever schema or RPC signatures change.
8. **Run verification checks**: Execute `npx tsc --noEmit`, `npm run lint`, `npx prettier --check`, unit tests (`npm run test`), DB security tests (via rolled-back SQL assertions when `TEST_SUPABASE_*` is absent, or `tests/db-security.test.ts` when pointed at a non-protected dev DB), relevant Playwright tests, and `npm run build`.
9. **Resolve errors**: Fix any type, lint, build, migration, RLS, or test issues before wrapping up.
10. **Prepare/perform GitHub & Vercel operations**: Only when authorized by the user, commit, push, open PRs, inspect/verify Vercel config/deployments, and trigger deployments without touching unrelated projects.
11. **Verify final state**: Confirm source code, live database schema, types, local runtime (`http://localhost:8080`), and deployment (when applicable) are synchronized and report results accurately (never claiming unexecuted or skipped checks passed).
