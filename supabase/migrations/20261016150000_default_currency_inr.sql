-- Migration: Change default currency from USD to INR for new profiles
-- Existing profiles are left untouched

ALTER TABLE public.profiles
  ALTER COLUMN currency SET DEFAULT 'INR';
