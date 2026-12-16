export interface BaseEntity {
  id: string;
  user_id?: string;
  created_at: string;
  updated_at: string;
  is_deleted: boolean;
}

export interface SphereOfLife extends BaseEntity {
  name: string;
  is_system: boolean;
  color_hex: string;
  sort_order: number;
}

export type ProjectEntityKind = 'project' | 'microsphere';
export type ProjectStatus = 'idea' | 'active' | 'on_hold' | 'completed' | 'cancelled' | 'archived';

export interface ProjectReward {
  title: string;
  image_url: string | null;
  xp: number;
  sapphires: number;
  earned_at: string;
  legacy?: boolean;
}

export interface Project extends BaseEntity {
  earned_reward?: ProjectReward | null;
  ideal_result?: string | null;
  smart_description?: string | null;
  project_comments?: string | null;
  name: string;
  entity_kind: ProjectEntityKind;
  sphere_id: string;
  parent_id?: string | null;
  status: ProjectStatus;
  cancel_reason?: string | null;
  start_date?: string | null;
  deadline_date?: string | null;
  color_hex?: string | null;
  planned_budget_money?: number | null;
  planned_budget_hours?: number | null;
  decay_threshold_days: number;
  reward_xp: number;
  reward_sapphires: number;
  virtual_reward_title?: string | null;
  virtual_reward_image_url?: string | null;
}

export interface ProjectMilestone extends BaseEntity {
  project_id: string;
  title: string;
  deadline_date?: string | null;
  is_completed: boolean;
  completed_at?: string | null;
  reward_xp: number;
  reward_sapphires: number;
}

export type TaskStatus =
  | 'ЗАПЛАНИРОВАННО'
  | 'ЗАПЛАНИРОВАННО (долгосрочное)'
  | 'В ПРОЦЕССЕ'
  | 'ВЫПОЛНЕНО'
  | 'ЧАСТИЧНО ВЫПОЛНЕНО'
  | 'НЕ ВЫПОЛНЕНО'
  | 'КОГДА-НИБУДЬ'
  | 'НЕ АКТУАЛЬНО';

export type TaskPriority = 'P1' | 'P2' | 'P3' | 'P4' | 'P5';

export interface Task extends BaseEntity {
  title: string;
  status: TaskStatus;
  sphere_id?: string | null;
  project_id?: string | null;
  milestone_id?: string | null;
  planned_date?: string | null;
  deadline_date?: string | null;
  completed_date?: string | null;
  priority: TaskPriority;
  start_time?: string | null;
  end_time?: string | null;
  google_event_id?: string | null;
}

export interface AccountingTime extends BaseEntity {
  description: string;
  sphere_id: string;
  project_id?: string | null;
  task_id?: string | null;
  started_at: string;
  ended_at?: string | null;
  duration_sec?: number | null;
  tags: string[];
}

export interface DailyBiometrics extends BaseEntity {
  log_date: string;
  sleep_start?: string | null;
  sleep_end?: string | null;
  sleep_hours?: number | null;
  sleep_quality_label?: string | null;
  nightmares_score?: number | null;
  awake_hours?: number | null;
  steps?: number | null;
  pulse_min?: number | null;
  pulse_max?: number | null;
  pulse_avg?: number | null;
  weight_kg?: number | null;
  calories_burned?: number | null;
}

export interface DailyHabit extends BaseEntity {
  consumable_id?: string | null;
  consumable_quantity?: number;
  sort_order?: number | null;
  project_id?: string | null;
  reward_xp?: number;
  reward_sapphires?: number;
  name: string;
  sphere_id?: string | null;
  habit_type: 'boolean' | 'numeric';
  target_value?: number | null;
  unit?: string | null;
  time_of_day?: string | null;
  points_weight: number;
  is_active: boolean;
}

export interface DailyHabitLog extends BaseEntity {
  effect_revision?: number;
  applied_xp?: number;
  applied_sapphires?: number;
  applied_consumable_id?: string | null;
  applied_consumable_quantity?: number;
  habit_id: string;
  log_date: string;
  status: 'done' | 'skipped' | 'failed';
  value?: number | null;
  note?: string | null;
}

export interface AbstinenceStreak extends BaseEntity {
  reward_xp?: number;
  reward_sapphires?: number;
  title: string;
  streak_type: 'abstinence' | 'countdown';
  started_at: string;
  target_date?: string | null;
  last_relapse_at?: string | null;
  relapse_history: string[];
  reward_days_step?: number | null;
  reward_metric_code?: string | null;
  reward_amount?: number | null;
  is_archived: boolean;
}

export interface Account extends BaseEntity {
  name: string;
  currency: 'RUB' | 'USD' | 'EUR' | 'KZT';
  balance: number;
  fx_rate_to_rub: number;
  sort_order: number;
  is_archived: boolean;
}

export interface Transaction extends BaseEntity {
  occurred_at: string;
  title: string;
  tx_type: 'income' | 'expense' | 'transfer' | 'currency_exchange' | 'adjustment';
  amount: number;
  currency: string;
  target_amount?: number | null;
  from_account_id?: string | null;
  to_account_id?: string | null;
  category?: string | null;
  sphere_id?: string | null;
  project_id?: string | null;
  receipt_id?: string | null;
  comment?: string | null;
}

export interface ExpenseCategory extends BaseEntity { name: string; }

export interface MonthlyBudget extends BaseEntity {
  period_month: string;
  currency: string;
  items: Array<{id:string; label:string; kind:'income'|'expense'; amount:string; category?:string|null; paymentDate?:string|null; isPaid?:boolean}>;
  notes?:string|null;
}

export interface Receipt extends BaseEntity {
  purchased_at: string;
  store_name: string;
  total_amount: number;
  currency: string;
  account_id: string;
  status: 'draft' | 'distributed';
  comment?: string | null;
}

export interface ReceiptItem extends BaseEntity {
  receipt_id: string;
  item_name: string;
  quantity: number;
  unit: string;
  unit_price: number;
  stock_quantity?: number | null;
  stock_unit?: string | null;
  category?: string | null;
  target_module: 'none' | 'food_stock' | 'consumable' | 'inventory' | 'wishlist';
  product_id?: string | null;
  inventory_item_id?: string | null;
  wishlist_item_id?: string | null;
  expiration_date?: string | null;
}

export interface SalaryLog extends BaseEntity {
  calculation_date?: string | null;
  semiannual_bonus?: number | null;
  annual_bonus?: number | null;
  fezp_bonus?: number | null;
  payroll_gross?: number | null;
  salary_paid?: number | null;
  vacation_paid?: number | null;
  itbm_cash?: number | null;
  main_income?: number | null;
  bonus_income?: number | null;
  total_days?: number | null;
  total_hours?: number | null;
  worked_days?: number | null;
  worked_hours?: number | null;
  leave_days?: number | null;
  period_month: string;
  base_salary: number;
  ndfl_tax: number;
  advance_payment: number;
  bonuses: number;
  vacation_pay: number;
  other_adjustments: number;
  net_total: number;
  net_total_is_calculated?: boolean | null;
  note?: string | null;
}

export interface ProductDirectory extends BaseEntity {
  icon?: string | null;
  photo_url?: string | null;
  name: string;
  category?: string | null;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  sugar: number;
  fiber: number;
  saturated_fat: number;
  unsaturated_fat: number;
  caffeine_mg: number;
}

export interface FoodDiary extends BaseEntity {
  eaten_at: string;
  meal_type: 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'drink';
  product_id: string;
  weight_g: number;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  sugar: number;
  fiber: number;
  saturated_fat: number;
  unsaturated_fat: number;
  caffeine_mg: number;
  note?: string | null;
}

export interface FoodStock extends BaseEntity {
  product_id: string;
  quantity: number;
  unit: string;
  location_id?: string | null;
  purchased_date?: string | null;
  expiration_date?: string | null;
  min_threshold: number;
  receipt_id?: string | null;
  status: 'in_stock' | 'opened' | 'finished' | 'discarded';
}

export interface InventoryCategory extends BaseEntity { name:string; }
export interface IntakeDirectory extends BaseEntity { name:string; category:'medication'|'vitamin'|'supplement'|'alcohol'|'nicotine'|'other'; default_unit:string; }
export interface DailyIntakeLog extends BaseEntity { logged_at:string; intake_id:string; dosage:number; unit:string; note?:string|null; }
export interface StorageLocation extends BaseEntity {
  dimensions?:string|null;
  icon_or_photo?:string|null;
  color_hex?:string|null;
  name: string;
  parent_id?: string | null;
  location_type: 'apartment' | 'room' | 'furniture' | 'shelf' | 'box';
  is_portable: boolean;
  box_code?: string | null;
  unpack_priority?: number | null;
  is_fragile_container: boolean;
  notes?: string | null;
}

export interface InventoryItem extends BaseEntity {
  icon?: string | null;
  expiration_date?:string|null;
  name: string;
  quantity: number;
  unit: string;
  location_id?: string | null;
  category?: string | null;
  purchase_price?: number | null;
  purchase_date?: string | null;
  last_maintenance_date?: string | null;
  maintenance_interval_days?: number | null;
  sphere_id?: string | null;
  project_id?: string | null;
  status: 'in_use' | 'in_storage' | 'packed' | 'in_transit' | 'unpacked' | 'lent_out' | 'in_repair' | 'to_sell' | 'discarded';
  is_consumable: boolean;
  min_stock_threshold: number;
  warranty_until?: string | null;
  tags: string[];
}

export interface Book extends BaseEntity {
  title: string;
  author?: string | null;
  publish_year?: number | null;
  genre?: string | null;
  format: 'paper' | 'ebook_phone' | 'ebook_tablet' | 'audio';
  status: 'planned' | 'reading' | 'completed' | 'dropped';
  total_units: number;
  started_date?: string | null;
  finished_date?: string | null;
  rating_utility?: number | null;
  rating_uniqueness?: number | null;
  rating_interest?: number | null;
  sphere_id?: string | null;
  notes_url?: string | null;
  cover_url?: string | null;
}

export interface ReadingSession extends BaseEntity {
  book_id: string;
  session_date: string;
  units_read: number;
  location?: string | null;
  note?: string | null;
}

export interface WishlistItem extends BaseEntity {
  title: string;
  status: 'want' | 'planned' | 'later' | 'bought' | 'gifted' | 'rejected';
  score_want: number;
  score_need: number;
  score_urgent: number;
  planned_budget?: number | null;
  actual_price?: number | null;
  sapphire_price: number;
  shop_url?: string | null;
  sphere_id?: string | null;
  project_id?: string | null;
  comment?: string | null;
  image_url?: string | null;
}

export interface MoodLog extends BaseEntity {
  logged_at: string;
  day_slot: 'morning' | 'afternoon' | 'evening' | 'other';
  mood_score: number;
  energy_score: number;
  anxiety_score: number;
  stress_score: number;
  tags: string[];
  note?: string | null;
}

export interface GameMetric extends BaseEntity {
  code: string;
  display_name: string;
  current_value: number;
  min_value?: number | null;
  max_value?: number | null;
  is_active_mvp: boolean;
}

export interface SyncQueueItem {
  id?: number;
  table_name: string;
  record_id: string;
  operation: 'upsert' | 'delete';
  payload: Record<string, unknown>;
  created_at: string;
  retries: number;
}

export const TASK_STATUSES: TaskStatus[] = [
  'ЗАПЛАНИРОВАННО',
  'ЗАПЛАНИРОВАННО (долгосрочное)',
  'В ПРОЦЕССЕ',
  'ВЫПОЛНЕНО',
  'ЧАСТИЧНО ВЫПОЛНЕНО',
  'НЕ ВЫПОЛНЕНО',
  'КОГДА-НИБУДЬ',
  'НЕ АКТУАЛЬНО',
];

export const PRIORITIES: TaskPriority[] = ['P1', 'P2', 'P3', 'P4', 'P5'];

// 7-балльная шкала настроения с точными HEX-кодами из § 3.16
export const MOOD_LEVELS = [
  { score: 1, label: 'Ужасное', hex: '#37198a' },
  { score: 2, label: 'Плохое', hex: '#cb1e80' },
  { score: 3, label: 'Не очень', hex: '#f79494' },
  { score: 4, label: 'Нормальное', hex: '#ff86b7' },
  { score: 5, label: 'Хорошее', hex: '#9bb2ff' },
  { score: 6, label: 'Отличное', hex: '#8cede1' },
  { score: 7, label: 'Восхитительное', hex: '#96f9b1' },
] as const;

export type TabKey =
  | 'dashboard'
  | 'notifications'
  | 'rewards'
  | 'tasks'
  | 'time'
  | 'day'
  | 'projects'
  | 'microspheres'
  | 'finances'
  | 'mood'
  | 'wishlist'
  | 'food_diary'
  | 'food_stock'
  | 'products'
  | 'consumables'
  | 'inventory'
  | 'storage'
  | 'reading'
  | 'correlations';

export const APP_TABS: { key: TabKey; label: string; group: string }[] = [
  { key: 'dashboard', label: 'Главная (Дашборд)', group: 'Ядро' },
  { key: 'notifications', label: 'Уведомления', group: 'Ядро' },
  { key: 'rewards', label: 'Витрина наград', group: 'Ядро' },
  { key: 'tasks', label: 'Задачи', group: 'Деятельность' },
  { key: 'time', label: 'Трекинг времени', group: 'Деятельность' },
  { key: 'projects', label: 'Проекты', group: 'Деятельность' },
  { key: 'microspheres', label: 'Микросферы', group: 'Деятельность' },
  { key: 'day', label: 'Трекер дня и привычек', group: 'Состояние' },
  { key: 'mood', label: 'Настроение', group: 'Состояние' },
  { key: 'finances', label: 'Финансы и чеки', group: 'Ресурсы' },
  { key: 'wishlist', label: 'Wish-лист', group: 'Ресурсы' },
  { key: 'inventory', label: 'Склад / Инвентарь', group: 'Ресурсы' },
  { key: 'storage', label: 'Места хранения', group: 'Ресурсы' },
  { key: 'consumables', label: 'Расходники', group: 'Ресурсы' },
  { key: 'food_diary', label: 'Дневник питания', group: 'Питание' },
  { key: 'food_stock', label: 'Холодильник / Запасы', group: 'Питание' },
  { key: 'products', label: 'Справочник продуктов', group: 'Питание' },
  { key: 'reading', label: 'Трекер чтения', group: 'Развитие' },
  { key: 'correlations', label: 'Корреляционная матрица', group: 'Аналитика' },
];

export function calcWishlistPriority(want: number, need: number, urgent: number): number {
  return Number((0.25 * want + 0.45 * need + 0.3 * urgent).toFixed(2));
}

export function classifySleep(hours: number): string {
  if (hours < 7) return 'Недостаточно';
  if (hours <= 8) return 'Оптимально';
  if (hours <= 9) return 'Достаточно';
  return 'Много спал';
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}
