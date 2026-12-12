-- One synchronized budget per user and calendar month. Line items are edited
-- and saved together so a budget never syncs with only part of its plan.
CREATE TABLE IF NOT EXISTS public.monthly_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  period_month date NOT NULL CHECK (EXTRACT(DAY FROM period_month) = 1),
  currency text NOT NULL DEFAULT 'RUB' CHECK (currency = 'RUB'),
  items jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items) = 'array'),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  is_deleted boolean NOT NULL DEFAULT false,
  UNIQUE (user_id, period_month)
);

ALTER TABLE public.monthly_budgets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.monthly_budgets FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.monthly_budgets TO authenticated;

DROP POLICY IF EXISTS owner_all ON public.monthly_budgets;
CREATE POLICY owner_all ON public.monthly_budgets
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trg_updated_at ON public.monthly_budgets;
CREATE TRIGGER trg_updated_at BEFORE UPDATE ON public.monthly_budgets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
