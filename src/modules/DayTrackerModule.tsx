import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus } from 'lucide-react';
import { SearchSelect } from '../components/SearchSelect';
import type { DailyHabit, AbstinenceStreak, DailyHabitLog } from '../types/models';
import { setHabitCompletion } from '../lib/habitEffects';
import { IntakeTracker } from './IntakeTracker';
import { Layout } from '../components/Layout';
import { db, upsertLocal, softDeleteLocal } from '../lib/db';
import { classifySleep, todayISO } from '../types/models';
import type { ShellProps } from '../types/shell';

export const DayTrackerModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const [tab, setTab] = useState<'card' | 'matrix' | 'streaks'>('matrix');
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [monthCursor, setMonthCursor] = useState(() => todayISO().slice(0, 7));

  const [habitDraft,setHabitDraft]=useState<{original:DailyHabit|null;name:string;active:boolean;xp:string;sapphires:string;sphere:string;project:string;consumable:string;amount:string}|null>(null);
  const [streakDraft,setStreakDraft]=useState<{original:AbstinenceStreak|null;kind:'abstinence'|'countdown';title:string;start:string;end:string;xp:string;sapphires:string}|null>(null);
  const [showArchived,setShowArchived]=useState(false);
  const [bioForm,setBioForm]=useState({start:'',end:'',nightmares:'',steps:'',weight:'',min:'',max:'',avg:''});
  const pendingCells=useRef(new Set<string>());
  const [optimistic,setOptimistic]=useState<Record<string,{status:'done'|'skipped';revision?:number}>>({});
  const [habitMessage,setHabitMessage]=useState('');
  const consumables=useLiveQuery(()=>db.inventory_items.filter(i=>!i.is_deleted&&i.is_consumable).toArray(),[],[]);
  const allHabits=useLiveQuery(()=>db.daily_habits.filter(h=>!h.is_deleted).toArray(),[],[]);
  const orderedHabits=[...allHabits].sort((a,b)=>(a.sort_order??Number.MAX_SAFE_INTEGER)-(b.sort_order??Number.MAX_SAFE_INTEGER)||a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id));
  const habits=orderedHabits.filter(h=>h.is_active||showArchived);
  async function moveHabit(id:string,delta:number){const i=habits.findIndex(h=>h.id===id),target=habits[i+delta];if(!target)return;const ordered=[...orderedHabits],a=ordered.findIndex(h=>h.id===id),b=ordered.findIndex(h=>h.id===target.id);[ordered[a],ordered[b]]=[ordered[b],ordered[a]];await db.transaction('rw',db.daily_habits,db.sync_queue,async()=>{for(const [index,h] of ordered.entries())if(h.sort_order!==index)await upsertLocal('daily_habits',{...h,sort_order:index});});}
  const allLogs=useLiveQuery(()=>db.daily_habit_logs.filter(l=>!l.is_deleted).toArray(),[],[]);
  const spheres=useLiveQuery(()=>db.sphere_of_life.filter(x=>!x.is_deleted).sortBy('sort_order'),[],[]);
  const projects=useLiveQuery(()=>db.projects.filter(x=>!x.is_deleted).toArray(),[],[]);
  const logKey=(habitId:string,date:string)=>habitId+':'+date;
  const logsByCell=useMemo(()=>{
    const result=new Map<string,DailyHabitLog>();
    for(const row of allLogs){
      const key=logKey(row.habit_id,row.log_date);
      if(!result.has(key)||(result.get(key)?.effect_revision??0)<(row.effect_revision??0))result.set(key,row);
    }
    return result;
  },[allLogs]);
  useEffect(()=>{
    if(!Object.entries(optimistic).some(([key,v])=>v.revision!==undefined&&(logsByCell.get(key)?.effect_revision??-1)>=v.revision))return;
    setOptimistic(prev=>Object.fromEntries(Object.entries(prev).filter(([key,v])=>v.revision===undefined||(logsByCell.get(key)?.effect_revision??-1)<v.revision)));
  },[logsByCell,optimistic]);
  const doneAt=(habitId:string,date:string)=>{
    const key=logKey(habitId,date);
    return (optimistic[key]?.status??logsByCell.get(key)?.status)==='done';
  };
  const streaks = useLiveQuery(() => db.abstinence_streaks.filter((s) => !s.is_deleted && !s.is_archived).toArray(), [], []);
  const bio = useLiveQuery(() => db.daily_biometrics.where('log_date').equals(selectedDate).first(), [selectedDate]);

  function localDate(d:Date){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
  function timeValue(v?:string|null){if(!v)return '';const d=new Date(v);return Number.isFinite(d.getTime())?String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'):'';}
  useEffect(()=>{setBioForm({start:timeValue(bio?.sleep_start),end:timeValue(bio?.sleep_end),nightmares:String(bio?.nightmares_score||''),steps:String(bio?.steps??''),weight:String(bio?.weight_kg??''),min:String(bio?.pulse_min??''),max:String(bio?.pulse_max??''),avg:String(bio?.pulse_avg??'')});},[bio,selectedDate]);
  const [y, m] = monthCursor.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const dayList = Array.from({ length: daysInMonth }, (_, i) => `${monthCursor}-${String(i + 1).padStart(2, '0')}`);

  function shiftDay(delta:number){const d=new Date(selectedDate+'T12:00:00');d.setDate(d.getDate()+delta);setSelectedDate(localDate(d));}
  function shiftMonth(delta: number) {
    const d = new Date(y, m - 1 + delta, 1);
    setMonthCursor(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }

  async function toggleCell(habitId:string,dateStr:string){
    const key=logKey(habitId,dateStr);
    if(pendingCells.current.has(key))return;
    const status=doneAt(habitId,dateStr)?'skipped':'done';
    const prior=optimistic[key];
    const expected=prior?.revision??logsByCell.get(key)?.effect_revision??0;
    pendingCells.current.add(key);
    setHabitMessage('');
    setOptimistic(prev=>({...prev,[key]:{status}}));
    try{
      const {row,reconcile}=await setHabitCompletion(habitId,dateStr,status,expected,!!shell.localOnly);
      setOptimistic(prev=>({...prev,[key]:{status:row.status==='done'?'done':'skipped',revision:row.effect_revision??0}}));
      if(reconcile)void reconcile.catch(e=>{
        console.warn(e);
        setHabitMessage('Отметка сохранена. Не удалось обновить награды и остатки; повторите синхронизацию.');
      });
    }catch(e){
      setOptimistic(prev=>{
        if(prior)return {...prev,[key]:prior};
        const next={...prev};delete next[key];return next;
      });
      setHabitMessage(e instanceof Error?e.message:String(e));
    }finally{pendingCells.current.delete(key);}
  }

  function addHabit(h?:DailyHabit){setHabitDraft({original:h||null,name:h?.name||'',active:h?.is_active??true,xp:String(h?.reward_xp??0),sapphires:String(h?.reward_sapphires??0),sphere:h?.sphere_id||'',project:h?.project_id||'',consumable:h?.consumable_id||'',amount:String(h?.consumable_quantity||'')});}
  async function saveHabit(e:React.FormEvent){e.preventDefault();if(!habitDraft?.name.trim())return;const h=habitDraft;const xp=Number(h.xp),sapphires=Number(h.sapphires),amount=h.consumable?Number(h.amount):0;if(![xp,sapphires,amount].every(n=>Number.isFinite(n)&&n>=0)||h.consumable&&amount<=0){alert('Проверьте награды и количество расходника');return;}if(h.consumable&&!consumables.some(i=>i.id===h.consumable)){alert('Выберите доступный расходник');return;}await upsertLocal('daily_habits',{...(h.original||{}),name:h.name.trim(),sort_order:h.original?.sort_order??(Math.max(-1,...allHabits.map(x=>x.sort_order??-1))+1),is_active:h.active,habit_type:h.original?.habit_type||'boolean',points_weight:h.original?.points_weight??1,sphere_id:h.sphere||null,project_id:h.project||null,reward_xp:xp,reward_sapphires:sapphires,consumable_id:h.consumable||null,consumable_quantity:amount});setHabitDraft(null);}
  function addStreak(s?:AbstinenceStreak){setStreakDraft({original:s||null,kind:s?.streak_type||'abstinence',title:s?.title||'',start:s?localDate(new Date(s.started_at)):localDate(new Date()),end:s?.target_date||'',xp:String(s?.reward_xp??0),sapphires:String(s?.reward_sapphires??0)});}
  async function saveStreak(e:React.FormEvent){e.preventDefault();if(!streakDraft?.title.trim())return;const s=streakDraft;if(s.kind==='abstinence'&&(!s.end||s.end<s.start)){alert('Укажите дату окончания не раньше начала');return;}await upsertLocal('abstinence_streaks',{...(s.original||{}),title:s.title.trim(),streak_type:s.kind,started_at:s.original&&localDate(new Date(s.original.started_at))===s.start?s.original.started_at:new Date(s.start+'T00:00:00').toISOString(),target_date:s.kind==='abstinence'?s.end:null,reward_xp:Number(s.xp),reward_sapphires:Number(s.sapphires),relapse_history:s.original?.relapse_history||[],is_archived:s.original?.is_archived??false});setStreakDraft(null);}
  function stats(id:string,n:number){const end=new Date();const start=new Date(end.getFullYear(),end.getMonth(),end.getDate()-n+1);return new Set(allLogs.filter(l=>l.habit_id===id&&l.status==='done'&&l.log_date>=localDate(start)&&l.log_date<=localDate(end)).map(l=>l.log_date)).size;}
  function semi(done:number,total:number,label:string){return <div className="text-center"><svg viewBox="0 0 160 96" className="w-full max-w-[180px] mx-auto"><path d="M12 82 A68 68 0 0 1 148 82" fill="none" stroke="#e9ebef" strokeWidth="12" pathLength="100"/><path d="M12 82 A68 68 0 0 1 148 82" fill="none" stroke="#1766a6" strokeWidth="12" pathLength="100" strokeDasharray={(done/total*100)+' 100'}/><text x="80" y="70" textAnchor="middle" fontSize="17" fill="currentColor">{done} / {total}</text></svg><p className="text-xs">{label}</p></div>;}
  async function saveBiometrics(e:React.FormEvent){
    e.preventDefault();const f=bioForm;const n=(v:string)=>v===''?null:Number(v);
    if(Boolean(f.start)!==Boolean(f.end)){alert('Укажите оба времени сна');return;}
    const end=f.end?new Date(selectedDate+'T'+f.end):null;
    const start=f.start?new Date(selectedDate+'T'+f.start):null;
    if(start&&end&&start>end)start.setDate(start.getDate()-1);
    const sh=start&&end?(end.getTime()-start.getTime())/3600000:null;
    if(f.min&&f.max&&Number(f.min)>Number(f.max)||f.avg&&f.min&&Number(f.avg)<Number(f.min)||f.avg&&f.max&&Number(f.avg)>Number(f.max)){alert('Проверьте значения пульса');return;}
    await upsertLocal('daily_biometrics',{...(bio||{}),log_date:selectedDate,sleep_start:start?.toISOString()||null,sleep_end:end?.toISOString()||null,sleep_hours:sh===null?null:Number(sh.toFixed(2)),sleep_quality_label:sh===null?null:classifySleep(sh),awake_hours:sh===null?null:Number((24-sh).toFixed(2)),nightmares_score:n(f.nightmares),steps:n(f.steps),pulse_min:n(f.min),pulse_max:n(f.max),pulse_avg:n(f.avg),weight_kg:n(f.weight)});
    alert('Карточка дня сохранена.');
  }

  const sidebar = (
    <div className="space-y-2 text-xs">
      <button className={tab === 'matrix' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setTab('matrix')}>Матрица привычек</button>
      <button className={tab === 'card' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setTab('card')}>Карточка дня</button>
      <button className={tab === 'streaks' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setTab('streaks')}>Аскезы и Счётчики</button>
      <div className="border-t border-border pt-2 space-y-1.5"><label className="flex gap-2"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> Показать архив привычек</label>
        <button className="btn-secondary w-full" onClick={()=>addHabit()}><Plus className="w-3.5 h-3.5" /> Добавить привычку</button>
        <button className="btn-secondary w-full" onClick={()=>addStreak()}><Plus className="w-3.5 h-3.5" /> Добавить аскезу или счётчик</button>
      </div>
    </div>
  );

  return (
    <Layout {...shell} sidebarContent={sidebar}>
      <h1 className="text-lg font-semibold mb-3">Трекер дня, биометрии и привычек</h1>

      {tab === 'matrix' && (
        <div className="space-y-3">
          {/* Зарезервированный слот под будущий виджет над матрицей привычек (§ 3.3, п. 11 опроса) */}
          <div className="border border-dashed border-border bg-surface-muted px-4 py-3 text-xs text-ink-muted">
            [Зарезервированный слот под сводный виджет привычек — наполнение в Post-MVP]
          </div>

          <div className="flex items-center justify-between">
            <button className="btn-secondary text-xs" onClick={() => shiftMonth(-1)}>← Пред. месяц</button>
            <span className="font-mono font-semibold text-sm">{monthCursor}</span>
            <button className="btn-secondary text-xs" onClick={() => shiftMonth(1)}>След. месяц →</button>
          </div>

          {habitMessage&&<div role="alert" className="border border-amber-500 rounded px-3 py-2 text-xs flex items-center justify-between gap-2">
            <span>{habitMessage}</span>
            <button type="button" className="btn-ghost" aria-label="Закрыть сообщение" onClick={()=>setHabitMessage('')}>×</button>
          </div>}
          <div className="card overflow-x-auto p-2">
            <table className="lm-habit-matrix text-[11px] border-collapse w-full">
              <thead>
                <tr className="border-b border-ink">
                  <th className="text-left p-1 sticky left-0 bg-white min-w-[140px]">Привычка</th>
                  {dayList.map((d) => <th key={d} className="p-1 font-mono text-center">{d.slice(8)}</th>)}
                  <th className="p-1 font-mono text-right">%</th>
                </tr>
              </thead>
              <tbody>
                {habits.map((h) => {
                  const doneCount = dayList.filter((d) => doneAt(h.id,d)).length;
                  const pct = Math.round((doneCount / daysInMonth) * 100);
                  return (
                    <tr key={h.id} className="border-b border-border">
                      <td className="p-1 font-medium sticky left-0 bg-white"><div className="flex items-center gap-1"><div className="flex items-center gap-1"><button type="button" title="Выше" aria-label="Переместить выше" disabled={habits[0]?.id===h.id} onClick={()=>moveHabit(h.id,-1)}>↑</button><button type="button" title="Ниже" aria-label="Переместить ниже" disabled={habits[habits.length-1]?.id===h.id} onClick={()=>moveHabit(h.id,1)}>↓</button></div><button type="button" className="text-left hover:underline" onClick={()=>addHabit(h)}>{h.name}{!h.is_active?" (архив)":""}</button></div></td>
                      {dayList.map((d) => {
                        const isDone = doneAt(h.id,d);
                        const pending=optimistic[logKey(h.id,d)]?.revision===undefined&&Boolean(optimistic[logKey(h.id,d)]);
                        return (
                          <td key={d} className="p-0.5 text-center">
                            <button
                              type="button"
                              disabled={pending} aria-busy={pending}
                              aria-pressed={isDone} aria-label={`${h.name}: ${d}`}
                              title={pending?'Сохраняется…':undefined}
                              onClick={() => toggleCell(h.id, d)}
                              className={`w-5 h-5 block mx-auto rounded-[4px] ${isDone ? 'bg-black' : 'bg-gray-300 hover:bg-gray-400'} ${pending?'ring-1 ring-sky-400 ring-offset-1':''}`}
                            >
                              
                            </button>
                          </td>
                        );
                      })}
                      <td className="p-1 font-mono text-right font-semibold">{pct}%</td>
                    </tr>
                  );
                })}
                {habits.length > 0 && (
                  <tr className="bg-surface-muted font-mono">
                    <td className="p-1 font-semibold sticky left-0 bg-surface-muted">% за день</td>
                    {dayList.map((d) => {
                      const cnt = habits.filter((h) => doneAt(h.id,d)).length;
                      return <td key={d} className="p-1 text-center">{Math.round((cnt / habits.length) * 100)}</td>;
                    })}
                    <td />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'card' && (
        <div className="space-y-3"><form onSubmit={saveBiometrics} className="card w-full space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Карточка дня</h2>
            <div className="flex items-center gap-1"><button type="button" className="btn-secondary" aria-label="Предыдущий день" onClick={()=>shiftDay(-1)}>←</button><input type="date" className="input w-40" value={selectedDate} onChange={(e) => e.target.value&&setSelectedDate(e.target.value)} /><button type="button" className="btn-secondary" aria-label="Следующий день" onClick={()=>shiftDay(1)}>→</button></div>
          </div>
          <div className="grid grid-cols-2 gap-3">{(['start','end'] as const).map(k=><label key={k}>{k==='start'?'Уснул':'Проснулся'}<input type="time" className="input" value={bioForm[k]} onChange={e=>setBioForm({...bioForm,[k]:e.target.value})}/></label>)}</div>
          <label className="block">Оценка кошмаров: {bioForm.nightmares||'не указана'}<div className="flex gap-2 items-center"><input type="range" min="1" max="10" value={bioForm.nightmares||1} className="w-40" onChange={e=>setBioForm({...bioForm,nightmares:e.target.value})}/><button type="button" className="btn-ghost" onClick={()=>setBioForm({...bioForm,nightmares:''})}>Сбросить</button></div></label>
          <div className="grid grid-cols-2 gap-3">{([['steps','Количество шагов'],['min','Пульс минимальный'],['max','Пульс максимальный'],['avg','Пульс средний'],['weight','Мой вес (кг)']] as const).map(([k,label])=><label key={k}>{label}<input type="number" min="0" step={k==='weight'?'0.01':'1'} className="input" value={bioForm[k]} onChange={e=>setBioForm({...bioForm,[k]:e.target.value})}/></label>)}</div>
          <button type="submit" className="btn-primary">Сохранить биометрию</button>
        </form><IntakeTracker key={selectedDate} date={selectedDate}/></div>
      )}

      {tab==='streaks'&&<div className="grid grid-cols-1 md:grid-cols-2 gap-3">{streaks.map(s=>{const start=Date.parse(s.last_relapse_at||s.started_at),days=Math.max(0,Math.floor((Date.now()-start)/86400000));const target=s.target_date?Date.parse(s.target_date+'T23:59:59'):NaN;const pct=Number.isFinite(target)?Math.max(0,Math.min(100,(Date.now()-start)/Math.max(1,target-start)*100)):0;return <div key={s.id} className="card space-y-3"><div className="flex justify-between"><div><p className="text-xs text-ink-muted">{s.streak_type==='abstinence'?'Аскеза':'Счётчик'}</p><h2 className="font-semibold">{s.title}</h2></div><button className="btn-secondary" onClick={()=>addStreak(s)}>Редактировать</button></div><p className="text-2xl font-semibold">{days} дн.</p>{s.streak_type==='abstinence'&&<><div className="h-3 rounded-full bg-surface-muted"><div className="h-full rounded-full bg-accent" style={{width:pct+'%'}}/></div><p className="text-xs">{Math.round(pct)}% · {s.target_date||'Без даты окончания'}</p></>}<p className="text-xs">Награда: {s.reward_xp??0} XP · {s.reward_sapphires??0} сапфиров</p><button className="btn-secondary" onClick={()=>{if(confirm('Сбросить отсчёт?'))void upsertLocal('abstinence_streaks',{...s,last_relapse_at:new Date().toISOString(),relapse_history:[...(s.relapse_history||[]),new Date().toISOString()]});}}>Срыв / Сброс</button></div>})}</div>}
      {habitDraft&&<div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"><form onSubmit={saveHabit} className="card w-full max-w-xl max-h-[90vh] overflow-y-auto space-y-3"><h2 className="font-semibold">{habitDraft.original?'Привычка':'Новая привычка'}</h2><label>Название<input required className="input" value={habitDraft.name} onChange={e=>setHabitDraft({...habitDraft,name:e.target.value})}/></label><label>Статус<select className="input" value={String(habitDraft.active)} onChange={e=>setHabitDraft({...habitDraft,active:e.target.value==='true'})}><option value="true">Активно</option><option value="false">Архивировано</option></select></label><div className="grid grid-cols-2 gap-2"><label>XP за день<input className="input" type="number" min="0" step=".01" value={habitDraft.xp} onChange={e=>setHabitDraft({...habitDraft,xp:e.target.value})}/></label><label>Сапфиры за день<input className="input" type="number" min="0" step=".01" value={habitDraft.sapphires} onChange={e=>setHabitDraft({...habitDraft,sapphires:e.target.value})}/></label></div><label>Расходник при выполнении<select className="input" value={habitDraft.consumable} onChange={e=>setHabitDraft({...habitDraft,consumable:e.target.value,amount:e.target.value?(habitDraft.amount||'1'):''})}><option value="">Не списывать</option>{habitDraft.consumable&&!consumables.some(i=>i.id===habitDraft.consumable)&&<option value={habitDraft.consumable}>Недоступный расходник</option>}{consumables.map(i=><option key={i.id} value={i.id}>{i.name} — {i.quantity} {i.unit}</option>)}</select></label>{habitDraft.consumable&&<label>Количество на одно выполнение ({consumables.find(i=>i.id===habitDraft.consumable)?.unit||'ед.'})<input required className="input" type="number" min=".01" step=".01" value={habitDraft.amount} onChange={e=>setHabitDraft({...habitDraft,amount:e.target.value})}/></label>}<p className="text-xs text-ink-muted">Награда и расходник учитываются один раз за день. При снятии отметки возвращаются первоначально списанные значения.</p><SearchSelect options={spheres} value={habitDraft.sphere} placeholder="Сфера жизни" onChange={id=>setHabitDraft({...habitDraft,sphere:id,project:projects.find(p=>p.id===habitDraft.project)?.sphere_id===id?habitDraft.project:''})}/><SearchSelect options={projects.filter(p=>!habitDraft.sphere||p.sphere_id===habitDraft.sphere)} value={habitDraft.project} placeholder="Проект" onChange={id=>setHabitDraft({...habitDraft,project:id,sphere:projects.find(p=>p.id===id)?.sphere_id||habitDraft.sphere})}/>{habitDraft.original&&<div className="grid grid-cols-2 gap-2">{semi(stats(habitDraft.original.id,30),30,'Последние 30 дней')}{semi(stats(habitDraft.original.id,365),365,'Последние 365 дней')}</div>}<div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={()=>setHabitDraft(null)}>Отмена</button><button className="btn-primary">Сохранить</button></div></form></div>}
      {streakDraft&&<div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"><form onSubmit={saveStreak} className="card w-full max-w-lg space-y-3 max-h-[90vh] overflow-y-auto"><h2 className="font-semibold">Аскеза или счётчик</h2><select className="input" value={streakDraft.kind} onChange={e=>setStreakDraft({...streakDraft,kind:e.target.value as 'abstinence'|'countdown'})}><option value="abstinence">Аскеза</option><option value="countdown">Счётчик</option></select><input required className="input" placeholder="Название" value={streakDraft.title} onChange={e=>setStreakDraft({...streakDraft,title:e.target.value})}/><label>Дата начала<input required type="date" className="input" value={streakDraft.start} onChange={e=>setStreakDraft({...streakDraft,start:e.target.value})}/></label><label>Дата окончания<input required={streakDraft.kind==='abstinence'} disabled={streakDraft.kind==='countdown'} type="date" className="input" value={streakDraft.end} onChange={e=>setStreakDraft({...streakDraft,end:e.target.value})}/></label><div className="grid grid-cols-2 gap-2"><label>Награда XP<input type="number" min="0" step=".01" className="input" value={streakDraft.xp} onChange={e=>setStreakDraft({...streakDraft,xp:e.target.value})}/></label><label>Награда сапфирами<input type="number" min="0" step=".01" className="input" value={streakDraft.sapphires} onChange={e=>setStreakDraft({...streakDraft,sapphires:e.target.value})}/></label></div><div className="flex gap-2 justify-end">{streakDraft.original&&<button type="button" className="btn-secondary" onClick={async()=>{if(confirm('Удалить запись?')){await softDeleteLocal('abstinence_streaks',streakDraft.original!.id);setStreakDraft(null);}}}>Удалить</button>}<button type="button" className="btn-secondary" onClick={()=>setStreakDraft(null)}>Отмена</button><button className="btn-primary">Сохранить</button></div></form></div>}
    </Layout>
  );
};
