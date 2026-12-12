-- Nullable details leave historical/imported payroll figures intact.
ALTER TABLE public.salary_logs
  ADD COLUMN IF NOT EXISTS calculation_date date,
  ADD COLUMN IF NOT EXISTS semiannual_bonus numeric(12,2),
  ADD COLUMN IF NOT EXISTS annual_bonus numeric(12,2),
  ADD COLUMN IF NOT EXISTS fezp_bonus numeric(12,2),
  ADD COLUMN IF NOT EXISTS payroll_gross numeric(12,2),
  ADD COLUMN IF NOT EXISTS salary_paid numeric(12,2),
  ADD COLUMN IF NOT EXISTS vacation_paid numeric(12,2),
  ADD COLUMN IF NOT EXISTS itbm_cash numeric(12,2),
  ADD COLUMN IF NOT EXISTS main_income numeric(12,2),
  ADD COLUMN IF NOT EXISTS bonus_income numeric(12,2),
  ADD COLUMN IF NOT EXISTS total_days numeric(8,2),
  ADD COLUMN IF NOT EXISTS total_hours numeric(8,2),
  ADD COLUMN IF NOT EXISTS worked_days numeric(8,2),
  ADD COLUMN IF NOT EXISTS worked_hours numeric(8,2),
  ADD COLUMN IF NOT EXISTS leave_days numeric(8,2),
  ADD COLUMN IF NOT EXISTS net_total_is_calculated boolean NOT NULL DEFAULT false;

NOTIFY pgrst, 'reload schema';
