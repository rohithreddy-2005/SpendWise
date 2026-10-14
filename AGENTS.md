# Agent Guidelines for SpendWise

Guidelines and best practices for automated agents working on the SpendWise codebase:

## Development & Workflow Rules

- **Branch Integrity**: Keep commits organized and clean. Test builds (`npx tsc --noEmit` and `npm run build`) before committing changes. Do not push to remote git repositories without explicit user instruction.
- **Secrets & Security**: Never log, echo, print, or commit sensitive credentials (API keys, service role keys, tokens) found in `.env` or configuration files.
- **Provider-Neutral Architecture**: All AI functionalities route through `src/lib/ai.server.ts`. When adding or modifying AI features, keep abstractions modular and provider-neutral.
- **Database & RLS**: SpendWise uses Supabase PostgreSQL with strict Row Level Security (RLS). Never bypass RLS in client-facing server functions or client queries. Only use service role operations in trusted admin contexts.
