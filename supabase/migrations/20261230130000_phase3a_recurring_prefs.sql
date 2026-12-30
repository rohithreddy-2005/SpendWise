ALTER TABLE public.user_preferences
  ALTER COLUMN enabled_modules
  SET DEFAULT jsonb_build_object(
    'accounts', true,
    'budgets', true,
    'reports', true,
    'wishlist', true,
    'insights', true,
    'friends', true,
    'rewards', true,
    'cards', false,
    'loans', false,
    'recurring', false
  );
