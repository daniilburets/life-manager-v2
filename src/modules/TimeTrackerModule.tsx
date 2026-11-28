import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Play, Square, RotateCcw, Plus, Edit2 } from 'lucide-react';
import { Layout } from '../components/Layout';
import { db, upsertLocal } from '../lib/db';
import { AccountingTime, todayISO } from '../types/models';
import type { ShellProps } from '../types/shell';

function midnight(d:Date){return new Date(d.getFullYear(),d.getMonth(),d.getDate());}
function addDays(d:Date,n:number){const x=midnight(d);x.setDate(x.getDate()+n);return x;}
function monday(d:Date){return addDays(d,-((d.getDay()+6)%7));}
function localDate(d:Date){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
function localInput(d:Date){return localDate(d)+'T'+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')+':'+String(d.getSeconds()).padStart(2,'0');}
function overlap(l:AccountingTime,a:Date,b:Date){return l.ended_at?Math.max(0,Math.min(Date.parse(l.ended_at),b.getTime())-Math.max(Date.parse(l.started_at),a.getTime()))/3600000:0;}
export const TimeTrackerModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const [mode, setMode] = useState<'timer' | 'analytics' | 'week' | 'table'>('timer');
  const [week,setWeek]=useState(()=>monday(new Date()));
  const [draft,setDraft]=useState<{original:AccountingTime|null;description:string;sphere:string;project:string;start:string;end:string}|null>(null);
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const [filters,setFilters]=useState<Record<string,string>>({});
  const [sort,setSort]=useState({key:'start',desc:true});
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState('');
  const [sphereId, setSphereId] = useState('');
  const [isTask, setIsTask] = useState(false);

  const logs = useLiveQuery(() => db.accounting_time.filter((l) => !l.is_deleted).reverse().sortBy('started_at'), [], []);
  const spheres = useLiveQuery(() => db.sphere_of_life.filter((s) => !s.is_deleted).sortBy('sort_order'), [], []);
  const projects = useLiveQuery(() => db.projects.filter((p) => !p.is_deleted).toArray(), [], []);
  const activeTimer = logs.find((l) => !l.ended_at);

  const suggestions = useMemo(() => {
    if (!description.trim()) return [];
    const q = description.toLowerCase();
    const seen = new Set<string>();
    return logs
      .filter((l) => l.description.toLowerCase().includes(q) && !seen.has(l.description) && (seen.add(l.description), true))
      .slice(0, 5);
  }, [description, logs]);

  async function startTimer(override?: { description: string; sphere_id: string; project_id?: string | null }) {
    if (activeTimer) {
      const endedAt = new Date().toISOString();
      await upsertLocal('accounting_time', {
        ...activeTimer,
        ended_at: endedAt,
        duration_sec: Math.max(1, Math.floor((Date.parse(endedAt) - Date.parse(activeTimer.started_at)) / 1000)),
      });
    }
    const desc = (override?.description ?? description).trim() || 'Без названия';
    const proj = projects.find((p) => p.id === (override?.project_id ?? projectId));
    const spId = override?.sphere_id || proj?.sphere_id || sphereId || spheres[0]?.id;
    if (!spId) return;

    let linkedTaskId: string | null = null;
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
      project_id: proj?.id || null,
      task_id: linkedTaskId,
      started_at: new Date().toISOString(),
      ended_at: null,
      duration_sec: null,
      tags: [],
    });
    setDescription('');
  }

  async function stopTimer() {
    if (!activeTimer) return;
    const endedAt = new Date().toISOString();
    await upsertLocal('accounting_time', {
      ...activeTimer,
      ended_at: endedAt,
      duration_sec: Math.max(1, Math.floor((Date.parse(endedAt) - Date.parse(activeTimer.started_at)) / 1000)),
    });
  }

  const now=new Date();
  const today=localDate(now);
  const days=Array.from({length:7},(_,i)=>addDays(week,i));
  const totalWeek=logs.reduce((a,l)=>a+overlap(l,monday(now),addDays(monday(now),7)),0);
  const totalMonth=logs.reduce((a,l)=>a+overlap(l,new Date(now.getFullYear(),now.getMonth(),1),new Date(now.getFullYear(),now.getMonth()+1,1)),0);
  function openEntry(l?:AccountingTime){
    const end=new Date(),start=new Date(end.getTime()-3600000);
    setError('');
    setDraft({original:l||null,description:l?.description||'',sphere:l?.sphere_id||spheres[0]?.id||'',project:l?.project_id||'',start:localInput(l?new Date(l.started_at):start),end:l?l.ended_at?localInput(new Date(l.ended_at)):'':localInput(end)});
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
  const columns:{key:string;label:string;value:(l:AccountingTime)=>string|number;display?:(l:AccountingTime)=>string}[]=[
    {key:'description',label:'Описание',value:l=>l.description},{key:'sphere',label:'Сфера',value:l=>spheres.find(s=>s.id===l.sphere_id)?.name||l.sphere_id},
    {key:'project',label:'Проект',value:l=>projects.find(p=>p.id===l.project_id)?.name||''},
    {key:'start',label:'Начало',value:l=>l.started_at,display:l=>new Date(l.started_at).toLocaleString('ru-RU')},
    {key:'end',label:'Конец',value:l=>l.ended_at||'',display:l=>l.ended_at?new Date(l.ended_at).toLocaleString('ru-RU'):'Активен'},
    {key:'duration',label:'Минуты',value:l=>l.duration_sec==null?'':Math.round(l.duration_sec/60*100)/100},
    {key:'tags',label:'Теги',value:l=>(l.tags||[]).join(', ')}
  ];
  const rows=logs.filter(l=>columns.every(c=>[String(c.value(l)),c.display?.(l)||''].some(v=>v.toLowerCase().includes((filters[c.key]||'').toLowerCase())))).sort((a,b)=>{const c=columns.find(c=>c.key===sort.key)!;const x=c.value(a),y=c.value(b);return (sort.desc?-1:1)*(typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'ru',{numeric:true}));});

  const hoursBySphere = useMemo(() => {
    const map: Record<string, number> = {};
    for (const l of logs) {
      const start=new Date(today+'T00:00:00');
      const h=overlap(l,start,addDays(start,1));
      if(h)map[l.sphere_id]=(map[l.sphere_id]||0)+h;
    }
    return map;
  }, [logs, today]);

  const totalTodayHours = Object.values(hoursBySphere).reduce((a, b) => a + b, 0);

  const sidebar = (
    <div className="space-y-2 text-xs">
      <button className="btn-primary w-full" onClick={()=>openEntry()}><Plus size={14}/> Добавить запись</button>
      <button className={mode==='week'?'btn-primary w-full':'btn-secondary w-full'} onClick={()=>setMode('week')}>Неделя</button>
      <button className={mode==='table'?'btn-primary w-full':'btn-secondary w-full'} onClick={()=>setMode('table')}>Таблица</button>
      <button className={mode === 'timer' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setMode('timer')}>
        Таймер и лента
      </button>
      <button className={mode === 'analytics' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setMode('analytics')}>
        Аналитика по сферам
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
      <h1 className="text-lg font-semibold mb-3">Трекинг времени (встроенный Realtime-таймер)</h1>

      {mode === 'timer' ? (
        <div className="space-y-4">
          <div className="card space-y-3">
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
              <select
                className="input"
                value={projectId}
                onChange={(e) => {
                  const id = e.target.value;
                  setProjectId(id);
                  const pr = projects.find((p) => p.id === id);
                  if (pr) setSphereId(pr.sphere_id);
                }}
              >
                <option value="">Проект / Микросфера</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <select className="input" value={sphereId} onChange={(e) => setSphereId(e.target.value)}>
                <option value="">Сфера жизни</option>
                {spheres.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={isTask} onChange={(e) => setIsTask(e.target.checked)} />
                <span>Является задачей (добавить в трекер задач, если нет одноименной)</span>
              </label>
              <div className="flex gap-2">
                {activeTimer ? (
                  <button className="btn-primary" onClick={stopTimer}>
                    <Square className="w-3.5 h-3.5" /> Стоп
                  </button>
                ) : (
                  <button className="btn-primary" onClick={() => startTimer()}>
                    <Play className="w-3.5 h-3.5" /> Старт
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            {logs.slice(0, 25).map((l) => {
              const sp = spheres.find((s) => s.id === l.sphere_id);
              const pr = projects.find((p) => p.id === l.project_id);
              const mins = l.duration_sec ? Math.round(l.duration_sec / 60) : null;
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
          <div className="flex flex-wrap gap-2 items-center"><button className="btn-secondary" onClick={()=>setWeek(w=>addDays(w,-7))}>←</button><b>{localDate(week)} — {localDate(days[6])}</b><button className="btn-secondary" onClick={()=>setWeek(w=>addDays(w,7))}>→</button><button className="btn-secondary" onClick={()=>setWeek(monday(new Date()))}>Сегодня</button><input aria-label="Выбрать неделю" type="date" className="input max-w-[170px]" value={localDate(week)} onChange={e=>{if(e.target.value)setWeek(monday(new Date(e.target.value+'T00:00:00')));}}/></div>
          <div className="min-w-[760px] grid text-xs" style={{gridTemplateColumns:'48px repeat(7,minmax(0,1fr))'}}><div/>{days.map(d=><div key={localDate(d)} className="text-center font-semibold border-b border-border p-2">{d.toLocaleDateString('ru-RU',{weekday:'short',day:'numeric',month:'numeric'})}</div>)}
          <div className="relative" style={{height:1152}}>{Array.from({length:24},(_,h)=><span key={h} className="absolute text-ink-muted" style={{top:h*48}}>{String(h).padStart(2,'0')}:00</span>)}</div>
          {days.map(d=>{const next=addDays(d,1),a=d.getTime(),b=next.getTime();const entries=logs.filter(l=>Date.parse(l.started_at)<b&&Date.parse(l.ended_at||now.toISOString())>a).sort((x,y)=>Date.parse(x.started_at)-Date.parse(y.started_at));const lanes:number[]=[];const blocks=entries.map(l=>{const start=Math.max(a,Date.parse(l.started_at)),end=Math.min(b,Date.parse(l.ended_at||now.toISOString()));let lane=lanes.findIndex(x=>x<=start);if(lane<0)lane=lanes.length;lanes[lane]=end;return {l,start,end,lane};});return <div key={localDate(d)} className="relative border-l border-border" style={{height:1152}}>{Array.from({length:24},(_,h)=><div key={h} className="absolute w-full border-t border-border" style={{top:h*48}}/>)}{blocks.map(({l,start,end,lane})=>{const color=projects.find(p=>p.id===l.project_id)?.color_hex||spheres.find(s=>s.id===l.sphere_id)?.color_hex||'#555555';const width=100/Math.max(1,lanes.length);return <button key={l.id} title={l.description+' '+new Date(start).toLocaleTimeString('ru-RU')+' — '+new Date(end).toLocaleTimeString('ru-RU')} onClick={()=>openEntry(l)} className="absolute rounded border border-white/50 overflow-hidden text-left text-xs text-white p-0.5" style={{top:(start-a)/(b-a)*1152,height:Math.max(4,(end-start)/(b-a)*1152),left:lane*width+'%',width:width+'%',backgroundColor:color,textShadow:'0 1px 2px #000'}}>{l.description}</button>;})}</div>;})}</div>
        </div>
      ) : (
        <div className="card space-y-2 text-xs">
          <h2 className="text-sm font-semibold">Распределение часов сегодня по 14 категориям</h2>
          {spheres.map((s) => {
            const h = hoursBySphere[s.id] || 0;
            return (
              <div key={s.id} className="flex items-center gap-2">
                <span className="w-48 truncate">{s.name}</span>
                <div className="flex-1 h-2.5 bg-surface-muted border border-border">
                  <div className="h-full bg-ink" style={{ width: `${Math.min(100, (h / 8) * 100)}%` }} />
                </div>
                <span className="font-mono w-14 text-right">{h.toFixed(2)} ч</span>
              </div>
            );
          })}
        </div>
      )}
      {draft&&<div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"><form onSubmit={saveEntry} className="card w-full max-w-lg space-y-3"><h2 className="font-semibold">{draft.original?'Редактировать запись':'Новая запись времени'}</h2><input required className="input" placeholder="Описание" value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/><label>Сфера<select required className="input" value={draft.sphere} onChange={e=>setDraft({...draft,sphere:e.target.value,project:''})}><option value="">Выбрать сферу</option>{spheres.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>Проект<select className="input" value={draft.project} onChange={e=>{const p=projects.find(p=>p.id===e.target.value);setDraft({...draft,project:e.target.value,sphere:p?.sphere_id||draft.sphere});}}><option value="">Без проекта</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}{draft.project&&!projects.some(p=>p.id===draft.project)&&<option value={draft.project}>Удалённый проект</option>}</select></label><label>Начало<input required type="datetime-local" step="1" className="input" value={draft.start} onChange={e=>setDraft({...draft,start:e.target.value})}/></label><label>Конец<input required={!draft.original||!!draft.original.ended_at} type="datetime-local" step="1" className="input" value={draft.end} onChange={e=>setDraft({...draft,end:e.target.value})}/></label>{error&&<p role="alert" className="text-red-700">{error}</p>}<div className="flex justify-end gap-2"><button type="button" disabled={saving} className="btn-secondary" onClick={()=>setDraft(null)}>Отмена</button><button disabled={saving} className="btn-primary">Сохранить</button></div></form></div>}
    </Layout>
  );
};
