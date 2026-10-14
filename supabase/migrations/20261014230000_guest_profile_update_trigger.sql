-- ====================================================================
-- Migration: Guest Profile Update Trigger Guard
-- File: supabase/migrations/20261014230000_guest_profile_update_trigger.sql
-- Description:
--   1. Restores the standard "own profile update" RLS policy (auth.uid() = id).
--   2. Adds a BEFORE UPDATE trigger on public.profiles to block guests from
--      altering their username or setting privacy away from 'private'.
--   3. Updates handle_new_user() with exact candidate logic and privacy = 'private' for guests.
-- ====================================================================

-- 1. Restore standard "own profile update" RLS policy
DROP POLICY IF EXISTS "own profile update" ON public.profiles;
CREATE POLICY "own profile update" ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 2. Add BEFORE UPDATE trigger on public.profiles
CREATE OR REPLACE FUNCTION public.guard_guest_profile_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF COALESCE((auth.jwt()->>'is_anonymous')::boolean, false) THEN
    IF NEW.username IS DISTINCT FROM OLD.username THEN
      RAISE EXCEPTION 'Guests cannot change their username. Please create an account.';
    END IF;
    IF NEW.privacy IS DISTINCT FROM 'private'::public.privacy_mode THEN
      RAISE EXCEPTION 'Guest profiles must remain private. Please create an account.';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS guard_guest_profile_update ON public.profiles;
CREATE TRIGGER guard_guest_profile_update
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_guest_profile_update();

-- 3. handle_new_user: preserve exact candidate loop and default privacy for guests
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  base text;
  candidate text;
  n int := 0;
BEGIN
  base := left(regexp_replace(lower(coalesce(new.raw_user_meta_data->>'username',
            split_part(new.email,'@',1), 'saver')), '[^a-z0-9_]', '', 'g'), 14);
  IF length(base) < 3 THEN base := 'saver'; END IF;
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = candidate) LOOP
    n := n + 1;
    candidate := left(base, 14) || n::text;
  END LOOP;

  INSERT INTO public.profiles (id, display_name, avatar_url, username, privacy)
  VALUES (
    new.id,
    COALESCE(new.raw_user_meta_data->>'display_name', new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1), 'Saver'),
    new.raw_user_meta_data->>'avatar_url',
    candidate,
    CASE WHEN COALESCE(new.is_anonymous, false) THEN 'private'::public.privacy_mode ELSE 'public'::public.privacy_mode END
  ) ON CONFLICT (id) DO NOTHING;

  RETURN new;
END $$;
