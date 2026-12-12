-- Finance forms retain signed values with five fractional digits and separate
-- the priced quantity in a receipt from its physical stock quantity.
BEGIN;

DROP VIEW IF EXISTS public.weekly_summary_view;
DROP VIEW IF EXISTS public.monthly_summary_view;
DROP VIEW IF EXISTS public.daily_metrics_summary;
DROP VIEW IF EXISTS public.project_financials_view;
DROP VIEW IF EXISTS public.account_balances_view;

ALTER TABLE public.accounts ALTER COLUMN balance TYPE numeric(17,5);
ALTER TABLE public.transactions
  ALTER COLUMN amount TYPE numeric(17,5),
  ALTER COLUMN target_amount TYPE numeric(17,5),
  DROP CONSTRAINT IF EXISTS transactions_tx_type_check;
ALTER TABLE public.transactions ADD CONSTRAINT transactions_tx_type_check
  CHECK (tx_type IN ('income','expense','transfer','currency_exchange','adjustment'));

-- The generated total depends on unit_price, so rebuild it without deleting lines.
ALTER TABLE public.receipt_items DROP COLUMN line_total;
ALTER TABLE public.receipt_items
  ALTER COLUMN unit_price TYPE numeric(18,8),
  ADD COLUMN IF NOT EXISTS stock_quantity numeric(13,3) CHECK (stock_quantity > 0),
  ADD COLUMN IF NOT EXISTS stock_unit text;
ALTER TABLE public.receipt_items ADD COLUMN line_total numeric(12,2)
  GENERATED ALWAYS AS (quantity * unit_price) STORED;

CREATE TABLE IF NOT EXISTS public.expense_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  is_deleted boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX IF NOT EXISTS expense_categories_owner_active_name
  ON public.expense_categories (user_id, lower(trim(name))) WHERE NOT is_deleted;
CREATE INDEX IF NOT EXISTS idx_expense_categories_sync
  ON public.expense_categories (user_id, updated_at);
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS owner_all ON public.expense_categories;
CREATE POLICY owner_all ON public.expense_categories
  FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
REVOKE ALL ON public.expense_categories FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.expense_categories TO authenticated;
DROP TRIGGER IF EXISTS trg_updated_at ON public.expense_categories;
CREATE TRIGGER trg_updated_at BEFORE UPDATE ON public.expense_categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Recreate the original protected views after widening the underlying values.
CREATE OR REPLACE VIEW public.project_financials_view WITH (security_invoker = true) AS
SELECT
  user_id,
  project_id,
  COALESCE(SUM(CASE WHEN tx_type = 'expense' THEN amount ELSE 0 END), 0) AS actual_expenses,
  COALESCE(SUM(CASE WHEN tx_type = 'income' THEN amount ELSE 0 END), 0) AS actual_income
FROM public.transactions
WHERE is_deleted = false AND project_id IS NOT NULL
GROUP BY user_id, project_id;

CREATE OR REPLACE VIEW public.account_balances_view WITH (security_invoker = true) AS
SELECT
  id,
  user_id,
  name,
  currency,
  balance,
  fx_rate_to_rub,
  ROUND(balance * fx_rate_to_rub, 2) AS balance_rub,
  sort_order,
  is_archived
FROM public.accounts
WHERE is_deleted = false;

CREATE OR REPLACE VIEW public.daily_metrics_summary WITH (security_invoker = true) AS
SELECT
  b.user_id,
  b.log_date,
  b.sleep_hours,
  b.steps,
  b.pulse_avg,
  b.weight_kg,
  b.calories_burned,
  (SELECT ROUND(AVG(m.mood_score), 2) FROM public.mood_logs m WHERE m.user_id = b.user_id AND m.logged_at::DATE = b.log_date AND m.is_deleted = false) AS mood_avg,
  (SELECT ROUND(AVG(m.energy_score), 2) FROM public.mood_logs m WHERE m.user_id = b.user_id AND m.logged_at::DATE = b.log_date AND m.is_deleted = false) AS energy_avg,
  (SELECT ROUND(AVG(m.stress_score), 2) FROM public.mood_logs m WHERE m.user_id = b.user_id AND m.logged_at::DATE = b.log_date AND m.is_deleted = false) AS stress_avg,
  (SELECT ROUND(AVG(m.anxiety_score), 2) FROM public.mood_logs m WHERE m.user_id = b.user_id AND m.logged_at::DATE = b.log_date AND m.is_deleted = false) AS anxiety_avg,
  (SELECT COUNT(*) FROM public.task t WHERE t.user_id = b.user_id AND t.completed_date = b.log_date AND t.status = 'ВЫПОЛНЕНО' AND t.is_deleted = false) AS tasks_completed,
  (SELECT ROUND(COALESCE(SUM(at.duration_sec), 0)::NUMERIC / 3600.0, 2) FROM public.accounting_time at WHERE at.user_id = b.user_id AND at.started_at::DATE = b.log_date AND at.is_deleted = false) AS tracked_hours,
  (SELECT COALESCE(SUM(fd.calories), 0) FROM public.food_diary fd WHERE fd.user_id = b.user_id AND fd.eaten_at::DATE = b.log_date AND fd.is_deleted = false) AS calories_intake,
  (SELECT COALESCE(SUM(tx.amount), 0) FROM public.transactions tx WHERE tx.user_id = b.user_id AND tx.occurred_at::DATE = b.log_date AND tx.tx_type = 'expense' AND tx.is_deleted = false) AS daily_expenses,
  w.temp_avg_c,
  w.pressure_mmhg,
  w.humidity_pct,
  w.daylight_hours
FROM public.daily_biometrics b
LEFT JOIN public.weather_daily w ON w.weather_date = b.log_date
WHERE b.is_deleted = false;

CREATE OR REPLACE VIEW public.weekly_summary_view WITH (security_invoker = true) AS
SELECT
  user_id,
  DATE_TRUNC('week', log_date)::DATE AS week_start,
  ROUND(AVG(sleep_hours), 2) AS avg_sleep_hours,
  ROUND(AVG(steps), 0) AS avg_steps,
  ROUND(AVG(mood_avg), 2) AS avg_mood,
  SUM(tasks_completed) AS total_tasks_completed,
  ROUND(SUM(tracked_hours), 2) AS total_tracked_hours,
  ROUND(SUM(daily_expenses), 2) AS total_expenses
FROM public.daily_metrics_summary
GROUP BY user_id, DATE_TRUNC('week', log_date);

CREATE OR REPLACE VIEW public.monthly_summary_view WITH (security_invoker = true) AS
SELECT
  user_id,
  DATE_TRUNC('month', log_date)::DATE AS month_start,
  ROUND(AVG(sleep_hours), 2) AS avg_sleep_hours,
  ROUND(AVG(steps), 0) AS avg_steps,
  ROUND(AVG(mood_avg), 2) AS avg_mood,
  SUM(tasks_completed) AS total_tasks_completed,
  ROUND(SUM(tracked_hours), 2) AS total_tracked_hours,
  ROUND(SUM(daily_expenses), 2) AS total_expenses
FROM public.daily_metrics_summary
GROUP BY user_id, DATE_TRUNC('month', log_date);

REVOKE ALL ON public.project_financials_view, public.account_balances_view,
  public.daily_metrics_summary, public.weekly_summary_view, public.monthly_summary_view FROM anon, PUBLIC;
GRANT SELECT ON public.project_financials_view, public.account_balances_view,
  public.daily_metrics_summary, public.weekly_summary_view, public.monthly_summary_view TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
