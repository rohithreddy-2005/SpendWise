-- ====================================================================
-- Phase 2A follow-up: Lock down excess default privileges on read-only views
-- Supabase default privileges grant INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER
-- on newly created views to `authenticated`. Restrict both security_invoker views
-- strictly to SELECT for `authenticated` and none for PUBLIC/anon.
-- ====================================================================

REVOKE ALL ON TABLE public.account_balances FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.ledger_monthly_summary FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.account_balances TO authenticated;
GRANT SELECT ON TABLE public.ledger_monthly_summary TO authenticated;
