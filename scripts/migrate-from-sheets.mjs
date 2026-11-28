/**
 * Утилита разовой миграции данных из экспорта Google Sheets «САМООРГАНИЗАЦИЯ» в Supabase (§ 1.4).
 * Запуск:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... TARGET_USER_ID=... node scripts/migrate-from-sheets.mjs --dir ./export --dry-run
 */
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const dirIdx = args.indexOf('--dir');
const exportDir = dirIdx >= 0 ? args[dirIdx + 1] : './sheets_export';

const supabaseUrl = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const userId = process.env.TARGET_USER_ID;

if (!dryRun && (!supabaseUrl || !serviceKey || !userId)) {
  console.error('Укажите переменные окружения SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY и TARGET_USER_ID');
  process.exit(1);
}

const supabase = dryRun ? null : createClient(supabaseUrl, serviceKey);

// Строгий порядок загрузки для соблюдения Foreign Keys (§ 1.4)
const LOAD_ORDER = [
  'sphere_of_life',
  'storage_locations',
  'accounts',
  'product_directory',
  'intake_directory',
  'daily_habits',
  'books',
  'projects',
  'receipts',
  'wishlist',
  'abstinence_streaks',
  'reading_goals',
  'task',
  'accounting_time',
  'daily_biometrics',
  'daily_habit_logs',
  'daily_intake_logs',
  'food_diary',
  'food_stock',
  'inventory_items',
  'transactions',
  'receipt_items',
  'salary_logs',
  'reading_sessions',
  'mood_logs',
];

async function run() {
  console.log(`Режим: ${dryRun ? 'DRY-RUN (только проверка)' : 'LIVE IMPORT'}`);
  for (const table of LOAD_ORDER) {
    const filePath = path.join(exportDir, `${table}.json`);
    if (!fs.existsSync(filePath)) {
      console.log(`- [skip] ${table}.json не найден`);
      continue;
    }
    const rows = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    const prepared = rows.map((r) => ({ ...r, user_id: userId || r.user_id }));
    console.log(`- [${table}] строк к загрузке: ${prepared.length}`);
    if (!dryRun && prepared.length > 0) {
      const { error } = await supabase.from(table).upsert(prepared);
      if (error) {
        console.error(`Ошибка в таблице ${table}:`, error.message);
        process.exit(1);
      }
    }
  }
  console.log('Миграция завершена успешно.');
}

run();
