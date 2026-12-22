import type { AccountingTime } from '../types/models';
import { db, SYNCABLE_TABLES, newId } from './db';
import { supabase } from './supabase';

const LAST_SYNC_KEY = 'life_manager_sync_v4';
let runningSync: Promise<void> | null = null;
let runningTimeHistoryRefresh = false;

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

// Never reopen a timer that another device has already stopped. When two
// devices start offline, keep the later start active and end the older at it.
async function pushTimer(client:NonNullable<typeof supabase>,payload:Record<string,any>,uid:string){
  const existing=await client.from('accounting_time').select('*').eq('user_id',uid).eq('id',payload.id).maybeSingle();
  if(existing.error)throw existing.error;
  if(existing.data?.is_deleted||existing.data?.ended_at&&!payload.ended_at&&!payload.is_deleted)return existing.data;
  let next={...payload};
  if(!next.ended_at&&!next.is_deleted){
    const active=await client.from('accounting_time').select('*').eq('user_id',uid).is('ended_at',null).eq('is_deleted',false).neq('id',next.id).maybeSingle();
    if(active.error)throw active.error;
    if(active.data){
      const other=active.data;
      if(Date.parse(other.started_at)>=Date.parse(next.started_at)){
        next={...next,ended_at:other.started_at};
      }else{
        const stopped=await client.from('accounting_time').update({ended_at:next.started_at}).eq('user_id',uid).eq('id',other.id).is('ended_at',null);
        if(stopped.error)throw stopped.error;
      }
    }
  }
  // Existing active updates must not overwrite a concurrent stop.
  if(existing.data&&!existing.data.ended_at&&!next.ended_at&&!next.is_deleted){
    const result=await client.from('accounting_time').update(next).eq('user_id',uid).eq('id',next.id).is('ended_at',null).eq('is_deleted',false).select('*').maybeSingle();
    if(result.error)throw result.error;
    if(result.data)return result.data;
    const latest=await client.from('accounting_time').select('*').eq('user_id',uid).eq('id',next.id).single();
    if(latest.error)throw latest.error;
    return latest.data;
  }
  const result=await client.from('accounting_time').upsert(next).select('*').single();
  if(result.error)throw result.error;
  return result.data;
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

    try{
      const serverRow=item.table_name==='accounting_time'?await pushTimer(supabase,cleanPayload,userId):null;
      if(item.table_name!=='accounting_time'){
        const result=await supabase.from(item.table_name).upsert(cleanPayload);
        if(result.error)throw result.error;
      }
      await db.transaction('rw',db.table(item.table_name),db.sync_queue,async()=>{
        if(item.id!==undefined)await db.sync_queue.delete(item.id);
        if(serverRow&&!(await db.sync_queue.where('record_id').equals(item.record_id).toArray()).some(q=>q.table_name===item.table_name))await db.accounting_time.put(serverRow as AccountingTime);
      });
      pushed++;
    }catch(error){
      console.warn('Sync failed',item.table_name,error);
      errors++;
      if(item.id!==undefined)await db.sync_queue.update(item.id,{retries:item.retries+1});
    }
  }
  return { pushed, errors };
}

const seededUsers = new Set<string>();

function shouldApplyRemote(
  row: Record<string, any>, local: Record<string, any> | undefined, isTimer: boolean
): boolean {
  if (!local) return true;
  if (isTimer && !local.ended_at && row.ended_at) return true;
  if (row.updated_at === local.updated_at && row.user_id === local.user_id) {
    return Object.keys(row).some(key => {
      const value = row[key];
      return value !== local[key] && (typeof value !== 'object' ||
        JSON.stringify(value) !== JSON.stringify(local[key]));
    });
  }
  return Date.parse(row.updated_at) >= Date.parse(local.updated_at);
}

export async function pullFromSupabase(refreshTimeHistory = false): Promise<void> {
  const client = supabase;
  if (!client || !navigator.onLine) return;
  const { data: sessionData } = await client.auth.getSession();
  const uid = sessionData.session?.user.id;
  if (!uid) return;
  if (!seededUsers.has(uid)) {
    const seed = await client.rpc('seed_initial_user_data');
    if (seed.error) throw new Error('Не удалось проверить стартовые данные: ' + seed.error.message);
    seededUsers.add(uid);
  }
  const failures: string[] = [];
  const dictionaries = new Map<string, Record<string, any>[]>();
  const pullTable = async (tableName: typeof SYNCABLE_TABLES[number]) => {
    const isTimeHistory = tableName === 'accounting_time';
    // Version only the time-history cursor. Older clients can have a recent
    // cursor but only a partial local cache (e.g. today's newly created rows).
    // The first successful pull after this upgrade therefore backfills history.
    const key = LAST_SYNC_KEY+':'+uid+':'+tableName+(isTimeHistory?':history-v2':'');
    const dictionary = tableName === 'sphere_of_life' || tableName === 'accounts' || tableName === 'game_metrics';
    // A browser cache reset can remove IndexedDB without clearing localStorage.
    // Never apply an incremental cursor to an empty local table.
    const localCount = await db.table(tableName).count();
    const last = dictionary || localCount === 0 || (isTimeHistory && refreshTimeHistory)
      ? null : localStorage.getItem(key);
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
        const rows = data.filter(row => !pending.has(row.id));
        const existing = await tbl.bulkGet(rows.map(row => row.id));
        const changed = rows.filter((row, index) =>
          shouldApplyRemote(row, existing[index], tableName === 'accounting_time')
        );
        if (changed.length) await tbl.bulkPut(changed);
      });
      if(dictionary)remoteRows.push(...data);
      cursor=data[data.length-1].id;
    }
    if(!failed){
      localStorage.setItem(key,new Date(Date.parse(next)-120000).toISOString());
      if(dictionary)dictionaries.set(tableName,remoteRows);
    }
  };
  // Bound request concurrency so older devices do not process all tables at once.
  for (let index = 0; index < SYNCABLE_TABLES.length; index += 4) {
    const results = await Promise.allSettled(SYNCABLE_TABLES.slice(index, index + 4).map(pullTable));
    results.forEach((result, offset) => {
      if (result.status === 'rejected') failures.push(SYNCABLE_TABLES[index + offset] + ': ' + String(result.reason));
    });
  }
  // Remove only unmodified, unreferenced local seed copies, never server rows.
  // Keep ambiguous or referenced entries for a separate reconciliation.
  if(!failures.length && dictionaries.size===3){
    await db.transaction('rw', [...SYNCABLE_TABLES.map(t=>db.table(t)),db.sync_queue],async()=>{
      const candidatesByTable = new Map<string, string[]>();
      for (const [name, remote] of dictionaries) {
        const remoteKey = (row: Record<string, any>) =>
          name === 'game_metrics' ? row.code : name === 'accounts' ? row.name + '|' + row.currency : row.name;
        const ids = new Set(remote.map(row => row.id));
        const keys = new Set(remote.filter(row => !row.is_deleted).map(remoteKey));
        const candidates = await db.table<Record<string, any>, string>(name).filter(row =>
          !ids.has(row.id) && !row.user_id && !row.is_deleted && row.created_at === row.updated_at &&
          keys.has(remoteKey(row)) && (name !== 'accounts' || Number(row.balance) === 0)
        ).primaryKeys();
        if (candidates.length) candidatesByTable.set(name, candidates);
      }
      if (!candidatesByTable.size) return;

      const references = new Set<string>();
      const queue = await db.sync_queue.toArray();
      for (const entry of queue) {
        references.add(entry.record_id);
        for (const value of Object.values(entry.payload)) if (typeof value === 'string') references.add(value);
      }
      for (const name of SYNCABLE_TABLES) {
        await db.table(name).each(row => {
          for (const [field, value] of Object.entries(row)) {
            if (field !== 'id' && typeof value === 'string') references.add(value);
          }
        });
      }
      for (const [name, candidates] of candidatesByTable) {
        const unreferenced = candidates.filter(id => !references.has(id));
        if (unreferenced.length) await db.table(name).bulkDelete(unreferenced);
      }
    });
  }
  if(failures.length)throw new Error('Не все таблицы синхронизированы: '+failures.join('; '));
}

export function fullSync(refreshTimeHistory = false): Promise<void> {
  if(runningSync){
    if(!refreshTimeHistory || runningTimeHistoryRefresh)return runningSync;
    // A manual recovery requested during a normal sync must not silently
    // join the incremental run. Wait for it, then request a history scan.
    return runningSync.catch(()=>{}).then(()=>fullSync(true));
  }
  runningTimeHistoryRefresh=refreshTimeHistory;
  runningSync=(async()=>{
    const pushed=await pushSyncQueue();
    await pullFromSupabase(refreshTimeHistory);
    if(pushed.errors)throw new Error('Не отправлено записей: '+pushed.errors+'. Они сохранены в очереди.');
  })().finally(()=>{runningSync=null;runningTimeHistoryRefresh=false;});
  return runningSync;
}

let timerPull:Promise<void>|null=null;
export function refreshTimerState():Promise<void>{
  if(timerPull)return timerPull;
  timerPull=(async()=>{
    const client=supabase;if(!client||!navigator.onLine)return;
    const {data}=await client.auth.getSession();const uid=data.session?.user.id;if(!uid)return;
    const local=await db.accounting_time.filter(t=>!t.is_deleted&&!t.ended_at).toArray();
    const ids=local.map(t=>t.id);
    const active=await client.from('accounting_time').select('*').eq('user_id',uid).eq('is_deleted',false).is('ended_at',null);
    if(active.error)throw active.error;
    const current=ids.length?await client.from('accounting_time').select('*').eq('user_id',uid).in('id',ids):{data:[],error:null};
    if(current.error)throw current.error;
    await db.transaction('rw',db.accounting_time,db.sync_queue,async()=>{
      const pending=new Set((await db.sync_queue.where('table_name').equals('accounting_time').toArray()).map(q=>q.record_id));
      const remote = new Map<string, AccountingTime>();
      for (const row of [...(active.data || []), ...(current.data || [])]) {
        if (!pending.has(row.id)) remote.set(row.id, row as AccountingTime);
      }
      const rows = [...remote.values()];
      const existing = await db.accounting_time.bulkGet(rows.map(row => row.id));
      const changed = rows.filter((row, index) => shouldApplyRemote(row, existing[index], true));
      if (changed.length) await db.accounting_time.bulkPut(changed);
    });
  })().finally(()=>{timerPull=null;});
  return timerPull;
}
export function subscribeTimerRealtime(): () => void {
  if (!supabase) return () => {};
  const client=supabase;let disposed=false;let channel:ReturnType<typeof client.channel>|undefined;
  void client.auth.getSession().then(({data})=>{
    const uid=data.session?.user.id;if(!uid||disposed)return;
    channel=client.channel('active-timer-sync:'+uid).on('postgres_changes',{event:'*',schema:'public',table:'accounting_time',filter:'user_id=eq.'+uid},()=>{void refreshTimerState().catch(console.warn);}).subscribe(status=>{if(status==='SUBSCRIBED')void refreshTimerState().catch(console.warn);});
  });
  return ()=>{disposed=true;if(channel)void client.removeChannel(channel);};
}
