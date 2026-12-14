-- ====================================================================
-- Fix race condition in public.handle_new_user() on concurrent signups
-- Concurrent anonymous (or email) signups could compute the same username
-- candidate (`saverN`) and fail with unique_violation on profiles_username_key
-- because ON CONFLICT (id) does not catch username uniqueness conflicts.
-- ====================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
DECLARE
  base text;
  candidate text;
  n int := 0;
  attempts int := 0;
BEGIN
  base := left(regexp_replace(lower(coalesce(new.raw_user_meta_data->>'username',
            split_part(new.email,'@',1), 'saver')), '[^a-z0-9_]', '', 'g'), 14);
  IF length(base) < 3 THEN base := 'saver'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('handle_new_user:' || base, 0));

  candidate := base;
  LOOP
    EXIT WHEN attempts >= 25;
    attempts := attempts + 1;
    WHILE EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = candidate) LOOP
      n := n + 1;
      candidate := left(base, 14) || n::text;
    END LOOP;

    BEGIN
      INSERT INTO public.profiles (id, display_name, avatar_url, username, privacy)
      VALUES (
        new.id,
        COALESCE(new.raw_user_meta_data->>'display_name', new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1), 'Saver'),
        new.raw_user_meta_data->>'avatar_url',
        candidate,
        CASE WHEN COALESCE(new.is_anonymous, false) THEN 'private'::public.privacy_mode ELSE 'public'::public.privacy_mode END
      )
      ON CONFLICT (id) DO NOTHING;
      RETURN new;
    EXCEPTION WHEN unique_violation THEN
      n := n + 1;
      candidate := left(base, 10) || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    END;
  END LOOP;

  INSERT INTO public.profiles (id, display_name, avatar_url, username, privacy)
  VALUES (
    new.id,
    COALESCE(new.raw_user_meta_data->>'display_name', new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1), 'Saver'),
    new.raw_user_meta_data->>'avatar_url',
    left(base, 8) || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
    CASE WHEN COALESCE(new.is_anonymous, false) THEN 'private'::public.privacy_mode ELSE 'public'::public.privacy_mode END
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN new;
END $$;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
