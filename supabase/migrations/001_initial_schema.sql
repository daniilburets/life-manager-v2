-- ============================================================================
-- Менеджер управления жизнью 2.0 (MVP) — Полная схема БД Supabase (PostgreSQL)
-- Соответствует § 5 Технического задания
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Единая триггерная функция автообновления updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ----------------------------------------------------------------------------
-- 1. Сферы жизни (sphere_of_life)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sphere_of_life (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  name TEXT NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT false,
  color_hex TEXT DEFAULT '#333333',
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

-- ----------------------------------------------------------------------------
-- 2. Проекты и микросферы (projects)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  name TEXT NOT NULL,
  entity_kind TEXT NOT NULL DEFAULT 'project' CHECK (entity_kind IN ('project', 'microsphere')),
  sphere_id UUID NOT NULL REFERENCES public.sphere_of_life(id),
  parent_id UUID REFERENCES public.projects(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('idea', 'active', 'on_hold', 'completed', 'cancelled', 'archived')),
  cancel_reason TEXT,
  start_date DATE,
  deadline_date DATE,
  color_hex TEXT DEFAULT '#222222',
  planned_budget_money NUMERIC(12,2),
  planned_budget_hours NUMERIC(8,2),
  decay_threshold_days INT NOT NULL DEFAULT 30,
  reward_xp NUMERIC(10,2) DEFAULT 0,
  reward_sapphires NUMERIC(10,2) DEFAULT 0,
  virtual_reward_title TEXT,
  virtual_reward_image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

-- ----------------------------------------------------------------------------
-- 3. Вехи проектов (project_milestones)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  deadline_date DATE,
  is_completed BOOLEAN NOT NULL DEFAULT false,
  completed_at TIMESTAMPTZ,
  reward_xp NUMERIC(10,2) DEFAULT 0,
  reward_sapphires NUMERIC(10,2) DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

-- ----------------------------------------------------------------------------
-- 4. Журнал событий проектов (project_changelog)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_changelog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  event_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  description TEXT NOT NULL,
  meta JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

-- ----------------------------------------------------------------------------
-- 5. Задачи (task)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ЗАПЛАНИРОВАННО' CHECK (status IN (
    'ЗАПЛАНИРОВАННО',
    'ЗАПЛАНИРОВАННО (долгосрочное)',
    'В ПРОЦЕССЕ',
    'ВЫПОЛНЕНО',
    'ЧАСТИЧНО ВЫПОЛНЕНО',
    'НЕ ВЫПОЛНЕНО',
    'КОГДА-НИБУДЬ',
    'НЕ АКТУАЛЬНО'
  )),
  sphere_id UUID REFERENCES public.sphere_of_life(id),
  project_id UUID REFERENCES public.projects(id),
  milestone_id UUID REFERENCES public.project_milestones(id),
  planned_date DATE,
  deadline_date DATE,
  completed_date DATE,
  priority TEXT NOT NULL DEFAULT 'P3' CHECK (priority IN ('P1', 'P2', 'P3', 'P4', 'P5')),
  start_time TIME,
  end_time TIME,
  google_event_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

-- ----------------------------------------------------------------------------
-- 6. Трекинг времени (accounting_time)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounting_time (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  description TEXT NOT NULL DEFAULT '',
  sphere_id UUID NOT NULL REFERENCES public.sphere_of_life(id),
  project_id UUID REFERENCES public.projects(id),
  task_id UUID REFERENCES public.task(id),
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  duration_sec INT GENERATED ALWAYS AS (
    CASE WHEN ended_at IS NOT NULL THEN EXTRACT(EPOCH FROM (ended_at - started_at))::INT ELSE NULL END
  ) STORED,
  tags TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_timer_per_user
  ON public.accounting_time (user_id)
  WHERE ended_at IS NULL AND is_deleted = false;

-- ----------------------------------------------------------------------------
-- 7–12. Биометрия, привычки, вещества и стрики
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.daily_biometrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  log_date DATE NOT NULL,
  sleep_start TIMESTAMPTZ,
  sleep_end TIMESTAMPTZ,
  sleep_hours NUMERIC(4,2),
  sleep_quality_label TEXT,
  nightmares_score SMALLINT DEFAULT 0,
  awake_hours NUMERIC(4,2),
  steps INT DEFAULT 0,
  pulse_min SMALLINT,
  pulse_max SMALLINT,
  pulse_avg SMALLINT,
  weight_kg NUMERIC(5,2),
  calories_burned INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (user_id, log_date)
);

CREATE TABLE IF NOT EXISTS public.daily_habits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  name TEXT NOT NULL,
  sphere_id UUID REFERENCES public.sphere_of_life(id),
  habit_type TEXT NOT NULL DEFAULT 'boolean' CHECK (habit_type IN ('boolean', 'numeric')),
  target_value NUMERIC(10,2),
  unit TEXT,
  schedule JSONB DEFAULT '{}'::jsonb,
  time_of_day TEXT DEFAULT 'any',
  points_weight NUMERIC(6,2) DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.daily_habit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  habit_id UUID NOT NULL REFERENCES public.daily_habits(id) ON DELETE CASCADE,
  log_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('done', 'skipped', 'failed')),
  value NUMERIC(10,2),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (user_id, habit_id, log_date)
);

CREATE TABLE IF NOT EXISTS public.intake_directory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('medication', 'vitamin', 'supplement', 'alcohol', 'nicotine', 'other')),
  default_unit TEXT NOT NULL DEFAULT 'мг',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.daily_intake_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  logged_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  intake_id UUID NOT NULL REFERENCES public.intake_directory(id),
  dosage NUMERIC(10,3) NOT NULL,
  unit TEXT NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.abstinence_streaks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  title TEXT NOT NULL,
  streak_type TEXT NOT NULL DEFAULT 'abstinence' CHECK (streak_type IN ('abstinence', 'countdown')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  target_date DATE,
  last_relapse_at TIMESTAMPTZ,
  relapse_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  reward_days_step INT,
  reward_metric_code TEXT,
  reward_amount NUMERIC(10,2),
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

-- ----------------------------------------------------------------------------
-- 13–14. Питание и справочник продуктов
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_directory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  name TEXT NOT NULL,
  category TEXT,
  calories NUMERIC(7,2) NOT NULL DEFAULT 0,
  protein NUMERIC(6,2) DEFAULT 0,
  fat NUMERIC(6,2) DEFAULT 0,
  carbs NUMERIC(6,2) DEFAULT 0,
  sugar NUMERIC(6,2) DEFAULT 0,
  fiber NUMERIC(6,2) DEFAULT 0,
  saturated_fat NUMERIC(6,2) DEFAULT 0,
  unsaturated_fat NUMERIC(6,2) DEFAULT 0,
  caffeine_mg NUMERIC(7,2) DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.food_diary (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  eaten_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  meal_type TEXT NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack', 'drink')),
  product_id UUID NOT NULL REFERENCES public.product_directory(id),
  weight_g NUMERIC(8,2) NOT NULL,
  calories NUMERIC(8,2),
  protein NUMERIC(7,2),
  fat NUMERIC(7,2),
  carbs NUMERIC(7,2),
  sugar NUMERIC(7,2),
  fiber NUMERIC(7,2),
  saturated_fat NUMERIC(7,2),
  unsaturated_fat NUMERIC(7,2),
  caffeine_mg NUMERIC(7,2),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

-- ----------------------------------------------------------------------------
-- 15–23. Места хранения, Финансы, Чеки, Запасы, Инвентарь, Wish-лист
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.storage_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  name TEXT NOT NULL,
  parent_id UUID REFERENCES public.storage_locations(id),
  location_type TEXT NOT NULL CHECK (location_type IN ('apartment', 'room', 'furniture', 'shelf', 'box')),
  is_portable BOOLEAN NOT NULL DEFAULT false,
  box_code TEXT,
  unpack_priority SMALLINT CHECK (unpack_priority BETWEEN 1 AND 3),
  is_fragile_container BOOLEAN NOT NULL DEFAULT false,
  dimensions TEXT,
  icon_or_photo TEXT,
  color_hex TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'RUB' CHECK (currency IN ('RUB', 'USD', 'EUR', 'KZT')),
  balance NUMERIC(14,2) NOT NULL DEFAULT 0,
  fx_rate_to_rub NUMERIC(12,6) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  purchased_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  store_name TEXT NOT NULL,
  total_amount NUMERIC(12,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'RUB',
  account_id UUID NOT NULL REFERENCES public.accounts(id),
  status TEXT NOT NULL DEFAULT 'distributed' CHECK (status IN ('draft', 'distributed')),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.food_stock (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  product_id UUID NOT NULL REFERENCES public.product_directory(id),
  quantity NUMERIC(10,2) NOT NULL,
  unit TEXT NOT NULL DEFAULT 'г',
  location_id UUID REFERENCES public.storage_locations(id),
  purchased_date DATE,
  expiration_date DATE,
  min_threshold NUMERIC(10,2) DEFAULT 0,
  receipt_id UUID REFERENCES public.receipts(id),
  status TEXT NOT NULL DEFAULT 'in_stock' CHECK (status IN ('in_stock', 'opened', 'finished', 'discarded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  name TEXT NOT NULL,
  quantity NUMERIC(10,2) NOT NULL DEFAULT 1,
  unit TEXT DEFAULT 'шт',
  location_id UUID REFERENCES public.storage_locations(id),
  usage_frequency TEXT,
  importance_level SMALLINT,
  category TEXT,
  color TEXT,
  purchase_price NUMERIC(12,2),
  purchase_date DATE,
  lifespan_months INT,
  dimensions TEXT,
  specs_description TEXT,
  last_maintenance_date DATE,
  maintenance_interval_days INT,
  sphere_id UUID REFERENCES public.sphere_of_life(id),
  project_id UUID REFERENCES public.projects(id),
  status TEXT NOT NULL DEFAULT 'in_use' CHECK (status IN (
    'in_use', 'in_storage', 'packed', 'in_transit', 'unpacked', 'lent_out', 'in_repair', 'to_sell', 'discarded'
  )),
  is_consumable BOOLEAN NOT NULL DEFAULT false,
  min_stock_threshold NUMERIC(10,2) DEFAULT 0,
  model TEXT,
  weight_kg NUMERIC(8,3),
  lent_to TEXT,
  photo_url TEXT,
  receipt_id UUID REFERENCES public.receipts(id),
  warranty_until DATE,
  tags TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.wishlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'want' CHECK (status IN ('want', 'planned', 'later', 'bought', 'gifted', 'rejected')),
  score_want SMALLINT NOT NULL DEFAULT 5 CHECK (score_want BETWEEN 1 AND 10),
  score_need SMALLINT NOT NULL DEFAULT 5 CHECK (score_need BETWEEN 1 AND 10),
  score_urgent SMALLINT NOT NULL DEFAULT 5 CHECK (score_urgent BETWEEN 1 AND 10),
  priority_score NUMERIC(4,2) GENERATED ALWAYS AS (0.25 * score_want + 0.45 * score_need + 0.30 * score_urgent) STORED,
  planned_budget NUMERIC(12,2),
  actual_price NUMERIC(12,2),
  sapphire_price NUMERIC(10,2) DEFAULT 0,
  shop_url TEXT,
  sphere_id UUID REFERENCES public.sphere_of_life(id),
  project_id UUID REFERENCES public.projects(id),
  comment TEXT,
  image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  title TEXT NOT NULL,
  tx_type TEXT NOT NULL CHECK (tx_type IN ('income', 'expense', 'transfer', 'currency_exchange')),
  amount NUMERIC(14,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'RUB',
  target_amount NUMERIC(14,2),
  from_account_id UUID REFERENCES public.accounts(id),
  to_account_id UUID REFERENCES public.accounts(id),
  category TEXT,
  sphere_id UUID REFERENCES public.sphere_of_life(id),
  project_id UUID REFERENCES public.projects(id),
  receipt_id UUID REFERENCES public.receipts(id),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.receipt_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  receipt_id UUID NOT NULL REFERENCES public.receipts(id) ON DELETE CASCADE,
  item_name TEXT NOT NULL,
  quantity NUMERIC(10,3) NOT NULL DEFAULT 1,
  unit TEXT DEFAULT 'шт',
  unit_price NUMERIC(12,2) NOT NULL,
  line_total NUMERIC(12,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
  category TEXT,
  target_module TEXT NOT NULL DEFAULT 'none' CHECK (target_module IN ('none', 'food_stock', 'consumable', 'inventory', 'wishlist')),
  product_id UUID REFERENCES public.product_directory(id),
  inventory_item_id UUID REFERENCES public.inventory_items(id),
  wishlist_item_id UUID REFERENCES public.wishlist(id),
  expiration_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.salary_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  period_month DATE NOT NULL,
  base_salary NUMERIC(12,2) DEFAULT 0,
  ndfl_tax NUMERIC(12,2) DEFAULT 0,
  advance_payment NUMERIC(12,2) DEFAULT 0,
  bonuses NUMERIC(12,2) DEFAULT 0,
  vacation_pay NUMERIC(12,2) DEFAULT 0,
  other_adjustments NUMERIC(12,2) DEFAULT 0,
  net_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (user_id, period_month)
);

-- ----------------------------------------------------------------------------
-- 24–27. Чтение и Настроение
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.books (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  title TEXT NOT NULL,
  author TEXT,
  publish_year SMALLINT,
  genre TEXT,
  format TEXT NOT NULL DEFAULT 'paper' CHECK (format IN ('paper', 'ebook_phone', 'ebook_tablet', 'audio')),
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'reading', 'completed', 'dropped')),
  total_units INT NOT NULL DEFAULT 0,
  started_date DATE,
  finished_date DATE,
  rating_utility SMALLINT CHECK (rating_utility BETWEEN 1 AND 10),
  rating_uniqueness SMALLINT CHECK (rating_uniqueness BETWEEN 1 AND 10),
  rating_interest SMALLINT CHECK (rating_interest BETWEEN 1 AND 10),
  sphere_id UUID REFERENCES public.sphere_of_life(id),
  notes_url TEXT,
  cover_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.reading_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  book_id UUID NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
  session_date DATE NOT NULL DEFAULT CURRENT_DATE,
  units_read INT NOT NULL,
  location TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.reading_goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  period_type TEXT NOT NULL CHECK (period_type IN ('month', 'year')),
  period_start DATE NOT NULL,
  target_units INT NOT NULL DEFAULT 0,
  target_books INT DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.mood_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  logged_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  day_slot TEXT NOT NULL DEFAULT 'other' CHECK (day_slot IN ('morning', 'afternoon', 'evening', 'other')),
  mood_score SMALLINT NOT NULL CHECK (mood_score BETWEEN 1 AND 7),
  energy_score SMALLINT CHECK (energy_score BETWEEN 1 AND 7),
  anxiety_score SMALLINT CHECK (anxiety_score BETWEEN 1 AND 7),
  stress_score SMALLINT CHECK (stress_score BETWEEN 1 AND 7),
  tags TEXT[] NOT NULL DEFAULT '{}',
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

-- ----------------------------------------------------------------------------
-- 28. Геймификация (game_metrics, game_rules, game_ledger)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.game_metrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  code TEXT NOT NULL,
  display_name TEXT NOT NULL,
  current_value NUMERIC(14,2) NOT NULL DEFAULT 0,
  min_value NUMERIC(14,2),
  max_value NUMERIC(14,2),
  is_active_mvp BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (user_id, code)
);

CREATE TABLE IF NOT EXISTS public.game_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  act_name TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  act_kind TEXT NOT NULL DEFAULT 'positive' CHECK (act_kind IN ('positive', 'negative', 'neutral')),
  target_metric_code TEXT NOT NULL,
  delta_amount NUMERIC(10,3) NOT NULL,
  unit_label TEXT,
  condition_config JSONB DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.game_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid(),
  metric_code TEXT NOT NULL,
  rule_id UUID REFERENCES public.game_rules(id),
  delta NUMERIC(12,3) NOT NULL,
  source_table TEXT,
  source_id UUID,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_deleted BOOLEAN NOT NULL DEFAULT false
);

-- ----------------------------------------------------------------------------
-- 29. Погода (weather_daily)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.weather_daily (
  weather_date DATE PRIMARY KEY,
  temp_avg_c NUMERIC(5,2),
  pressure_mmhg NUMERIC(6,2),
  humidity_pct NUMERIC(5,2),
  wind_speed_ms NUMERIC(5,2),
  cloud_cover_pct NUMERIC(5,2),
  precipitation_mm NUMERIC(6,2),
  sunrise TIMESTAMPTZ,
  sunset TIMESTAMPTZ,
  daylight_hours NUMERIC(4,2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- Автоматическое включение RLS, триггеров updated_at и индексов синхронизации
-- ============================================================================
DO $$
DECLARE
  tbl TEXT;
  user_tables TEXT[] := ARRAY[
    'sphere_of_life', 'projects', 'project_milestones', 'project_changelog',
    'task', 'accounting_time', 'daily_biometrics', 'daily_habits',
    'daily_habit_logs', 'intake_directory', 'daily_intake_logs',
    'abstinence_streaks', 'product_directory', 'food_diary',
    'storage_locations', 'accounts', 'receipts', 'food_stock',
    'inventory_items', 'wishlist', 'transactions', 'receipt_items',
    'salary_logs', 'books', 'reading_sessions', 'reading_goals',
    'mood_logs', 'game_metrics', 'game_rules', 'game_ledger'
  ];
BEGIN
  FOREACH tbl IN ARRAY user_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS owner_all ON public.%I;', tbl);
    EXECUTE format(
      'CREATE POLICY owner_all ON public.%I FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);',
      tbl
    );
    EXECUTE format('DROP TRIGGER IF EXISTS trg_updated_at ON public.%I;', tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      tbl
    );
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS idx_%I_sync ON public.%I (user_id, updated_at);',
      tbl, tbl
    );
  END LOOP;
END $$;

ALTER TABLE public.weather_daily ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS auth_read_weather ON public.weather_daily;
CREATE POLICY auth_read_weather ON public.weather_daily
  FOR SELECT USING (auth.role() = 'authenticated');

-- Включаем Realtime для синхронизации активного таймера между устройствами
ALTER PUBLICATION supabase_realtime ADD TABLE public.accounting_time;

-- ============================================================================
-- SQL-представления (Views) по § 5.3
-- ============================================================================

CREATE OR REPLACE VIEW public.task_time_summary_view AS
SELECT
  user_id,
  task_id,
  project_id,
  ROUND(COALESCE(SUM(duration_sec), 0)::NUMERIC / 3600.0, 2) AS total_hours
FROM public.accounting_time
WHERE is_deleted = false AND duration_sec IS NOT NULL
GROUP BY user_id, task_id, project_id;

CREATE OR REPLACE VIEW public.project_financials_view AS
SELECT
  user_id,
  project_id,
  COALESCE(SUM(CASE WHEN tx_type = 'expense' THEN amount ELSE 0 END), 0) AS actual_expenses,
  COALESCE(SUM(CASE WHEN tx_type = 'income' THEN amount ELSE 0 END), 0) AS actual_income
FROM public.transactions
WHERE is_deleted = false AND project_id IS NOT NULL
GROUP BY user_id, project_id;

CREATE OR REPLACE VIEW public.account_balances_view AS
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

CREATE OR REPLACE VIEW public.daily_metrics_summary AS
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

CREATE OR REPLACE VIEW public.weekly_summary_view AS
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

CREATE OR REPLACE VIEW public.monthly_summary_view AS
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

-- ============================================================================
-- Идемпотентная функция первичной инициализации данных пользователя
-- (14 сфер, 17 счетов, 5 активных метрик MVP и стартовые правила)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.seed_initial_user_data()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid UUID := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- 1. Сферы жизни (12 основных + 2 системные)
  IF NOT EXISTS (SELECT 1 FROM public.sphere_of_life WHERE user_id = uid) THEN
    INSERT INTO public.sphere_of_life (user_id, name, is_system, color_hex, sort_order) VALUES
      (uid, 'Работа Виварий СПБГУ', false, '#1f2937', 1),
      (uid, 'Учеба и наука', false, '#374151', 2),
      (uid, 'Здоровье и спорт', false, '#4b5563', 3),
      (uid, 'Финансы', false, '#111827', 4),
      (uid, 'Быт и порядок', false, '#6b7280', 5),
      (uid, 'Личное развитие и чтение', false, '#3f3f46', 6),
      (uid, 'Проекты и творчество', false, '#27272a', 7),
      (uid, 'Отношения и семья', false, '#52525b', 8),
      (uid, 'Социальная жизнь', false, '#71717a', 9),
      (uid, 'Отдых и хобби', false, '#57534e', 10),
      (uid, 'Психология и рефлексия', false, '#44403c', 11),
      (uid, 'Организация и планирование', false, '#18181b', 12),
      (uid, 'Просто жизнь', true, '#9ca3af', 13),
      (uid, 'Прокрастинация', true, '#d1d5db', 14);
  END IF;

  -- 2. Все 17 финансовых счетов из § 3.10
  IF NOT EXISTS (SELECT 1 FROM public.accounts WHERE user_id = uid) THEN
    INSERT INTO public.accounts (user_id, name, currency, balance, fx_rate_to_rub, sort_order) VALUES
      (uid, 'Инвесткопилка (Т-БАНК)', 'RUB', 0, 1, 1),
      (uid, 'НА ХРАНЕНИЕ', 'RUB', 0, 1, 2),
      (uid, 'Накоп. Счет (сбер)', 'RUB', 0, 1, 3),
      (uid, 'Накоп. Счет (Т-банк)', 'RUB', 0, 1, 4),
      (uid, 'Основные финансы', 'RUB', 0, 1, 5),
      (uid, 'Подорожник', 'RUB', 0, 1, 6),
      (uid, 'РЕЗЕРВНЫЙ СЧЁТ', 'RUB', 0, 1, 7),
      (uid, 'Счет -- МТС', 'RUB', 0, 1, 8),
      (uid, 'ФОНД ОБЯЗАТЕЛЬНЫЙ РАСХОДОВ', 'RUB', 0, 1, 9),
      (uid, 'OZON-карта', 'RUB', 0, 1, 10),
      (uid, '₽ НАЛИЧКА', 'RUB', 0, 1, 11),
      (uid, '$ НАЛИЧКА', 'USD', 0, 95, 12),
      (uid, '€ НАЛИЧКА', 'EUR', 0, 103, 13),
      (uid, 'Freedom Finance $', 'USD', 0, 95, 14),
      (uid, 'Freedom Finance €', 'EUR', 0, 103, 15),
      (uid, 'Freedom Finance ₸', 'KZT', 0, 0.2, 16),
      (uid, 'Freedom Finance ₽', 'RUB', 0, 1, 17);
  END IF;

  -- 3. 5 активных игровых метрик MVP (§ 2.2)
  IF NOT EXISTS (SELECT 1 FROM public.game_metrics WHERE user_id = uid) THEN
    INSERT INTO public.game_metrics (user_id, code, display_name, current_value, min_value, max_value, is_active_mvp) VALUES
      (uid, 'xp', 'Опыт', 0, 0, NULL, true),
      (uid, 'sapphires', 'Сапфиры', 0, 0, NULL, true),
      (uid, 'money', 'Деньги', 0, NULL, NULL, true),
      (uid, 'physical_health', 'Физ. здоровье', 100, 0, 100, true),
      (uid, 'mental_health', 'Псих. здоровье', 100, 0, 100, true);
  END IF;

  -- 4. Базовые правила начисления (§ 2.3)
  IF NOT EXISTS (SELECT 1 FROM public.game_rules WHERE user_id = uid) THEN
    INSERT INTO public.game_rules (user_id, act_name, entity_type, act_kind, target_metric_code, delta_amount, unit_label, is_active) VALUES
      (uid, 'Время на сферу «Работа Виварий СПБГУ»', 'time', 'positive', 'xp', 10, '1 час', true),
      (uid, 'Время на сферу «Работа Виварий СПБГУ»', 'time', 'negative', 'mental_health', -0.5, '1 час', true),
      (uid, 'Сон 8–9 часов за сутки', 'biometrics', 'positive', 'physical_health', 1, 'сутки', true),
      (uid, 'Сон 8–9 часов за сутки', 'biometrics', 'positive', 'mental_health', 1, 'сутки', true),
      (uid, 'Сон < 8 или > 9 часов за сутки', 'biometrics', 'negative', 'physical_health', -1, 'сутки', true),
      (uid, 'Сон < 8 или > 9 часов за сутки', 'biometrics', 'negative', 'mental_health', -1, 'сутки', true),
      (uid, 'Шаги (за 1000 шагов)', 'biometrics', 'positive', 'physical_health', 0.1, '1000 шагов', true),
      (uid, 'Шаги (за 1000 шагов)', 'biometrics', 'positive', 'mental_health', 0.1, '1000 шагов', true);
  END IF;
END;
$$;
