-- ====================================================================
-- Phase 2C: User workspace preferences (onboarding, optional lifestyle,
-- and individually toggleable advanced modules).
-- Strictly private owner-only table (separate from social public.profiles).
-- Zero permanent feature locks: defaults enable all existing modules.
-- ====================================================================

CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  onboarding_completed boolean NOT NULL DEFAULT false,
  onboarding_dismissed boolean NOT NULL DEFAULT false,
  lifestyle text CHECK (
    lifestyle IS NULL
    OR lifestyle IN ('student', 'professional', 'freelancer', 'business', 'household', 'other')
  ),
  primary_goals text[] NOT NULL DEFAULT '{}'::text[] CHECK (
    coalesce(array_length(primary_goals, 1), 0) <= 8
  ),
  enabled_modules jsonb NOT NULL DEFAULT jsonb_build_object(
    'accounts', true,
    'budgets', true,
    'reports', true,
    'wishlist', true,
    'insights', true,
    'friends', true,
    'rewards', true
  ) CHECK (jsonb_typeof(enabled_modules) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_preferences FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.user_preferences TO authenticated;

CREATE POLICY user_preferences_select_own
  ON public.user_preferences
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY user_preferences_insert_own
  ON public.user_preferences
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY user_preferences_update_own
  ON public.user_preferences
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP TRIGGER IF EXISTS user_preferences_set_updated_at ON public.user_preferences;
CREATE TRIGGER user_preferences_set_updated_at
  BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();
