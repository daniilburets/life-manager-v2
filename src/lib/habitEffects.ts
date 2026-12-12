import {db,upsertLocal} from './db';
import {supabase} from './supabase';
import {fullSync} from './sync';
import type {DailyHabit,DailyHabitLog,GameMetric,InventoryItem} from '../types/models';

type Status = 'done'|'skipped';
const round=(n:number)=>Math.round(n*100)/100;

type CompletionResult={row:DailyHabitLog;reconcile?:Promise<void>};
let cloudTail:Promise<unknown>=Promise.resolve();

const cellLog=(habitId:string,date:string)=>db.daily_habit_logs.where('habit_id').equals(habitId)
  .filter(l=>l.log_date===date).toArray()
  .then(rows=>rows.sort((a,b)=>(b.effect_revision??0)-(a.effect_revision??0))[0]);

// Flush only when this action depends on a pending local absolute value.
// An unrelated queued write must not delay or block habit completion.
async function hasPendingEffects(habit:DailyHabit|undefined,old:DailyHabitLog|undefined,date:string,status:Status){
 const itemId=status==='done'?habit?.consumable_id:old?.applied_consumable_id;
 const xp=status==='done'?habit?.reward_xp:old?.applied_xp;
 const sapphires=status==='done'?habit?.reward_sapphires:old?.applied_sapphires;
 const tables=['daily_habits','daily_habit_logs',...(itemId?['inventory_items']:[]),...(xp||sapphires?['game_metrics']:[])];
 const pending=await db.sync_queue.where('table_name').anyOf(tables).toArray();
 return pending.some(q=>
   q.table_name==='daily_habits'&&q.record_id===habit?.id||
   q.table_name==='daily_habit_logs'&&(q.record_id===old?.id||q.payload.habit_id===habit?.id&&q.payload.log_date===date)||
   q.table_name==='inventory_items'&&q.record_id===itemId||
   q.table_name==='game_metrics'&&(q.payload.code==='xp'&&!!xp||q.payload.code==='sapphires'&&!!sapphires));
}

async function cacheLog(row:DailyHabitLog){
 return db.transaction('rw',db.daily_habit_logs,async()=>{
   const current=await db.daily_habit_logs.get(row.id);
   if(current&&(current.effect_revision??0)>(row.effect_revision??0))return current;
   await db.daily_habit_logs.put(row);
   return row;
 });
}

async function refreshEffects(client:NonNullable<typeof supabase>,row:DailyHabitLog,old?:DailyHabitLog,habit?:DailyHabit){
 const itemIds=[...new Set([row.applied_consumable_id,old?.applied_consumable_id,habit?.consumable_id].filter((x):x is string=>Boolean(x)))];
 const codes=[...(row.applied_xp||old?.applied_xp||habit?.reward_xp?['xp']:[]),
   ...(row.applied_sapphires||old?.applied_sapphires||habit?.reward_sapphires?['sapphires']:[])];
 if(!itemIds.length&&!codes.length)return;
 const uid=row.user_id;if(!uid)throw Error('Не удалось определить владельца отметки.');
 const [items,metrics]=await Promise.all([
   itemIds.length?client.from('inventory_items').select('*').eq('user_id',uid).in('id',itemIds):null,
   codes.length?client.from('game_metrics').select('*').eq('user_id',uid).in('code',codes):null,
 ]);
 if(items?.error||metrics?.error)throw Error(items?.error?.message??metrics?.error?.message);
 await db.transaction('rw',db.inventory_items,db.game_metrics,db.sync_queue,async()=>{
   async function cache<T extends InventoryItem|GameMetric>(table:'inventory_items'|'game_metrics',rows:T[]){
     for(const remote of rows){
       const pending=await db.sync_queue.where('record_id').equals(remote.id).filter(q=>q.table_name===table).first();
       const current=await db.table<T,string>(table).get(remote.id);
       if(!pending&&(!current||Date.parse(remote.updated_at)>=Date.parse(current.updated_at)))await db.table<T,string>(table).put(remote);
     }
   }
   await cache('inventory_items',(items?.data??[]) as InventoryItem[]);
   await cache('game_metrics',(metrics?.data??[]) as GameMetric[]);
 });
}

async function setCloudHabit(client:NonNullable<typeof supabase>,habitId:string,date:string,status:Status,revision:number):Promise<CompletionResult>{
 if(!navigator.onLine)throw Error('Для изменения привычки в облачном режиме нужно подключение к интернету.');
 let [habit,old]=await Promise.all([db.daily_habits.get(habitId),cellLog(habitId,date)]);
 if(await hasPendingEffects(habit,old,date,status)){
   // The existing sync serializes absolute writes. Recheck relevant rows even if
   // another table failed; only an unsent dependency makes this action unsafe.
   await fullSync().catch(console.warn);
   [habit,old]=await Promise.all([db.daily_habits.get(habitId),cellLog(habitId,date)]);
   if(await hasPendingEffects(habit,old,date,status))throw Error('Сначала синхронизируйте связанные настройки, награды или расходник.');
 }
 const {data,error}=await client.rpc('set_habit_completion',{p_habit_id:habitId,p_date:date,p_status:status,p_expected_revision:revision});
 let row=data as DailyHabitLog|null;
 if(error){
   // On a revision conflict or uncertain response, reconcile the one cell;
   // a matching, committed desired state is safe to accept without re-awarding.
   let latest:DailyHabitLog|null=null;
   try{
     const {data:session}=await client.auth.getSession();
     const uid=session.session?.user.id;
     if(uid){
       const fresh=await client.from('daily_habit_logs').select('*').eq('user_id',uid).eq('habit_id',habitId).eq('log_date',date).maybeSingle();
       if(!fresh.error&&fresh.data)latest=await cacheLog(fresh.data as DailyHabitLog);
     }
   }catch(reloadError){console.warn(reloadError);}
   if(!latest||latest.is_deleted||latest.status!==status)throw Error(error.message);
   row=latest;
 }
 if(!row?.id)throw Error('Сервер не вернул запись привычки.');
 const accepted=await cacheLog(row);
 return {row:accepted,reconcile:refreshEffects(client,accepted,old,habit)};
}

// The cloud never receives absolute XP/stock values from a habit toggle.
export async function setHabitCompletion(habitId:string,date:string,status:Status,expectedRevision:number,localOnly:boolean):Promise<CompletionResult>{
 const client=supabase;
 if(!localOnly&&client){
   const request=cloudTail.then(()=>setCloudHabit(client,habitId,date,status,expectedRevision));
   cloudTail=request.catch(()=>undefined);
   return request;
 }
 // Standalone local mode: one IndexedDB transaction, same transition semantics.
 const row=await db.transaction('rw',[db.daily_habits,db.daily_habit_logs,db.inventory_items,db.game_metrics,db.sync_queue],async()=>{
   const habit=await db.daily_habits.get(habitId);
   if(!habit||habit.is_deleted)throw Error('Привычка недоступна.');
   const old=await cellLog(habitId,date);
   const wasDone=!!old&&!old.is_deleted&&old.status==='done';
   if(old&&!old.is_deleted&&old.status===status)return old;
   if((old?.effect_revision??0)!==expectedRevision)throw Error('Отметка уже изменилась. Повторите действие.');
   const done=status==='done';
   const xp=done?Number(habit.reward_xp??0):wasDone?Number(old?.applied_xp??0):0;
   const sapphires=done?Number(habit.reward_sapphires??0):wasDone?Number(old?.applied_sapphires??0):0;
   const itemId=done?habit.consumable_id:wasDone?old?.applied_consumable_id:null;
   const amount=itemId?Number(done?habit.consumable_quantity:old?.applied_consumable_quantity):0;
   const sign=done?1:-1;
   if(![xp,sapphires,amount].every(v=>Number.isFinite(v)&&v>=0)||itemId&&amount<=0)throw Error('Некорректная настройка награды или расходника.');
   if(itemId){
     const item=await db.inventory_items.get(itemId);
     if(!item||item.is_deleted||done&&!item.is_consumable)throw Error('Связанный расходник недоступен.');
     const quantity=round(Number(item.quantity)-sign*amount);
     if(quantity<0)throw Error('Недостаточно расходника: '+item.name);
     await upsertLocal('inventory_items',{...item,quantity});
   }
   for(const [code,value] of [['xp',xp],['sapphires',sapphires]] as const){
     if(!value)continue;
     const metric=await db.game_metrics.where('code').equals(code).filter(m=>!m.is_deleted).first();
     if(!metric)throw Error('Игровая метрика недоступна: '+code);
     const next=round(Number(metric.current_value)+sign*value);
     if(metric.min_value!=null&&next<metric.min_value||metric.max_value!=null&&next>metric.max_value)throw Error('Недостаточно баланса или превышен лимит: '+code);
     await upsertLocal('game_metrics',{...metric,current_value:next});
   }
   return upsertLocal<DailyHabitLog>('daily_habit_logs',{...(old||{}),habit_id:habitId,log_date:date,status,is_deleted:false,effect_revision:expectedRevision+1,applied_xp:done?xp:0,applied_sapphires:done?sapphires:0,applied_consumable_id:done?itemId||null:null,applied_consumable_quantity:done?amount:0});
 });
 return {row};
}
