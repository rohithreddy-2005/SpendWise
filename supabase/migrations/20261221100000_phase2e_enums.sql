-- Phase 2E (1/3): Additive enum values only.
-- Must commit before Migration 2 and Migration 3 reference the new labels.

ALTER TYPE public.account_class ADD VALUE IF NOT EXISTS 'receivable';

ALTER TYPE public.account_type ADD VALUE IF NOT EXISTS 'credit_card';
ALTER TYPE public.account_type ADD VALUE IF NOT EXISTS 'loan_payable';
ALTER TYPE public.account_type ADD VALUE IF NOT EXISTS 'loan_receivable';
ALTER TYPE public.account_type ADD VALUE IF NOT EXISTS 'personal_debt';
