import {db,upsertLocal} from './db';
import {supabase} from './supabase';
import {fullSync} from './sync';
import type {DailyHabitLog} from '../types/models';

type Status = 'done'|'skipped';
const round=(n:number)=>Math.round(n*100)/100;

// The cloud never receives absolute XP/stock values from a habit toggle.
export async function setHabitCompletion(habitId:string,date:string,status:Status,expectedRevision:number,localOnly:boolean){
 if(!localOnly&&supabase){
   if(!navigator.onLine)throw Error('Для изменения привычки в облачном режиме нужно подключение к интернету.');
   await fullSync(); // flush pending stock/habit edits before reading authoritative state
   const {data,error}=await supabase.rpc('set_habit_completion',{p_habit_id:habitId,p_date:date,p_status:status,p_expected_revision:expectedRevision});
   if(error)throw Error(error.message);
   const row=data as DailyHabitLog;
   if(!row?.id)throw Error('Сервер не вернул запись привычки.');
   await db.daily_habit_logs.put(row);
   try{await fullSync();}catch(e){console.warn(e);return 'Отметка сохранена на сервере, но обновить локальные балансы не удалось. Повторите синхронизацию.';}
   return;
 }
 // Standalone local mode: one IndexedDB transaction, same transition semantics.
 await db.transaction('rw',[db.daily_habits,db.daily_habit_logs,db.inventory_items,db.game_metrics,db.sync_queue],async()=>{
   const habit=await db.daily_habits.get(habitId);
   if(!habit||habit.is_deleted)throw Error('Привычка недоступна.');
   const old=await db.daily_habit_logs.where('habit_id').equals(habitId).filter(l=>l.log_date===date).first();
   const wasDone=!!old&&!old.is_deleted&&old.status==='done';
   if(old&&!old.is_deleted&&old.status===status)return;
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
   await upsertLocal('daily_habit_logs',{...(old||{}),habit_id:habitId,log_date:date,status,is_deleted:false,effect_revision:expectedRevision+1,applied_xp:done?xp:0,applied_sapphires:done?sapphires:0,applied_consumable_id:done?itemId||null:null,applied_consumable_quantity:done?amount:0});
 });
}
