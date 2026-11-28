import { db, SYNCABLE_TABLES, newId } from './db';
import { supabase } from './supabase';

const LAST_SYNC_KEY = 'life_manager_last_sync_at';

export async function ensureLocalSeedData(): Promise<void> {
  const spheresCount = await db.sphere_of_life.count();
  const now = new Date().toISOString();

  if (spheresCount === 0) {
    const spheres = [
      ['Работа Виварий СПБГУ', false, '#1f2937'],
      ['Учеба и наука', false, '#374151'],
      ['Здоровье и спорт', false, '#4b5563'],
      ['Финансы', false, '#111827'],
      ['Быт и порядок', false, '#6b7280'],
      ['Личное развитие и чтение', false, '#3f3f46'],
      ['Проекты и творчество', false, '#27272a'],
      ['Отношения и семья', false, '#52525b'],
      ['Социальная жизнь', false, '#71717a'],
      ['Отдых и хобби', false, '#57534e'],
      ['Психология и рефлексия', false, '#44403c'],
      ['Организация и планирование', false, '#18181b'],
      ['Просто жизнь', true, '#9ca3af'],
      ['Прокрастинация', true, '#d1d5db'],
    ] as const;
    await db.sphere_of_life.bulkPut(
      spheres.map(([name, is_system, color_hex], idx) => ({
        id: newId(),
        name,
        is_system,
        color_hex,
        sort_order: idx + 1,
        created_at: now,
        updated_at: now,
        is_deleted: false,
      }))
    );
  }

  if ((await db.accounts.count()) === 0) {
    const accounts: Array<[string, 'RUB' | 'USD' | 'EUR' | 'KZT', number]> = [
      ['Инвесткопилка (Т-БАНК)', 'RUB', 1],
      ['НА ХРАНЕНИЕ', 'RUB', 1],
      ['Накоп. Счет (сбер)', 'RUB', 1],
      ['Накоп. Счет (Т-банк)', 'RUB', 1],
      ['Основные финансы', 'RUB', 1],
      ['Подорожник', 'RUB', 1],
      ['РЕЗЕРВНЫЙ СЧЁТ', 'RUB', 1],
      ['Счет -- МТС', 'RUB', 1],
      ['ФОНД ОБЯЗАТЕЛЬНЫЙ РАСХОДОВ', 'RUB', 1],
      ['OZON-карта', 'RUB', 1],
      ['₽ НАЛИЧКА', 'RUB', 1],
      ['$ НАЛИЧКА', 'USD', 95],
      ['€ НАЛИЧКА', 'EUR', 103],
      ['Freedom Finance $', 'USD', 95],
      ['Freedom Finance €', 'EUR', 103],
      ['Freedom Finance ₸', 'KZT', 0.2],
      ['Freedom Finance ₽', 'RUB', 1],
    ];
    await db.accounts.bulkPut(
      accounts.map(([name, currency, fx_rate_to_rub], idx) => ({
        id: newId(),
        name,
        currency,
        balance: 0,
        fx_rate_to_rub,
        sort_order: idx + 1,
        is_archived: false,
        created_at: now,
        updated_at: now,
        is_deleted: false,
      }))
    );
  }

  if ((await db.game_metrics.count()) === 0) {
    await db.game_metrics.bulkPut([
      { id: newId(), code: 'xp', display_name: 'Опыт', current_value: 0, min_value: 0, max_value: null, is_active_mvp: true, created_at: now, updated_at: now, is_deleted: false },
      { id: newId(), code: 'sapphires', display_name: 'Сапфиры', current_value: 0, min_value: 0, max_value: null, is_active_mvp: true, created_at: now, updated_at: now, is_deleted: false },
      { id: newId(), code: 'money', display_name: 'Деньги', current_value: 0, min_value: null, max_value: null, is_active_mvp: true, created_at: now, updated_at: now, is_deleted: false },
      { id: newId(), code: 'physical_health', display_name: 'Физ. здоровье', current_value: 100, min_value: 0, max_value: 100, is_active_mvp: true, created_at: now, updated_at: now, is_deleted: false },
      { id: newId(), code: 'mental_health', display_name: 'Псих. здоровье', current_value: 100, min_value: 0, max_value: 100, is_active_mvp: true, created_at: now, updated_at: now, is_deleted: false },
    ]);
  }
}

export async function pushSyncQueue(): Promise<{ pushed: number; errors: number }> {
  if (!supabase || !navigator.onLine) return { pushed: 0, errors: 0 };
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) return { pushed: 0, errors: 0 };

  const items = await db.sync_queue.orderBy('id').toArray();
  let pushed = 0;
  let errors = 0;

  for (const item of items) {
    const cleanPayload = { ...item.payload, user_id: userId };
    // Исключаем вычисляемые на стороне Postgres поля перед upsert
    delete (cleanPayload as Record<string, unknown>).duration_sec;
    delete (cleanPayload as Record<string, unknown>).priority_score;
    delete (cleanPayload as Record<string, unknown>).line_total;

    const { error } = await supabase.from(item.table_name).upsert(cleanPayload);
    if (!error) {
      if (item.id !== undefined) await db.sync_queue.delete(item.id);
      pushed += 1;
    } else {
      errors += 1;
      if (item.id !== undefined) {
        await db.sync_queue.update(item.id, { retries: item.retries + 1 });
      }
    }
  }
  return { pushed, errors };
}

export async function pullFromSupabase(): Promise<void> {
  if (!supabase || !navigator.onLine) return;
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) return;

  // Идемпотентно создаем стартовые сферы, 17 счетов и 5 метрик в Supabase при первом входе
  await supabase.rpc('seed_initial_user_data');

  const lastSync = localStorage.getItem(LAST_SYNC_KEY);
  const nextSyncAt = new Date().toISOString();

  for (const tableName of SYNCABLE_TABLES) {
    let query = supabase.from(tableName).select('*');
    if (lastSync) {
      query = query.gt('updated_at', lastSync);
    }
    const { data, error } = await query;
    if (error || !data || data.length === 0) continue;

    const localTbl = db.table(tableName);
    for (const remoteRow of data) {
      const localRow = await localTbl.get(remoteRow.id);
      // Last-Write-Wins по updated_at
      if (!localRow || new Date(remoteRow.updated_at) >= new Date(localRow.updated_at)) {
        await localTbl.put(remoteRow);
      }
    }
  }

  localStorage.setItem(LAST_SYNC_KEY, nextSyncAt);
}

export async function fullSync(): Promise<void> {
  await pushSyncQueue();
  await pullFromSupabase();
}

export function subscribeTimerRealtime(): () => void {
  if (!supabase) return () => {};
  const channel = supabase
    .channel('active-timer-sync')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'accounting_time' },
      async (payload) => {
        if (payload.new && typeof payload.new === 'object' && 'id' in payload.new) {
          await db.accounting_time.put(payload.new as never);
        }
      }
    )
    .subscribe();

  return () => {
    supabase?.removeChannel(channel);
  };
}
