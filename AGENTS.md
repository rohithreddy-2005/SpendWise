# Agent Guidelines for SpendWise

Guidelines and best practices for automated agents working on the SpendWise codebase:

## Development & Workflow Rules

- **Branch Integrity**: Keep commits organized and clean. Test builds (`npx tsc --noEmit` and `npm run build`) before committing changes. Do not push to remote git repositories without explicit user instruction.
- **Secrets & Security**: Never log, echo, print, or commit sensitive credentials (API keys, service role keys, tokens) found in `.env` or configuration files.
- **Provider-Neutral Architecture**: All AI functionalities route through `src/lib/ai.server.ts`. When adding or modifying AI features, keep abstractions modular and provider-neutral.
- **Database & RLS**: SpendWise uses Supabase PostgreSQL with strict Row Level Security (RLS). Never bypass RLS in client-facing server functions or client queries. Only use service role operations in trusted admin contexts.

## Supabase MCP & Database Security Rules

- **Strict Project Isolation**: Connect exclusively to the authorized SpendWise Supabase project (project reference `oxsnubephyhdpjrldzqz`, unless explicitly reassigned to a dedicated SpendWise development project by the user). Verify the target project reference in `supabase/config.toml` / `.env` / `.agents/mcp_config.json` before every database modification. Never access, inspect, modify, delete, or manage any other Supabase project (existing or future), and never use unrestricted organization-wide credentials or account-wide MCP access.
- **Workspace Scoping & Git Hygiene**: Keep the Supabase MCP configuration strictly scoped to the SpendWise workspace (`.agents/mcp_config.json`), never in global `~/.gemini/config/mcp_config.json`. Never commit sensitive MCP configs, PATs, OAuth tokens, service-role keys, or database passwords to Git (`.agents/mcp_config.json` and `.env.mcp` are gitignored).
- **Mandatory Approval Gates**: Never reset the database, wipe/delete existing user or financial data, or weaken/disable RLS simply to make a feature work. Always stop and obtain explicit user approval before running destructive database operations (`DROP`, `TRUNCATE`, bulk `DELETE`) or applying migrations to a production database (confirm dev vs. production target first if only `oxsnubephyhdpjrldzqz` is configured). Execute only operations directly required for the user's task.
- **Code & Database Sync Workflow**: For any feature, bug fix, or schema change:
  1. Inspect existing SpendWise source code and live schema.
  2. Determine whether database changes are needed; prefer backward-compatible, version-controlled SQL migrations in `supabase/migrations/`.
  3. Create migration files locally and update relevant frontend/backend code.
  4. Apply authorized migrations to the designated SpendWise development database (or obtain explicit approval first if targeting production).
  5. Regenerate TypeScript database types (`src/integrations/supabase/types.ts`) whenever schema changes.
  6. Verify live schema and source code are synchronized, run `npx tsc --noEmit`, tests, and `npm run build`, and report all changes clearly.
