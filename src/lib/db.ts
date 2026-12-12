import Dexie, { Table } from 'dexie';
import type {
  SphereOfLife,
  Project,
  ProjectMilestone,
  Task,
  AccountingTime,
  DailyBiometrics,
  DailyHabit,
  DailyHabitLog,
  AbstinenceStreak,
  Account,
  Transaction,
  ExpenseCategory,
  MonthlyBudget,
  Receipt,
  ReceiptItem,
  SalaryLog,
  ProductDirectory,
  FoodDiary,
  FoodStock,
  StorageLocation,
  InventoryCategory,
  IntakeDirectory,
  DailyIntakeLog,
  InventoryItem,
  Book,
  ReadingSession,
  WishlistItem,
  MoodLog,
  GameMetric,
  SyncQueueItem,
} from '../types/models';

export class LifeManagerDB extends Dexie {
  sphere_of_life!: Table<SphereOfLife, string>;
  projects!: Table<Project, string>;
  project_milestones!: Table<ProjectMilestone, string>;
  task!: Table<Task, string>;
  accounting_time!: Table<AccountingTime, string>;
  daily_biometrics!: Table<DailyBiometrics, string>;
  daily_habits!: Table<DailyHabit, string>;
  daily_habit_logs!: Table<DailyHabitLog, string>;
  abstinence_streaks!: Table<AbstinenceStreak, string>;
  accounts!: Table<Account, string>;
  transactions!: Table<Transaction, string>;
  expense_categories!: Table<ExpenseCategory, string>;
  monthly_budgets!: Table<MonthlyBudget, string>;
  receipts!: Table<Receipt, string>;
  receipt_items!: Table<ReceiptItem, string>;
  salary_logs!: Table<SalaryLog, string>;
  product_directory!: Table<ProductDirectory, string>;
  food_diary!: Table<FoodDiary, string>;
  food_stock!: Table<FoodStock, string>;
  inventory_categories!: Table<InventoryCategory,string>;
  intake_directory!: Table<IntakeDirectory,string>;
  daily_intake_logs!: Table<DailyIntakeLog,string>;
  storage_locations!: Table<StorageLocation, string>;
  inventory_items!: Table<InventoryItem, string>;
  books!: Table<Book, string>;
  reading_sessions!: Table<ReadingSession, string>;
  wishlist!: Table<WishlistItem, string>;
  mood_logs!: Table<MoodLog, string>;
  game_metrics!: Table<GameMetric, string>;
  sync_queue!: Table<SyncQueueItem, number>;

  constructor() {
    super('life_manager_v2_mvp');
    this.version(1).stores({
      sphere_of_life: 'id, name, sort_order, updated_at, is_deleted',
      projects: 'id, entity_kind, sphere_id, parent_id, status, updated_at, is_deleted',
      project_milestones: 'id, project_id, is_completed, updated_at, is_deleted',
      task: 'id, status, sphere_id, project_id, planned_date, priority, updated_at, is_deleted',
      accounting_time: 'id, sphere_id, project_id, task_id, started_at, ended_at, updated_at, is_deleted',
      daily_biometrics: 'id, log_date, updated_at, is_deleted',
      daily_habits: 'id, sphere_id, is_active, updated_at, is_deleted',
      daily_habit_logs: 'id, habit_id, log_date, updated_at, is_deleted',
      abstinence_streaks: 'id, streak_type, is_archived, updated_at, is_deleted',
      accounts: 'id, currency, sort_order, updated_at, is_deleted',
      transactions: 'id, occurred_at, tx_type, from_account_id, to_account_id, receipt_id, updated_at, is_deleted',
      receipts: 'id, purchased_at, account_id, updated_at, is_deleted',
      receipt_items: 'id, receipt_id, target_module, updated_at, is_deleted',
      salary_logs: 'id, period_month, updated_at, is_deleted',
      product_directory: 'id, name, category, updated_at, is_deleted',
      food_diary: 'id, eaten_at, meal_type, product_id, updated_at, is_deleted',
      food_stock: 'id, product_id, expiration_date, status, updated_at, is_deleted',
      storage_locations: 'id, parent_id, location_type, updated_at, is_deleted',
      inventory_items: 'id, location_id, is_consumable, status, sphere_id, updated_at, is_deleted',
      books: 'id, status, format, updated_at, is_deleted',
      reading_sessions: 'id, book_id, session_date, updated_at, is_deleted',
      wishlist: 'id, status, updated_at, is_deleted',
      mood_logs: 'id, logged_at, day_slot, updated_at, is_deleted',
      game_metrics: 'id, code, is_active_mvp, updated_at, is_deleted',
      sync_queue: '++id, table_name, record_id, created_at',
    });
    this.version(2).stores({inventory_categories:'id, name, updated_at, is_deleted',intake_directory:'id, category, updated_at, is_deleted',daily_intake_logs:'id, intake_id, logged_at, updated_at, is_deleted'});
    this.version(3).stores({
      expense_categories:'id, name, updated_at, is_deleted',
      monthly_budgets:'id, period_month, updated_at, is_deleted',
    });
  }
}

export const db = new LifeManagerDB();

export const SYNCABLE_TABLES = [
  'sphere_of_life',
  'projects',
  'project_milestones',
  'task',
  'accounting_time',
  'daily_biometrics',
  'daily_habits',
  'daily_habit_logs',
  'abstinence_streaks',
  'accounts',
  'expense_categories',
  'transactions',
  'monthly_budgets',
  'receipts',
  'receipt_items',
  'salary_logs',
  'product_directory',
  'food_diary',
  'food_stock',
  'storage_locations',
  'inventory_categories',
  'intake_directory',
  'daily_intake_logs',
  'inventory_items',
  'books',
  'reading_sessions',
  'wishlist',
  'mood_logs',
  'game_metrics',
] as const;

export type SyncableTable = (typeof SYNCABLE_TABLES)[number];

export function newId(): string {
  return crypto.randomUUID();
}

export async function upsertLocal<T extends Record<string, any> = Record<string, any>>(
  tableName: SyncableTable,
  partial: Record<string, any>
): Promise<T & { id: string; created_at: string; updated_at: string; is_deleted: boolean }> {
  const now = new Date().toISOString();
  const record = {
    ...partial,
    id: partial.id || newId(),
    created_at: partial.created_at || now,
    updated_at: now,
    is_deleted: partial.is_deleted ?? false,
  };

  const tbl = db.table(tableName);
  await tbl.put(record);
  await db.sync_queue.add({
    table_name: tableName,
    record_id: record.id,
    operation: 'upsert',
    payload: record,
    created_at: now,
    retries: 0,
  });
  return record as T & { id: string; created_at: string; updated_at: string; is_deleted: boolean };
}

export async function softDeleteLocal(tableName: SyncableTable, id: string): Promise<void> {
  const tbl = db.table(tableName);
  const existing = await tbl.get(id);
  if (!existing) return;
  const now = new Date().toISOString();
  const updated = { ...existing, is_deleted: true, updated_at: now };
  await tbl.put(updated);
  await db.sync_queue.add({
    table_name: tableName,
    record_id: id,
    operation: 'upsert',
    payload: updated,
    created_at: now,
    retries: 0,
  });
}

export async function adjustGameMetric(code: string, delta: number): Promise<void> {
  const metric = await db.game_metrics.where('code').equals(code).first();
  if (!metric) return;
  let nextVal = Number(metric.current_value) + delta;
  if (metric.min_value !== null && metric.min_value !== undefined) {
    nextVal = Math.max(metric.min_value, nextVal);
  }
  if (metric.max_value !== null && metric.max_value !== undefined) {
    nextVal = Math.min(metric.max_value, nextVal);
  }
  await upsertLocal('game_metrics', {
    ...metric,
    current_value: Number(nextVal.toFixed(2)),
  });
}
