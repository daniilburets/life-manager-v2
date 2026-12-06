import React, { useMemo, useState, useEffect, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Play, Square, RotateCcw, Plus, Edit2 } from 'lucide-react';
import { SearchSelect } from '../components/SearchSelect';
import { ElapsedTime } from '../components/ElapsedTime';
import { Layout } from '../components/Layout';
import { db, upsertLocal, softDeleteLocal } from '../lib/db';
import { AccountingTime, todayISO } from '../types/models';
import type { ShellProps } from '../types/shell';

function midnight(d:Date){return new Date(d.getFullYear(),d.getMonth(),d.getDate());}
function addDays(d:Date,n:number){const x=midnight(d);x.setDate(x.getDate()+n);return x;}
function monday(d:Date){return addDays(d,-((d.getDay()+6)%7));}
function localDate(d:Date){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
function localInput(d:Date){return localDate(d)+'T'+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')+':'+String(d.getSeconds()).padStart(2,'0');}
function overlap(l:AccountingTime,a:Date,b:Date){return l.ended_at?Math.max(0,Math.min(Date.parse(l.ended_at),b.getTime())-Math.max(Date.parse(l.started_at),a.getTime()))/3600000:0;}
function hms(seconds:number){const n=Math.max(0,Math.round(seconds));return [Math.floor(n/3600),Math.floor(n%3600/60),n%60].map(v=>String(v).padStart(2,'0')).join(':');}
type Slice={name:string;hours:number;color:string};
function Donut({title,items}:{title:string;items:Slice[]}){
 const total=items.reduce((a,x)=>a+x.hours,0);let offset=0;
 return <section className="card text-xs space-y-2"><h3 className="font-semibold">{title}</h3><svg viewBox="0 0 220 220" className="w-full max-w-[260px] mx-auto" role="img" aria-label={title}><circle cx="110" cy="110" r="70" stroke="#e5e7eb" strokeWidth="28" fill="none"/>{items.map((x,i)=>{const fraction=x.hours/total,begin=offset;offset+=fraction;const angle=(begin+fraction/2)*2*Math.PI-Math.PI/2;return <g key={i}><circle cx="110" cy="110" r="70" pathLength="100" stroke={x.color} strokeWidth="28" fill="none" strokeDasharray={(fraction*100)+' '+(100-fraction*100)} strokeDashoffset={-begin*100} transform="rotate(-90 110 110)"><title>{x.name}: {hms(x.hours*3600)} ({(fraction*100).toFixed(1)}%)</title></circle>{fraction>=.045&&<text x={110+91*Math.cos(angle)} y={110+91*Math.sin(angle)} textAnchor="middle" dominantBaseline="middle" fontSize="9">{(fraction*100).toFixed(0)}%</text>}</g>})}<text x="110" y="108" textAnchor="middle" fontSize="16" fontWeight="bold">{hms(total*3600)}</text><text x="110" y="124" textAnchor="middle" fontSize="10">Всего</text></svg><div className="max-h-40 overflow-y-auto space-y-1">{items.map((x,i)=><div key={i} className="flex items-center gap-2"><span className="w-2.5 h-2.5 shrink-0" style={{background:x.color}}/><span className="flex-1 truncate" title={x.name}>{x.name}</span><span>{(x.hours/total*100).toFixed(1)}%</span><span className="font-mono">{hms(x.hours*3600)}</span></div>)}</div></section>;
}
function ClockRange({start,end,onChange}:{start:string;end:string;onChange:(which:'start'|'end',time:string)=>void}){
 const [drag,setDrag]=useState<'start'|'end'|null>(null);
 const mins=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3,5));
 const point=(s:string)=>{const a=mins(s)/1440*Math.PI*2-Math.PI/2;return [100+76*Math.cos(a),100+76*Math.sin(a)];};
 const [sx,sy]=point(start||'00:00'),[ex,ey]=point(end||'00:00');
 const setFromPointer=(e:React.PointerEvent<SVGSVGElement>,which:'start'|'end')=>{const rect=e.currentTarget.getBoundingClientRect();const angle=Math.atan2((e.clientY-rect.top)/rect.height-.5,(e.clientX-rect.left)/rect.width-.5)+Math.PI/2;const m=(Math.round(((angle+2*Math.PI)%(2*Math.PI))/(2*Math.PI)*1440/5)*5)%1440;onChange(which,String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')+':00');};
 const length=(mins(end||'00:00')-mins(start||'00:00')+1440)%1440;
 return <div className="text-center"><svg viewBox="0 0 200 200" className="w-full h-auto mx-auto touch-none" onPointerMove={e=>{if(drag)setFromPointer(e,drag)}} onPointerUp={()=>setDrag(null)} onPointerCancel={()=>setDrag(null)}><circle cx="100" cy="100" r="76" stroke="#e5e7eb" strokeWidth="10" fill="none"/><circle cx="100" cy="100" r="76" pathLength="1440" stroke="#64748b" strokeWidth="10" fill="none" strokeDasharray={length+' '+(1440-length)} strokeDashoffset={-mins(start||'00:00')} transform="rotate(-90 100 100)"/>{[0,6,12,18].map(h=><text key={h} x={100+92*Math.sin(h/24*Math.PI*2)} y={100-92*Math.cos(h/24*Math.PI*2)} fontSize="9" dominantBaseline="middle" textAnchor="middle">{h}</text>)}{(['start','end'] as const).map(which=><circle key={which} cx={which==='start'?sx:ex} cy={which==='start'?sy:ey} r="10" fill={which==='start'?'#1f2937':'#64748b'} stroke="white" strokeWidth="2" style={{cursor:'grab'}} onPointerDown={e=>{e.preventDefault();e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId);setDrag(which);}}/>)}<text x="100" y="96" textAnchor="middle" fontSize="12">{start.slice(0,5)} — {end.slice(0,5)}</text><text x="100" y="113" textAnchor="middle" fontSize="11">{hms(length*60)}</text></svg><p className="text-[10px] text-ink-muted">Перемещайте указатели начала и конца (шаг 5 минут).</p></div>;
}
export const TimeTrackerModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const [mode, setMode] = useState<'timer' | 'analytics' | 'week' | 'table'>('week');
  const [zoom,setZoom]=useState(60);
  const gridHeight=1440/zoom*64;
  const snap=Math.min(zoom,15);
  const dragRef=useRef<{id:string;kind:'move'|'start'|'end';x:number;y:number;dayWidth:number;start:number;end:number;nextStart:number;nextEnd:number;day:string;dx:number;dy:number;moved:boolean}|null>(null);
  const [drag,setDrag]=useState<typeof dragRef.current>(null);
  const suppressClick=useRef(0);
  const [week,setWeek]=useState(()=>monday(new Date()));
  const [draft,setDraft]=useState<{original:AccountingTime|null;description:string;sphere:string;project:string;start:string;end:string}|null>(null);
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const [filters,setFilters]=useState<Record<string,string>>({});
  const [sort,setSort]=useState({key:'start',desc:true});
  const [period,setPeriod]=useState('week');
  const [fromDate,setFromDate]=useState(()=>localDate(monday(new Date())));
  const [toDate,setToDate]=useState(()=>localDate(new Date()));
  const [analysisSearch,setAnalysisSearch]=useState<Record<string,string>>({});
  const [sphereIds,setSphereIds]=useState<string[]>([]);
  const [projectIds,setProjectIds]=useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState('');
  const [sphereId, setSphereId] = useState('');
  const [isTask, setIsTask] = useState(false);

  const logs = useLiveQuery(() => db.accounting_time.orderBy('started_at').reverse().filter(l => !l.is_deleted).toArray(), [], []);
  const spheres = useLiveQuery(() => db.sphere_of_life.filter((s) => !s.is_deleted).sortBy('sort_order'), [], []);
  const projects = useLiveQuery(() => db.projects.filter((p) => !p.is_deleted).toArray(), [], []);
  const activeTimer = logs.find((l) => !l.ended_at);
  const [tick,setTick]=useState(Date.now());
  useEffect(() => {
    const update = () => setTick(Date.now());
    update();
    const interval = window.setInterval(update, 15000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);


  const suggestions = useMemo(() => {
    if (!description.trim()) return [];
    const q = description.toLowerCase();
    const seen = new Set<string>();
    return logs
      .filter((l) => l.description.toLowerCase().includes(q) && !seen.has(l.description) && (seen.add(l.description), true))
      .slice(0, 5);
  }, [description, logs]);

  async function startTimer(override?: { description: string; sphere_id: string; project_id?: string | null; task_id?: string|null; tags?:string[] }) {
    const desc = (override?.description ?? description).trim() || 'Без названия';
    const proj = projects.find((p) => p.id === (override?override.project_id:projectId));
    const spId = override?.sphere_id || proj?.sphere_id || sphereId || spheres[0]?.id;
    if (!spId) return;
    await db.transaction('rw',db.accounting_time,db.task,db.sync_queue,async()=>{
    const startedAt=new Date().toISOString();
    for(const timer of await db.accounting_time.filter(t=>!t.is_deleted&&!t.ended_at).toArray())await upsertLocal('accounting_time',{...timer,ended_at:startedAt,duration_sec:Math.max(0,Math.floor((Date.parse(startedAt)-Date.parse(timer.started_at))/1000))});
    let linkedTaskId: string | null = override?.task_id || null;
    if (isTask && !override) {
      const existing = await db.task.filter((t) => !t.is_deleted && t.title.toLowerCase() === desc.toLowerCase()).first();
      if (existing) {
        linkedTaskId = existing.id;
      } else {
        const created = await upsertLocal('task', {
          title: desc,
          status: 'В ПРОЦЕССЕ',
          sphere_id: spId,
          project_id: proj?.id || null,
          planned_date: todayISO(),
          priority: 'P3',
        });
        linkedTaskId = created.id;
      }
    }

    await upsertLocal<AccountingTime>('accounting_time', {
      description: desc,
      sphere_id: spId,
      project_id: override?override.project_id||null:proj?.id||null,
      task_id: linkedTaskId,
      started_at: startedAt,
      ended_at: null,
      duration_sec: null,
      tags: override?.tags || [],
    });
    });
    setDescription('');
  }

  async function stopTimer() {
    if (!activeTimer) return;
    await db.transaction('rw',db.accounting_time,db.sync_queue,async()=>{
      const current=await db.accounting_time.get(activeTimer.id);
      if(!current||current.is_deleted||current.ended_at)return;
      const endedAt=new Date().toISOString();
      await upsertLocal('accounting_time',{...current,ended_at:endedAt,duration_sec:Math.max(0,Math.floor((Date.parse(endedAt)-Date.parse(current.started_at))/1000))});
    });
  }

  function beginDrag(e:React.PointerEvent<HTMLButtonElement>,l:AccountingTime,day:string){
    if(!l.ended_at||e.button!==0)return;
    const rect=e.currentTarget.getBoundingClientRect(),pos=e.clientY-rect.top;
    const start=Date.parse(l.started_at),end=Date.parse(l.ended_at);
    const kind=rect.height>26&&pos<=8&&localDate(new Date(start))===day?'start':rect.height>26&&rect.height-pos<=8&&localDate(new Date(end-1))===day?'end':'move';
    dragRef.current={id:l.id,kind,x:e.clientX,y:e.clientY,dayWidth:e.currentTarget.parentElement!.getBoundingClientRect().width,start,end,nextStart:start,nextEnd:end,day,dx:0,dy:0,moved:false};
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function moveDrag(e:React.PointerEvent<HTMLButtonElement>){
    const d=dragRef.current;if(!d)return;
    const dx=e.clientX-d.x,dy=e.clientY-d.y;
    if(!d.moved&&Math.abs(dx)+Math.abs(dy)<5)return;
    const delta=Math.round(dy/gridHeight*1440/snap)*snap*60000;
    const dayDelta=d.kind==='move'?Math.round(dx/d.dayWidth):0;
    const shift=(t:number)=>{const at=new Date(t);at.setDate(at.getDate()+dayDelta);return at.getTime()+delta;};
    const nextStart=d.kind==='end'?d.start:d.kind==='start'?Math.min(d.end-60000,d.start+delta):shift(d.start);
    const nextEnd=d.kind==='start'?d.end:d.kind==='end'?Math.max(d.start+60000,d.end+delta):nextStart+(d.end-d.start);
    const next={...d,moved:true,nextStart,nextEnd,dx:dayDelta*d.dayWidth,dy:(d.kind==='end'?nextEnd-d.end:nextStart-shift(d.start)+delta)/60000/1440*gridHeight};
    if (d.moved && d.nextStart === nextStart && d.nextEnd === nextEnd && d.dx === next.dx) return;
    dragRef.current=next;setDrag(next);
  }
  async function finishDrag(e:React.PointerEvent<HTMLButtonElement>,cancel=false){
    const d=dragRef.current;dragRef.current=null;setDrag(null);
    if(!d?.moved)return;
    suppressClick.current=Date.now()+350;
    if(cancel)return;
    try{await db.transaction('rw',db.accounting_time,db.sync_queue,async()=>{
      const current=await db.accounting_time.get(d.id);
      if(!current||current.is_deleted||!current.ended_at||Date.parse(current.started_at)!==d.start||Date.parse(current.ended_at)!==d.end)throw Error('Запись уже изменилась. Повторите действие.');
      await upsertLocal('accounting_time',{...current,started_at:new Date(d.nextStart).toISOString(),ended_at:new Date(d.nextEnd).toISOString(),duration_sec:Math.round((d.nextEnd-d.nextStart)/1000)});
    });}catch(error){alert(error instanceof Error?error.message:String(error));}
  }

  const now=new Date(tick);
  const today=localDate(now);
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(week, index)), [week]);
  const weekLogs = useMemo(() => {
    if (mode !== 'week') return [];
    const end = addDays(week, 7).getTime();
    return logs.flatMap(log => {
      const start = Date.parse(log.started_at);
      const finish = log.ended_at ? Date.parse(log.ended_at) : null;
      return start < end && (finish === null || finish > week.getTime()) ? [{ log, start, finish }] : [];
    }).sort((a, b) => a.start - b.start);
  }, [logs, mode, week]);
  const { totalWeek, totalMonth, totalTodayHours } = useMemo(() => {
    const date = new Date(today + 'T00:00:00');
    const weekStart = monday(date);
    const weekEnd = addDays(weekStart, 7);
    const monthStart = new Date(date.getFullYear(), date.getMonth(), 1);
    const monthEnd = new Date(date.getFullYear(), date.getMonth() + 1, 1);
    const tomorrow = addDays(date, 1);
    return {
      totalWeek: logs.reduce((total, log) => total + overlap(log, weekStart, weekEnd), 0),
      totalMonth: logs.reduce((total, log) => total + overlap(log, monthStart, monthEnd), 0),
      totalTodayHours: logs.reduce((total, log) => total + overlap(log, date, tomorrow), 0),
    };
  }, [logs, today]);
  function openEntry(l?:AccountingTime,at?:Date){
    const end=at?new Date(at.getTime()+3600000):new Date(),start=at||new Date(end.getTime()-3600000);
    setError('');
    setDraft({original:l||null,description:l?.description||(at?'Новая запись':''),sphere:l?.sphere_id||spheres[0]?.id||'',project:l?.project_id||'',start:localInput(l?new Date(l.started_at):start),end:l?l.ended_at?localInput(new Date(l.ended_at)):'':localInput(end)});
  }
  async function saveEntry(e:React.FormEvent){
    e.preventDefault();if(!draft||saving)return;
    const start=new Date(draft.start),end=draft.end?new Date(draft.end):null;
    if(!draft.description.trim()||!draft.sphere||!Number.isFinite(start.getTime())||(end&&(!Number.isFinite(end.getTime())||end<=start))||(!end&&(!draft.original||draft.original.ended_at))){setError('Проверьте описание, сферу и даты начала и конца.');return;}
    setSaving(true);setError('');
    try{
      const current=draft.original?await db.accounting_time.get(draft.original.id):null;
      if(draft.original&&(!current||current.is_deleted))throw Error('Запись не найдена');
      if(current&&!draft.end&&current.ended_at)throw Error('Таймер уже остановлен. Откройте запись заново.');
      await upsertLocal('accounting_time',{...(current||{}),description:draft.description.trim(),sphere_id:draft.sphere,project_id:draft.project||null,started_at:start.toISOString(),ended_at:end?.toISOString()||null,duration_sec:end?Math.floor((end.getTime()-start.getTime())/1000):null,tags:current?.tags||[]});
      setDraft(null);
    }catch(e){setError(e instanceof Error?e.message:'Ошибка сохранения');}finally{setSaving(false);}
  }
  const columns = useMemo<{key:string;label:string;value:(l:AccountingTime)=>string|number;display?:(l:AccountingTime)=>string}[]>(() => [
    {key:'description',label:'Описание',value:l=>l.description},{key:'sphere',label:'Сфера',value:l=>spheres.find(s=>s.id===l.sphere_id)?.name||l.sphere_id},
    {key:'project',label:'Проект',value:l=>projects.find(p=>p.id===l.project_id)?.name||''},
    {key:'start',label:'Начало',value:l=>l.started_at,display:l=>new Date(l.started_at).toLocaleString('ru-RU')},
    {key:'end',label:'Конец',value:l=>l.ended_at||'',display:l=>l.ended_at?new Date(l.ended_at).toLocaleString('ru-RU'):'Активен'},
    {key:'duration',label:'Минуты',value:l=>l.duration_sec==null?'':Math.round(l.duration_sec/60*100)/100},
    {key:'tags',label:'Теги',value:l=>(l.tags||[]).join(', ')}
  ], [spheres, projects]);
  const rows = useMemo(() => {
    if (mode !== 'table') return [];
    const applied = columns.flatMap(column => {
      const filter = (filters[column.key] || '').toLowerCase();
      return filter ? [{ column, filter }] : [];
    });
    const column = columns.find(column => column.key === sort.key)!;
    const direction = sort.desc ? -1 : 1;
    const collator = new Intl.Collator('ru', { numeric: true });
    return logs.filter(log => applied.every(({ column, filter }) =>
      String(column.value(log)).toLowerCase().includes(filter) ||
      (column.display?.(log) || '').toLowerCase().includes(filter)
    )).sort((a, b) => {
      const x = column.value(a), y = column.value(b);
      return direction * (typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y)));
    });
  }, [mode, logs, columns, filters, sort]);

  const periodStart=period==='week'?monday(now):period==='lastweek'?addDays(monday(now),-7):period==='month'?new Date(now.getFullYear(),now.getMonth(),1):period==='lastmonth'?new Date(now.getFullYear(),now.getMonth()-1,1):new Date(fromDate+'T00:00:00');
  const periodEnd=period==='week'?addDays(monday(now),7):period==='lastweek'?monday(now):period==='month'?new Date(now.getFullYear(),now.getMonth()+1,1):period==='lastmonth'?new Date(now.getFullYear(),now.getMonth(),1):addDays(new Date(toDate+'T00:00:00'),1);
  const analysisLogs=mode==='analytics'?logs.filter(l=>(!sphereIds.length||sphereIds.includes(l.sphere_id))&&(!projectIds.length||projectIds.includes(l.project_id||''))&&overlap(l,periodStart,periodEnd)>0):[];
  const groups=(kind:'sphere'|'project')=>{const map=new Map<string,Slice>();for(const l of analysisLogs){const id=kind==='sphere'?l.sphere_id:l.project_id||'';const obj=kind==='sphere'?spheres.find(s=>s.id===id):projects.find(p=>p.id===id);const previous=map.get(id);map.set(id,{name:obj?.name||(kind==='project'?'Без проекта':'Без сферы'),color:obj?.color_hex||'#9ca3af',hours:(previous?.hours||0)+overlap(l,periodStart,periodEnd)});}return Array.from(map.values()).sort((a,b)=>b.hours-a.hours);};
  const daily:{date:string;hours:number}[]=[];
  if(mode==='analytics'&&periodEnd>periodStart){for(let day=periodStart;day<periodEnd&&daily.length<3660;day=addDays(day,1)){daily.push({date:localDate(day),hours:analysisLogs.reduce((a,l)=>a+overlap(l,day,addDays(day,1)),0)});}}
  const maxHours=Math.max(1,...daily.map(d=>d.hours));
  async function removeEntry(){if(!draft?.original||saving||!confirm('Удалить запись времени?'))return;setSaving(true);try{await softDeleteLocal('accounting_time',draft.original.id);setDraft(null);}catch(e){setError(String(e));}finally{setSaving(false);}}
  async function repeatEntry(){if(!draft?.original||saving)return;setSaving(true);try{const l=await db.accounting_time.get(draft.original.id);if(!l||l.is_deleted)throw Error('Запись не найдена');await startTimer({description:l.description,sphere_id:l.sphere_id,project_id:l.project_id,task_id:l.task_id,tags:l.tags});setDraft(null);}catch(e){setError(String(e));}finally{setSaving(false);}}

  const sidebar = (
    <div className="space-y-2 text-xs">
      <button className="btn-primary w-full" onClick={()=>openEntry()}><Plus size={14}/> Добавить запись</button>
      <button className={mode==='week'?'btn-primary w-full':'btn-secondary w-full'} onClick={()=>setMode('week')}>Неделя</button>
      <button className={mode==='table'?'btn-primary w-full':'btn-secondary w-full'} onClick={()=>setMode('table')}>Таблица</button>
      <button className={mode === 'timer' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setMode('timer')}>
        Таймер и лента
      </button>
      <button className={mode === 'analytics' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setMode('analytics')}>
        Аналитика
      </button>
      <div className="border-t border-border pt-2 font-mono">
        <p className="text-ink-muted">Отслежено сегодня:</p>
        <p className="text-sm font-semibold">{totalTodayHours.toFixed(2)} ч ({Math.min(100, Math.round((totalTodayHours / 24) * 100))}%)</p>
        <p className="text-ink-muted mt-2">Отслежено за эту неделю:</p><p className="font-semibold">{totalWeek.toFixed(2)} ч</p>
        <p className="text-ink-muted mt-2">Отслежено за этот месяц:</p><p className="font-semibold">{totalMonth.toFixed(2)} ч</p>
      </div>
    </div>
  );

  return (
    <Layout {...shell} sidebarContent={sidebar}>
      <h1 className="text-lg font-semibold mb-3">Трекер времени</h1>

      <div className="mb-5">
          {activeTimer?<section className="card lm-active-timer p-6 space-y-4 text-center"><p className="text-xs text-ink-muted">Таймер работает</p><h2 className="text-lg font-semibold break-words">{activeTimer.description}</h2><div className="font-semibold tabular-nums" style={{fontSize:'clamp(2rem,6vw,5rem)',lineHeight:1.2}}><ElapsedTime startedAt={activeTimer.started_at} /></div><p className="text-xs text-ink-muted">{spheres.find(s=>s.id===activeTimer.sphere_id)?.name}{projects.find(p=>p.id===activeTimer.project_id)?' · '+projects.find(p=>p.id===activeTimer.project_id)?.name:''}</p><div className="flex flex-wrap justify-center gap-3"><button className="btn-secondary px-5 py-3" onClick={()=>openEntry(activeTimer)}><Edit2 size={16}/> Редактировать</button><button className="btn-primary px-5 py-3" onClick={stopTimer}><Square size={16}/> Стоп</button></div></section>:(
<div className="card space-y-4 p-6"><h2 className="text-lg font-semibold">Начать отслеживание</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <div className="relative">
                <input
                  className="input"
                  placeholder="Над чем работаете?"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
                {suggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-full z-20 bg-white border border-ink shadow">
                    {suggestions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className="w-full text-left px-2.5 py-1.5 text-xs hover:bg-surface-muted border-b border-border"
                        onClick={() => startTimer({ description: s.description, sphere_id: s.sphere_id, project_id: s.project_id })}
                      >
                        {s.description}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <SearchSelect options={projects.filter(p=>!sphereId||p.sphere_id===sphereId)} value={projectId} placeholder="Проект / Микросфера" onChange={id=>{setProjectId(id);const p=projects.find(p=>p.id===id);if(p)setSphereId(p.sphere_id);}}/>
              <SearchSelect options={spheres} value={sphereId} placeholder="Сфера жизни" onChange={id=>{setSphereId(id);if(id&&projects.find(p=>p.id===projectId)?.sphere_id!==id)setProjectId('');}}/>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={isTask} onChange={(e) => setIsTask(e.target.checked)} />
                <span>Является задачей (добавить в трекер задач, если нет одноименной)</span>
              </label>
              <div className="flex gap-2">
                <button className="btn-primary px-6 py-3 text-base" onClick={() => startTimer()}>
                  <Play className="w-3.5 h-3.5" /> Старт
                </button>
              </div>
            </div>
          </div>

          
)}
      </div>
      {mode === 'timer' ? (
        <div className="space-y-4">
          <div className="space-y-1.5">
            {logs.slice(0, 25).map((l) => {
              const sp = spheres.find((s) => s.id === l.sphere_id);
              const pr = projects.find((p) => p.id === l.project_id);
              const mins = l.ended_at ? Math.round((l.duration_sec ?? 0) / 60) : null;
              return (
                <div key={l.id} className="border border-border p-2.5 flex items-center justify-between gap-2 text-xs bg-white">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{l.description || 'Без названия'}</p>
                    <p className="text-ink-muted">
                      {sp?.name}{pr ? ` · ${pr.name}` : ''} · {l.started_at.slice(0, 16).replace('T', ' ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="badge font-mono">{mins !== null ? `${mins} мин` : 'АКТИВЕН'}</span>
                    <button className="btn-ghost p-1" title="Редактировать запись" onClick={()=>openEntry(l)}><Edit2 size={14}/></button>
                    {l.ended_at && (
                      <button
                        className="btn-ghost p-1"
                        title="Продолжить"
                        onClick={() => startTimer({ description: l.description, sphere_id: l.sphere_id, project_id: l.project_id })}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : mode==='table' ? (
        <div className="card overflow-x-auto"><div className="flex justify-between items-center mb-2 text-xs"><span>Записей: {rows.length} из {logs.length}</span><button className="btn-secondary" onClick={()=>setFilters({})}>Сбросить фильтры</button></div><table className="w-full text-xs"><thead><tr>{columns.map(c=><th key={c.key} className="p-2 text-left"><button onClick={()=>setSort({key:c.key,desc:sort.key===c.key?!sort.desc:false})}>{c.label} {sort.key===c.key?(sort.desc?'↓':'↑'):'↕'}</button><input className="input min-w-[100px]" aria-label={'Фильтр '+c.label} placeholder="Фильтр" value={filters[c.key]||''} onChange={e=>setFilters({...filters,[c.key]:e.target.value})}/></th>)}<th>Правка</th></tr></thead><tbody>{rows.map(l=><tr key={l.id} className="border-t border-border">{columns.map(c=><td key={c.key} className="p-2">{c.display?c.display(l):c.value(l)}</td>)}<td><button className="btn-ghost" onClick={()=>openEntry(l)} title="Редактировать"><Edit2 size={14}/></button></td></tr>)}</tbody></table></div>
      ) : mode==='week' ? (
        <div className="card space-y-2 overflow-x-auto">
          <div className="flex flex-wrap gap-2 items-center"><button className="btn-secondary" onClick={()=>setWeek(w=>addDays(w,-7))}>←</button><b>{localDate(week)} — {localDate(days[6])}</b><button className="btn-secondary" onClick={()=>setWeek(w=>addDays(w,7))}>→</button><button className="btn-secondary" onClick={()=>setWeek(monday(new Date()))}>Сегодня</button><input aria-label="Выбрать неделю" type="date" className="input max-w-[170px]" value={localDate(week)} onChange={e=>{if(e.target.value)setWeek(monday(new Date(e.target.value+'T00:00:00')));}}/><label className="flex items-center gap-2 text-xs">Масштаб<select className="input w-auto" value={zoom} onChange={e=>setZoom(Number(e.target.value))}>{[120,60,30,10,5].map(m=><option key={m} value={m}>{m===120?'2 часа':m===60?'1 час':m+' мин'}</option>)}</select></label></div><p className="text-xs text-ink-muted">Перетаскивайте завершённые блоки; потяните за верхний или нижний край для изменения длительности.</p>
          <div className="min-w-[760px] grid text-xs" style={{gridTemplateColumns:'48px repeat(7,minmax(0,1fr))'}}><div/>{days.map(d=><div key={localDate(d)} className="text-center font-semibold border-b border-border p-2">{d.toLocaleDateString('ru-RU',{weekday:'short',day:'numeric',month:'numeric'})}</div>)}
          <div className="relative" style={{height:gridHeight}}>{Array.from({length:1440/zoom},(_,h)=><span key={h} className="absolute text-ink-muted" style={{top:h*64}}>{String(Math.floor(h*zoom/60)).padStart(2,'0')}:{String(h*zoom%60).padStart(2,'0')}</span>)}</div>
          {days.map(d=>{const next=addDays(d,1),a=d.getTime(),b=next.getTime();const entries=weekLogs.filter(entry=>entry.start<b&&(entry.finish??tick)>a);const lanes:number[]=[];const blocks=entries.map(({log:l,start:startedAt,finish})=>{const start=Math.max(a,startedAt),end=Math.min(b,finish??tick);let lane=lanes.findIndex(x=>x<=start);if(lane<0)lane=lanes.length;lanes[lane]=end;return {l,start,end,lane};});return <div key={localDate(d)} className="relative border-l border-border cursor-pointer" style={{height:gridHeight,backgroundImage:'repeating-linear-gradient(to bottom, var(--color-border, #e5e7eb) 0 1px, transparent 1px 64px)'}} onClick={e=>{if((e.target as HTMLElement).closest('button'))return;const rect=e.currentTarget.getBoundingClientRect();const minute=Math.max(0,Math.min(1380,Math.floor((e.clientY-rect.top)/rect.height*1440/snap)*snap));const start=new Date(d);start.setHours(0,minute,0,0);openEntry(undefined,start);}}>{localDate(d)===today&&<div aria-hidden="true" className="absolute z-10 pointer-events-none w-full border-t-2 border-[#4a9ee8]" style={{top:(now.getTime()-a)/(b-a)*gridHeight}}/>}{blocks.map(({l,start,end,lane})=>{const color=projects.find(p=>p.id===l.project_id)?.color_hex||spheres.find(s=>s.id===l.sphere_id)?.color_hex||'#555555';const width=100/Math.max(1,lanes.length);return <button key={l.id} title={l.description+' '+new Date(start).toLocaleTimeString('ru-RU')+' — '+new Date(end).toLocaleTimeString('ru-RU')} onPointerDown={e=>beginDrag(e,l,localDate(d))} onPointerMove={moveDrag} onPointerUp={e=>void finishDrag(e)} onPointerCancel={e=>void finishDrag(e,true)} onClick={e=>{e.stopPropagation();if(Date.now()>suppressClick.current)openEntry(l);}} className="lm-time-block absolute overflow-hidden text-left" style={{top:(start-a)/(b-a)*gridHeight,height:Math.max(4,(end-start)/(b-a)*gridHeight),left:lane*width+'%',width:width+'%',backgroundColor:'color-mix(in srgb, '+color+' 24%, white)',borderLeft:'3px solid '+color,touchAction:l.ended_at?'none':'auto',cursor:l.ended_at?'grab':'pointer',...(drag?.id===l.id&&drag.day===localDate(d)?{zIndex:25,opacity:.85,transform:'translate('+drag.dx+'px,'+(drag.kind==='end'?0:(drag.nextStart-drag.start-(drag.kind==='move'?Math.round(drag.dx/drag.dayWidth)*86400000:0))/60000/1440*gridHeight)+'px)',height:Math.max(4,(end-start+(drag.kind==='move'?0:(drag.nextEnd-drag.nextStart)-(drag.end-drag.start)))/(b-a)*gridHeight)}:{})}}><span className="font-semibold block">{l.description}{projects.find(p=>p.id===l.project_id)?.name?', '+projects.find(p=>p.id===l.project_id)?.name:''}</span><span className="block font-mono text-ink-muted">{l.ended_at ? hms((Date.parse(l.ended_at)-Date.parse(l.started_at))/1000) : <ElapsedTime startedAt={l.started_at} />}</span></button>;})}</div>;})}</div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="card space-y-2 text-xs"><div className="flex flex-wrap gap-2 items-center"><select className="input max-w-xs" value={period} onChange={e=>setPeriod(e.target.value)}>{[['week','Эта неделя'],['lastweek','Прошлая неделя'],['month','Этот месяц'],['lastmonth','Прошлый месяц'],['custom','Конкретный период']].map(([v,label])=><option key={v} value={v}>{label}</option>)}</select>{period==='custom'&&<><label>С<input type="date" className="input" value={fromDate} onChange={e=>setFromDate(e.target.value)}/></label><label>По<input type="date" className="input" value={toDate} onChange={e=>setToDate(e.target.value)}/></label></>}</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">{[{title:'Сферы',options:spheres,selected:sphereIds,set:setSphereIds},{title:'Проекты',options:[{id:'',name:'Без проекта'},...projects],selected:projectIds,set:setProjectIds}].map(f=><details key={f.title} className="border border-border p-2"><summary className="cursor-pointer">{f.title} ({f.selected.length||'все'})</summary><button className="btn-ghost" onClick={()=>f.set([])}>Сбросить</button><input className="input my-1" placeholder="Поиск" aria-label={"Поиск: "+f.title} value={analysisSearch[f.title]||""} onChange={e=>setAnalysisSearch({...analysisSearch,[f.title]:e.target.value})}/><div className="max-h-40 overflow-y-auto">{f.options.filter(o=>o.name.toLocaleLowerCase().includes((analysisSearch[f.title]||"").toLocaleLowerCase())).map(o=><label key={o.id} className="flex gap-2 p-1"><input type="checkbox" checked={f.selected.includes(o.id)} onChange={e=>f.set(e.target.checked?[...f.selected,o.id]:f.selected.filter(id=>id!==o.id))}/>{o.name}</label>)}</div></details>)}</div></div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3"><section className="card lg:col-span-2 space-y-2 text-xs min-w-0"><h2 className="font-semibold">Время по дням</h2>{!daily.length?<p>Укажите корректный период.</p>:<div className="overflow-x-auto"><div className="flex gap-2 items-end border-b border-border" style={{minWidth:Math.max(300,daily.length*35)}}>{daily.map(d=><div key={d.date} className="flex-1 min-w-[26px] flex flex-col items-center justify-end" title={d.date+': '+hms(d.hours*3600)}><div className="text-[9px]">{d.hours?d.hours.toFixed(1):''}</div><div className="w-4/5 bg-ink" style={{height:Math.max(1,d.hours/maxHours*230)}}/><span className="text-[10px] whitespace-nowrap">{d.date.slice(5)}</span></div>)}</div></div>}<p className="text-ink-muted">Высота столбцов — часы. Наведите курсор для точного времени.</p>{daily.length===3660&&<p>График ограничен 3660 днями.</p>}</section><div className="space-y-3"><Donut title="По сферам" items={groups('sphere')}/><Donut title="По проектам" items={groups('project')}/></div></div>
        </div>
      )}
      {draft&&<div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"><form onSubmit={saveEntry} className="card w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-3"><div className="flex justify-between items-center gap-2"><h2 className="font-semibold">{draft.original?'Редактировать запись':'Новая запись времени'}</h2><button type="button" className="btn-ghost" aria-label="Закрыть" disabled={saving} onClick={()=>setDraft(null)}>×</button></div><input required className="input" placeholder="Описание" value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/><label>Сфера<SearchSelect options={spheres} value={draft.sphere} placeholder="Выбрать сферу" onChange={id=>setDraft({...draft,sphere:id,project:!id||projects.find(p=>p.id===draft.project)?.sphere_id===id?draft.project:''})}/></label><label>Проект<SearchSelect options={[...projects.filter(p=>!draft.sphere||p.sphere_id===draft.sphere),...(draft.project&&!projects.some(p=>p.id===draft.project)?[{id:draft.project,name:'Удалённый проект'}]:[])]} value={draft.project} placeholder="Без проекта" onChange={id=>setDraft({...draft,project:id,sphere:projects.find(p=>p.id===id)?.sphere_id||draft.sphere})}/></label><label>Дата начала<input required type="date" className="input" value={draft.start.slice(0,10)} onChange={e=>{const delta=new Date(e.target.value+'T00:00:00').getTime()-new Date(draft.start.slice(0,10)+'T00:00:00').getTime();const end=draft.end?localInput(new Date(new Date(draft.end).getTime()+delta)):'';setDraft({...draft,start:e.target.value+'T'+draft.start.slice(11),end});}}/></label><div className="grid grid-cols-2 gap-2"><label>Начало<input required type="time" step="1" className="input" value={draft.start.slice(11)} onChange={e=>setDraft({...draft,start:draft.start.slice(0,10)+'T'+e.target.value})}/></label><label>Конец<input required={!draft.original||!!draft.original.ended_at} type="time" step="1" className="input" value={draft.end.slice(11)} onChange={e=>{const time=e.target.value;const date=draft.start.slice(0,10);setDraft({...draft,end:time?(time<draft.start.slice(11)?localDate(addDays(new Date(date+'T00:00:00'),1)):date)+'T'+time:''});}}/></label></div>{draft.end&&<><ClockRange start={draft.start.slice(11)} end={draft.end.slice(11)} onChange={(which,time)=>{const date=draft.start.slice(0,10),st=which==='start'?time:draft.start.slice(11),en=which==='end'?time:draft.end.slice(11);setDraft({...draft,start:date+'T'+st,end:(en<st?localDate(addDays(new Date(date+'T00:00:00'),1)):date)+'T'+en});}}/><p className="text-xs text-ink-muted">Дата окончания: {draft.end.slice(0,10)}. Если конец раньше начала, запись переходит на следующие сутки.</p></>}{error&&<p role="alert" className="text-red-700">{error}</p>}<div className="flex flex-wrap justify-center gap-2">{draft.original&&<><button type="button" disabled={saving} className="btn-secondary" onClick={removeEntry}>Удалить</button><button type="button" disabled={saving} className="btn-secondary" onClick={repeatEntry}><Play size={14}/> Повторить таймер</button></>}<button type="button" disabled={saving} className="btn-secondary" onClick={()=>setDraft(null)}>Отмена</button><button disabled={saving} className="btn-primary">Сохранить</button></div></form></div>}
    </Layout>
  );
};
