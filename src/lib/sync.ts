import { db, SYNCABLE_TABLES, newId } from './db';
import { supabase } from './supabase';

const LAST_SYNC_KEY = 'life_manager_sync_v4';
let runningSync: Promise<void> | null = null;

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
  const client = supabase;
  if (!client || !navigator.onLine) return;
  const { data: sessionData } = await client.auth.getSession();
  const uid = sessionData.session?.user.id;
  if (!uid) return;
  const seed = await client.rpc('seed_initial_user_data');
  if (seed.error) throw new Error('Не удалось проверить стартовые данные: '+seed.error.message);
  const failures: string[] = [];
  const dictionaries = new Map<string, Record<string, any>[]>();
  for (const tableName of SYNCABLE_TABLES) {
    const key = LAST_SYNC_KEY+':'+uid+':'+tableName;
    const dictionary = tableName === 'sphere_of_life' || tableName === 'accounts' || tableName === 'game_metrics';
    // A browser cache reset can remove IndexedDB without clearing localStorage.
    // Never apply an incremental cursor to an empty local table.
    const localCount = await db.table(tableName).count();
    const last = dictionary || localCount === 0 ? null : localStorage.getItem(key);
    const next = new Date().toISOString();
    let cursor = '';
    let failed = false;
    const remoteRows: Record<string, any>[] = [];
    while (true) {
      let query = client.from(tableName).select('*').eq('user_id',uid).order('id',{ascending:true}).limit(500);
      if (cursor) query = query.gt('id',cursor);
      if (last) query = query.gte('updated_at',last);
      const {data,error} = await query;
      if(error || !data){failures.push(tableName+': '+(error?.message||'нет ответа'));failed=true;break;}
      if(!data.length)break;
      const tbl=db.table(tableName);
      await db.transaction('rw',tbl,db.sync_queue,async()=>{
        const pending=new Set((await db.sync_queue.where('table_name').equals(tableName).toArray()).map(x=>x.record_id));
        for(const row of data){
          if(pending.has(row.id))continue;
          const local=await tbl.get(row.id);
          if(!local||Date.parse(row.updated_at)>=Date.parse(local.updated_at))await tbl.put(row);
        }
      });
      if(dictionary)remoteRows.push(...data);
      cursor=data[data.length-1].id;
    }
    if(!failed){
      localStorage.setItem(key,next);
      if(dictionary)dictionaries.set(tableName,remoteRows);
    }
  }
  // Remove only unmodified, unreferenced local seed copies, never server rows.
  // Keep ambiguous or referenced entries for a separate reconciliation.
  if(!failures.length && dictionaries.size===3){
    await db.transaction('rw', [...SYNCABLE_TABLES.map(t=>db.table(t)),db.sync_queue],async()=>{
      const references=new Set<string>();
      const queue=await db.sync_queue.toArray();
      for(const q of queue){references.add(q.record_id);for(const value of Object.values(q.payload))if(typeof value==='string')references.add(value);}
      for(const name of SYNCABLE_TABLES){
        for(const row of await db.table(name).toArray()){
          for(const [field,value] of Object.entries(row))if(field!=='id'&&typeof value==='string')references.add(value);
        }
      }
      for(const [name,remote] of dictionaries){
        const tbl=db.table(name);
        const ids=new Set(remote.map(r=>r.id));
        const remoteKey=(r:Record<string,any>)=>name==='game_metrics'?r.code:name==='accounts'?r.name+'|'+r.currency:r.name;
        const keys=new Set(remote.filter(r=>!r.is_deleted).map(remoteKey));
        const candidates=(await tbl.toArray()).filter(r=>!ids.has(r.id)&&!r.user_id&&!r.is_deleted&&r.created_at===r.updated_at&&!references.has(r.id)&&keys.has(remoteKey(r))&&(name!=='accounts'||Number(r.balance)===0));
        if(candidates.length)await tbl.bulkDelete(candidates.map(r=>r.id));
      }
    });
  }
  if(failures.length)throw new Error('Не все таблицы синхронизированы: '+failures.join('; '));
}

export function fullSync(): Promise<void> {
  if(!runningSync)runningSync=(async()=>{
    const pushed=await pushSyncQueue();
    await pullFromSupabase();
    if(pushed.errors)throw new Error('Не отправлено записей: '+pushed.errors+'. Они сохранены в очереди.');
  })().finally(()=>{runningSync=null;});
  return runningSync;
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
