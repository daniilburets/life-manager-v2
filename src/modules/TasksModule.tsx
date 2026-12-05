import React, { useMemo, useState, useEffect, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Copy, Trash2, Edit2, CalendarClock, Check, X } from 'lucide-react';
import { SearchSelect } from '../components/SearchSelect';
import { Layout } from '../components/Layout';
import { db, upsertLocal, softDeleteLocal } from '../lib/db';
import { PRIORITIES, TASK_STATUSES, Task, TaskPriority, TaskStatus } from '../types/models';
import type { ShellProps } from '../types/shell';

type TaskOutcome = 'ВЫПОЛНЕНО' | 'НЕ ВЫПОЛНЕНО';
function localDay(offset=0):string {
  const d=new Date();d.setDate(d.getDate()+offset);
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
type ViewMode = 'list' | 'week' | 'month';
type StatusPreset = 'actual' | 'planned' | 'inbox' | 'in_progress' | 'done' | 'failed' | 'overdue' | 'all';

export const TasksModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const today = localDay();
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [statusPreset, setStatusPreset] = useState<StatusPreset>('all');
  const [dateFilter,setDateFilter]=useState('0');
  const [customDate,setCustomDate]=useState(localDay());
  const filterDate=dateFilter==='custom'?customDate:dateFilter===''?'':localDay(Number(dateFilter));
  const [sphereFilter, setSphereFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [groupBy, setGroupBy] = useState<'none' | 'date' | 'project' | 'sphere' | 'priority'>('none');
  const [sortBy, setSortBy] = useState<'priority' | 'date'>('priority');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [weekOffset,setWeekOffset]=useState(0);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [outcome,setOutcome]=useState<{id:string;title:string;status:TaskOutcome;date:string}|null>(null);
  const [outcomeSaving,setOutcomeSaving]=useState(false);
  const [outcomeError,setOutcomeError]=useState('');
  const outcomeDialog=useRef<HTMLDialogElement>(null);
  const outcomeOpen=Boolean(outcome);
  useEffect(()=>{
    const dialog=outcomeDialog.current;
    if(!dialog)return;
    if(outcomeOpen&&!dialog.open)dialog.showModal();
    if(!outcomeOpen&&dialog.open)dialog.close();
  },[outcomeOpen]);

  const [form, setForm] = useState({
    title: '',
    sphere_id: '',
    project_id: '',
      milestone_id: '',
    priority: 'P3' as TaskPriority,
    status: 'ЗАПЛАНИРОВАННО' as TaskStatus,
    planned_date: today,
    start_time: '',
    end_time: '',
    deadline_date: '',
    completed_date: '',
  });

  const tasks = useLiveQuery(() => db.task.filter((t) => !t.is_deleted).toArray(), [], []);
  const spheres = useLiveQuery(() => db.sphere_of_life.filter((s) => !s.is_deleted).sortBy('sort_order'), [], []);
  const projects = useLiveQuery(() => db.projects.filter((p) => !p.is_deleted).toArray(), [], []);
  const timeLogs = useLiveQuery(() => db.accounting_time.filter((t) => !t.is_deleted && Boolean(t.task_id)).toArray(), [], []);

  const hoursByTask = useMemo(() => {
    const map: Record<string, number> = {};
    for (const l of timeLogs) {
      if (l.task_id) map[l.task_id] = (map[l.task_id] || 0) + (l.duration_sec || 0) / 3600;
    }
    return map;
  }, [timeLogs]);

  function matchesStatus(t:Task,preset:StatusPreset){
        switch (preset) {
          case 'actual':
            return Boolean(t.planned_date) && ['ЗАПЛАНИРОВАННО', 'В ПРОЦЕССЕ'].includes(t.status);
          case 'planned':
            return t.status.startsWith('ЗАПЛАНИРОВАННО');
          case 'inbox':
            return !t.planned_date && ['ЗАПЛАНИРОВАННО', 'В ПРОЦЕССЕ', 'КОГДА-НИБУДЬ'].includes(t.status);
          case 'in_progress':
            return t.status === 'В ПРОЦЕССЕ';
          case 'done':
            return ['ВЫПОЛНЕНО', 'ЧАСТИЧНО ВЫПОЛНЕНО'].includes(t.status);
          case 'overdue':
            return !!t.planned_date&&t.planned_date<today&&['ЗАПЛАНИРОВАННО','ЗАПЛАНИРОВАННО (долгосрочное)','В ПРОЦЕССЕ'].includes(t.status);
          case 'failed':
            return ['НЕ ВЫПОЛНЕНО', 'НЕ АКТУАЛЬНО'].includes(t.status);
          default:
            return true;
        }
  }
  const statusOptions: [StatusPreset,string][]=[['actual','Актуальные'],['overdue','Просроченные'],['planned','Запланированные'],['inbox','Входящие (без даты)'],['in_progress','В процессе'],['done','Выполненные'],['failed','Не выполненные'],['all','Все']];
  const scopedTasks=tasks.filter(t=>(!sphereFilter||t.sphere_id===sphereFilter)&&(!projectFilter||t.project_id===projectFilter)&&(!filterDate||t.planned_date===filterDate));
  const filtered = useMemo(() => {
    return tasks
      .filter((t) => {
        if (sphereFilter && t.sphere_id !== sphereFilter) return false;
        if (projectFilter && t.project_id !== projectFilter) return false;
        if(filterDate&&t.planned_date!==filterDate)return false;
        return matchesStatus(t,statusPreset);
      })
      .sort((a, b) => {
        const dir = sortDirection === 'asc' ? 1 : -1;
        if (sortBy === 'priority') return dir * a.priority.localeCompare(b.priority);
        if (!a.planned_date || !b.planned_date) return Number(!a.planned_date) - Number(!b.planned_date);
        return dir * a.planned_date.localeCompare(b.planned_date);
      });
  }, [tasks, sphereFilter, projectFilter, statusPreset, sortBy, sortDirection,filterDate,today]);

  function openNew() {
    setEditing(null);
    setForm({
      title: '',
      sphere_id: '',
      project_id: '',
      milestone_id: '',
      priority: 'P3',
      status: 'ЗАПЛАНИРОВАННО',
      planned_date: selectedDay || today,
      start_time: '',
      end_time: '',
      deadline_date: '',
    completed_date: '',
    });
    setModalOpen(true);
  }

  const milestones=useLiveQuery(()=>db.project_milestones.filter(m=>!m.is_deleted).toArray(),[],[]);

  function openEdit(t: Task) {
    setEditing(t);
    setForm({
      title: t.title,
      sphere_id: t.sphere_id || '',
      project_id: t.project_id || '',
      milestone_id: t.milestone_id || '',
      priority: t.priority,
      status: t.status,
      planned_date: t.planned_date || '',
      start_time: t.start_time || '',
      end_time: t.end_time || '',
      deadline_date: t.deadline_date || '',
      completed_date: t.completed_date || '',
    });
    setModalOpen(true);
  }

  async function saveTask(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) return;
    await upsertLocal<Task>('task', {
      ...(editing || {}),
      title: form.title.trim(),
      sphere_id: form.sphere_id || null,
      project_id: form.project_id || null,
      milestone_id: milestones.some(m=>m.id===form.milestone_id&&m.project_id===form.project_id)?form.milestone_id:null,
      priority: form.priority,
      status: form.status,
      planned_date: form.planned_date || null,
      start_time: form.start_time || null,
      end_time: form.end_time || null,
      deadline_date: form.deadline_date || null,
      completed_date: form.completed_date || (form.status === 'ВЫПОЛНЕНО' ? today : null),
    });
    setModalOpen(false);
  }

  function openOutcome(t:Task){
    setOutcomeError('');
    setOutcome({id:t.id,title:t.title,status:t.status==='НЕ ВЫПОЛНЕНО'?'НЕ ВЫПОЛНЕНО':'ВЫПОЛНЕНО',date:t.completed_date||localDay()});
  }

  async function saveOutcome(e:React.FormEvent){
    e.preventDefault();
    if(!outcome||outcomeSaving)return;
    if(!outcome.date||outcome.date>localDay()){setOutcomeError('Выберите дату не позднее сегодняшней.');return;}
    setOutcomeSaving(true);setOutcomeError('');
    try{
      await db.transaction('rw',db.task,db.sync_queue,async()=>{
        const task=await db.task.get(outcome.id);
        if(!task||task.is_deleted)throw new Error('Задача больше не существует.');
        await upsertLocal('task',{...task,status:outcome.status,completed_date:outcome.date});
      });
      setOutcome(null);
    }catch(e){setOutcomeError(e instanceof Error?e.message:String(e));}
    finally{setOutcomeSaving(false);}
  }

  function outcomeButton(t:Task){
    const done=t.status==='ВЫПОЛНЕНО',failed=t.status==='НЕ ВЫПОЛНЕНО';
    return <button type="button" className={'lm-task-outcome '+(done?'is-done':failed?'is-failed':'')} aria-label={'Изменить результат: '+t.title+', '+t.status} title={t.status+' · Изменить результат'} aria-haspopup="dialog" onClick={()=>openOutcome(t)}>{done?<Check size={17} strokeWidth={2.5}/>:failed?<X size={17} strokeWidth={2.5}/>:null}</button>;
  }

  async function quickReschedule(t: Task) {
    const nextDate = prompt('Новая планируемая дата (ГГГГ-ММ-ДД):', t.planned_date || today);
    if (nextDate !== null) {
      await upsertLocal('task', { ...t, planned_date: nextDate || null });
    }
  }

  // Недельная сетка Пн-Вс (2 ряда по 4 карточки: 1-я карточка — статистика недели)
  const weekDays = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate()+weekOffset*7);
    const day = d.getDay() || 7;
    const monday = new Date(d);
    monday.setDate(d.getDate() - day + 1);
    return Array.from({ length: 7 }, (_, i) => {
      const cur = new Date(monday);
      cur.setDate(monday.getDate() + i);
      return [cur.getFullYear(),String(cur.getMonth()+1).padStart(2,'0'),String(cur.getDate()).padStart(2,'0')].join('-');
    });
  }, [weekOffset]);

  const filteredProjectsForForm = form.sphere_id
    ? projects.filter((p) => p.sphere_id === form.sphere_id)
    : projects;

  const grouped = useMemo(() => {
    const groups = new Map<string, Task[]>();
    for (const t of filtered) {
      const key = groupBy === 'date' ? t.planned_date || '' : groupBy === 'priority' ? t.priority : groupBy === 'sphere' ? t.sphere_id || '' : groupBy === 'project' ? t.project_id || '' : 'all';
      const items = groups.get(key) || [];
      items.push(t);
      groups.set(key, items);
    }
    return Array.from(groups.entries());
  }, [filtered, groupBy]);
  function groupLabel(key: string) {
    if (groupBy === 'sphere') return spheres.find(s => s.id === key)?.name || 'Без сферы';
    if (groupBy === 'project') return projects.find(p => p.id === key)?.name || 'Без проекта';
    return key || 'Без даты';
  }
  function renderTask(t: Task) {
            const isOverdue = Boolean(t.planned_date && t.planned_date < today && ['ЗАПЛАНИРОВАННО', 'В ПРОЦЕССЕ'].includes(t.status));
            const sp = spheres.find((s) => s.id === t.sphere_id);
            const pr = projects.find((p) => p.id === t.project_id);
            const hrs = hoursByTask[t.id] || 0;
    return <div key={t.id} className={'lm-task-card rounded-xl px-4 py-4 space-y-2 '+(isOverdue?'bg-red-50':'bg-white')}>
      <div className="flex items-center gap-2">{outcomeButton(t)}<span className={'flex-1 min-w-0 break-words text-base font-semibold '+(t.status==='ВЫПОЛНЕНО'?'line-through text-ink-muted':'')}>{t.title}</span><div className="flex items-center shrink-0 gap-0.5">
      <button className="btn-ghost p-1.5" onClick={()=>openEdit(t)} title="Редактировать"><Edit2 size={19}/></button><button className="btn-ghost p-1.5" onClick={()=>navigator.clipboard?.writeText(t.title)} title="Копировать"><Copy size={19}/></button><button className="btn-ghost p-1.5" onClick={()=>quickReschedule(t)} title="Перенести"><CalendarClock size={19}/></button><button className="btn-ghost p-1.5" onClick={()=>softDeleteLocal('task',t.id)} title="Удалить"><Trash2 size={19}/></button></div></div>
      <div className="flex flex-wrap items-center gap-1 pl-9 lm-task-chips"><span className="badge">{t.priority}</span>{sp&&<span className="badge">{sp.name}</span>}{pr&&<span className="badge">{pr.name}</span>}{t.planned_date&&<span className="badge">{t.planned_date}{t.start_time?' '+t.start_time.slice(0,5):''}</span>}{hrs>0&&<span className="badge">{hrs.toFixed(1)} ч</span>}</div>
    </div>;

  }

  const sidebar = (
    <div className="space-y-3 text-xs">
      <button className="btn-primary w-full" onClick={openNew}>
        <Plus className="w-3.5 h-3.5" /> Новая задача
      </button>

      <div>
        <p className="font-semibold uppercase text-ink-muted mb-1">Режим</p>
        <div className="grid grid-cols-3 gap-1">
          {(['list', 'week', 'month'] as const).map((m) => (
            <button
              key={m}
              className={viewMode === m ? 'btn-primary py-1 text-xs' : 'btn-secondary py-1 text-xs'}
              onClick={() => setViewMode(m)}
            >
              {m === 'list' ? 'Список' : m === 'week' ? 'Неделя' : 'Месяц'}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="font-semibold uppercase text-ink-muted mb-1">Статусы</p>
        <div className="space-y-1">{statusOptions.map(([key,label])=><button type="button" key={key} aria-pressed={statusPreset===key} className={(statusPreset===key?'btn-primary':'btn-secondary')+' w-full justify-between text-left gap-2'} onClick={()=>setStatusPreset(key)}><span>{label}</span><span className="lm-status-count">{scopedTasks.filter(t=>matchesStatus(t,key)).length}</span></button>)}</div>
      </div>

      <div className="space-y-1"><p className="font-semibold uppercase text-ink-muted">Планируемая дата</p><select className="input" value={dateFilter} onChange={e=>setDateFilter(e.target.value)}>{[['','Все даты'],['-2','Позавчера'],['-1','Вчера'],['0','Сегодня'],['1','Завтра'],['2','Послезавтра'],['custom','Конкретная дата']].map(([v,label])=><option key={v} value={v}>{label}</option>)}</select>{dateFilter==='custom'&&<input type="date" className="input" value={customDate} onChange={e=>setCustomDate(e.target.value)}/>}</div>
      <div>
        <p className="font-semibold uppercase text-ink-muted mb-1">Сфера</p>
        <SearchSelect options={spheres} value={sphereFilter} placeholder="Все сферы" onChange={id=>{setSphereFilter(id);if(id&&projects.find(p=>p.id===projectFilter)?.sphere_id!==id)setProjectFilter('');}}/>
      </div>

      <div>
        <p className="font-semibold uppercase text-ink-muted mb-1">Проект / Микросфера</p>
        <SearchSelect options={projects.filter(p=>!sphereFilter||p.sphere_id===sphereFilter)} value={projectFilter} placeholder="Все проекты" onChange={setProjectFilter}/>
      </div>

      {viewMode === 'list' && (
        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <p className="font-semibold uppercase text-ink-muted mb-1">Группировка</p>
            <select className="input text-xs" value={groupBy} onChange={(e) => setGroupBy(e.target.value as typeof groupBy)}>
              <option value="none">Нет</option>
              <option value="date">По дате</option>
              <option value="priority">Приоритет</option>
              <option value="sphere">По сфере</option>
              <option value="project">По проекту</option>
            </select>
          </div>
          <div>
            <p className="font-semibold uppercase text-ink-muted mb-1">Сортировка</p>
            <select className="input text-xs" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
              <option value="priority">Приоритет</option>
              <option value="date">Дата</option>
            </select>
            <div className="flex gap-1 mt-1"><button type="button" aria-pressed={sortDirection === 'asc'} className={sortDirection === 'asc' ? 'btn-primary flex-1' : 'btn-secondary flex-1'} onClick={() => setSortDirection('asc')} title="По возрастанию">↑</button><button type="button" aria-pressed={sortDirection === 'desc'} className={sortDirection === 'desc' ? 'btn-primary flex-1' : 'btn-secondary flex-1'} onClick={() => setSortDirection('desc')} title="По убыванию">↓</button></div>
          </div>
        </div>
      )}


    </div>
  );

  return (
    <Layout {...shell} sidebarContent={sidebar}>
      <div className="flex items-center justify-between mb-3">
        <h1 className="text-lg font-semibold">Трекер задач ({filtered.length})</h1>
      </div>

      {viewMode === 'list' && (
        <div className="space-y-1.5">
          {filtered.length === 0 && <p className="text-sm text-ink-muted">Задач по выбранным фильтрам нет.</p>}
          {grouped.map(([key, items]) => <section key={key} className="space-y-1.5">
            {groupBy !== 'none' && <h2 className="font-semibold text-sm border-b border-border py-2">{groupLabel(key)} ({items.length})</h2>}
            {items.map(renderTask)}
          </section>)}
        </div>
      )}

      {viewMode === 'week' && <div className="flex items-center justify-between gap-2 mb-3"><button className="btn-secondary" onClick={()=>setWeekOffset(n=>n-1)}>←</button><b>{weekDays[0]} — {weekDays[6]}</b><button className="btn-secondary" onClick={()=>setWeekOffset(0)}>Сегодня</button><button className="btn-secondary" onClick={()=>setWeekOffset(n=>n+1)}>→</button></div>}
      {viewMode === 'week' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="card bg-surface-muted space-y-1 text-xs">
            <p className="font-semibold">Статистика недели</p>
            <p className="font-mono text-ink-muted">{weekDays[0]} — {weekDays[6]}</p>
            <p>Запланировано: <b>{tasks.filter((t) => t.planned_date && weekDays.includes(t.planned_date)).length}</b></p>
            <p>Выполнено: <b>{tasks.filter((t) => t.planned_date && weekDays.includes(t.planned_date) && t.status === 'ВЫПОЛНЕНО').length}</b></p>
          </div>
          {weekDays.map((dayStr) => {
            const dayTasks = filtered.filter((t) => t.planned_date === dayStr);
            return (
              <div key={dayStr} className={`card space-y-2 ${dayStr === today ? 'border-ink border-2' : ''}`}>
                <div className="flex justify-between text-xs font-mono border-b border-border pb-1">
                  <span>{dayStr}</span>
                  <span>{dayTasks.length}</span>
                </div>
                <div className="space-y-1">
                  {dayTasks.map((t) => (
                    <div key={t.id} className="flex items-center gap-2 rounded-lg bg-surface-muted p-2 text-xs">{outcomeButton(t)}<button type="button" className="min-w-0 flex-1 text-left break-words hover:underline" onClick={()=>openEdit(t)}>[{t.priority}] {t.title}</button></div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {viewMode === 'month' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <button className="btn-secondary" onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth()-1, 1))} aria-label="Предыдущий месяц">←</button>
            <h2 className="font-semibold capitalize">{month.toLocaleDateString('ru-RU', {month:'long',year:'numeric'})}</h2>
            <button className="btn-secondary" onClick={() => setMonth(new Date(new Date().getFullYear(),new Date().getMonth(),1))}>Сегодня</button>
            <button className="btn-secondary" onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth()+1, 1))} aria-label="Следующий месяц">→</button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-xs">
            {['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d => <div key={d} className="text-center font-semibold">{d}</div>)}
            {Array.from({length:(month.getDay()+6)%7},(_,i)=><div key={'empty'+i}/>)}
            {Array.from({length:new Date(month.getFullYear(),month.getMonth()+1,0).getDate()},(_,i)=>{
              const dStr = String(month.getFullYear())+'-'+String(month.getMonth()+1).padStart(2,'0')+'-'+String(i+1).padStart(2,'0');
              const dTasks = filtered.filter(t=>t.planned_date===dStr);
              return <button type="button" key={dStr} onClick={()=>setSelectedDay(dStr)} className={'min-w-0 text-left border p-1.5 min-h-[84px] bg-white hover:bg-surface-muted '+(dStr===today?'border-ink border-2':'border-border')}>
                <div className="font-mono text-[11px] text-ink-muted mb-1">{i+1}</div>
                {dTasks.slice(0,3).map(t=><div key={t.id} className="truncate bg-surface-muted px-1 mb-0.5">{t.title}</div>)}
                {dTasks.length>3 && <div className="text-[10px] text-ink-muted">+ещё {dTasks.length-3}</div>}
              </button>;
            })}
          </div>
        </div>
      )}
      {selectedDay && !modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <section role="dialog" aria-modal="true" className="card w-full max-w-4xl max-h-[90vh] overflow-y-auto space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Задачи на {selectedDay}</h2>
              <button className="btn-primary" onClick={openNew}><Plus className="w-3.5 h-3.5"/> Новая задача</button>
              <button className="btn-secondary" onClick={()=>setSelectedDay(null)}>Закрыть</button>
            </div>
            {filtered.filter(t=>t.planned_date===selectedDay).map(renderTask)}
            {!filtered.some(t=>t.planned_date===selectedDay) && <p className="text-ink-muted">Нет задач по выбранным фильтрам.</p>}
          </section>
        </div>
      )}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={saveTask} className="card w-full max-w-lg space-y-3">
            <h2 className="text-base font-semibold">{editing ? 'Редактировать задачу' : 'Новая задача'}</h2>
            <input className="input" required placeholder="Текст задачи" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <SearchSelect options={spheres} value={form.sphere_id} placeholder="Сфера жизни" onChange={id=>setForm(f=>({...f,sphere_id:id,project_id:!id||projects.find(p=>p.id===f.project_id)?.sphere_id===id?f.project_id:''}))}/>
              <SearchSelect options={filteredProjectsForForm} value={form.project_id} placeholder="Проект / Микросфера" onChange={id=>setForm(f=>({...f,project_id:id,milestone_id:id===f.project_id?f.milestone_id:"",sphere_id:projects.find(p=>p.id===id)?.sphere_id||f.sphere_id}))}/>
              {form.project_id&&<label>Веха<select className="input" value={milestones.some(m=>m.id===form.milestone_id&&m.project_id===form.project_id)?form.milestone_id:""} onChange={e=>setForm(f=>({...f,milestone_id:e.target.value}))}><option value="">Без вехи</option>{milestones.filter(m=>m.project_id===form.project_id).map(m=><option key={m.id} value={m.id}>{m.title}</option>)}</select></label>}
            </div>
            <div className="flex gap-1">
              {PRIORITIES.map((p) => (
                <button type="button" key={p} onClick={() => setForm({ ...form, priority: p })} className={form.priority === p ? 'btn-primary flex-1 text-xs' : 'btn-secondary flex-1 text-xs'}>
                  {p}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as TaskStatus })}>
                {TASK_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <input type="date" className="input" value={form.planned_date} onChange={(e) => setForm({ ...form, planned_date: e.target.value })} />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[11px] text-ink-muted">Начало (GCal)</label>
                <input type="time" className="input" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} />
              </div>
              <div>
                <label className="text-[11px] text-ink-muted">Конец (GCal)</label>
                <input type="time" className="input" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} />
              </div>
              <div>
                <label className="text-[11px] text-ink-muted">Дедлайн</label>
                <input type="date" className="input" value={form.deadline_date} onChange={(e) => setForm({ ...form, deadline_date: e.target.value })} />
              </div>
            </div>
            <label className="block text-xs">Дата фактического выполнения<input type="date" className="input" value={form.completed_date} onChange={e=>setForm({...form,completed_date:e.target.value})}/></label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Отмена</button>
              <button type="submit" className="btn-primary">Сохранить</button>
            </div>
          </form>
        </div>
      )}
      <dialog ref={outcomeDialog} className="lm-outcome-dialog" aria-labelledby="lm-outcome-title" onCancel={e=>{e.preventDefault();if(!outcomeSaving)setOutcome(null);}} onClick={e=>{if(e.target===e.currentTarget&&!outcomeSaving)setOutcome(null);}}>
        {outcome&&<form onSubmit={saveOutcome} className="space-y-3 text-xs">
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 id="lm-outcome-title">Результат задачи</h2><p className="text-ink-muted mt-1 break-words">{outcome.title}</p></div><button type="button" className="btn-ghost p-1" aria-label="Закрыть" disabled={outcomeSaving} onClick={()=>setOutcome(null)}><X size={19}/></button></div>
          <label className="block">{outcome.status==='ВЫПОЛНЕНО'?'Дата выполнения':'Дата фиксации результата'}<input type="date" className="input mt-1" required max={localDay()} value={outcome.date} disabled={outcomeSaving} onChange={e=>setOutcome({...outcome,date:e.target.value})}/></label>
          <div className="flex gap-2">{[{label:'Сегодня',date:localDay()},{label:'Вчера',date:localDay(-1)}].map(d=><button type="button" key={d.label} aria-pressed={outcome.date===d.date} className={'lm-outcome-chip '+(outcome.date===d.date?'selected':'')} disabled={outcomeSaving} onClick={()=>setOutcome({...outcome,date:d.date})}>{d.label}</button>)}</div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Статус">{(['ВЫПОЛНЕНО','НЕ ВЫПОЛНЕНО'] as const).map(status=><button key={status} type="button" aria-pressed={outcome.status===status} className={'lm-outcome-chip '+(outcome.status===status?'selected':'')} disabled={outcomeSaving} onClick={()=>setOutcome({...outcome,status})}>{status==='ВЫПОЛНЕНО'?<Check size={15}/>:<X size={15}/>} {status==='ВЫПОЛНЕНО'?'ВЫПОЛНЕНО':'НЕВЫПОЛНЕНО'}</button>)}</div>
          {outcomeError&&<p role="alert" className="text-red-700">{outcomeError}</p>}
          <div className="flex justify-end gap-2 pt-1"><button type="button" className="btn-secondary" disabled={outcomeSaving} onClick={()=>setOutcome(null)}>Отмена</button><button type="submit" className="btn-primary" disabled={outcomeSaving}>{outcomeSaving?'Сохранение…':'Сохранить'}</button></div>
        </form>}
      </dialog>
    </Layout>
  );
};
