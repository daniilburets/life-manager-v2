import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Award, Flame, Edit2, Gift, Trash2 } from 'lucide-react';
import { SearchSelect } from '../components/SearchSelect';
import { Layout } from '../components/Layout';
import { RewardImage } from '../components/RewardImage';
import { db, upsertLocal, softDeleteLocal } from '../lib/db';
import { Project, ProjectMilestone, ProjectEntityKind, ProjectStatus, Task, TaskPriority, TaskStatus, PRIORITIES, TASK_STATUSES, todayISO } from '../types/models';
import type { ShellProps } from '../types/shell';
import { saveProject } from '../lib/projectRewards';

export const ProjectsModule: React.FC<{ shell: ShellProps; kind: ProjectEntityKind }> = ({ shell, kind }) => {
  const isProject = kind === 'project';
  const [viewMode, setViewMode] = useState<'cards' | 'list' | 'gantt' | 'graveyard'>('cards');
  const [statusFilter,setStatusFilter]=useState<ProjectStatus|'all'>('all');
  const [sphereFilter, setSphereFilter] = useState('');
  const [reward, setReward] = useState<{project: Project; title: string; url: string} | null>(null);
  const [tableFilters, setTableFilters] = useState<Record<string,string>>({});
  const [tableSort, setTableSort] = useState({key:'name', desc:false});
  const [ganttScale, setGanttScale] = useState(1);
  const [ganttDate, setGanttDate] = useState(() => new Date());
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [taskDraft, setTaskDraft] = useState<{ original: Task | null; milestone_id: string; title: string; priority: TaskPriority; status: TaskStatus; planned_date: string; deadline_date: string; start_time: string; end_time: string } | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [completionError, setCompletionError] = useState('');
  const [congrats, setCongrats] = useState<Project | null>(null);
  const [form, setForm] = useState({
    ideal_result: '', smart_description: '', project_comments: '',
    name: '',
    sphere_id: '',
    status: 'active' as ProjectStatus,
    start_date: new Date().toISOString().slice(0, 10),
    deadline_date: '',
    planned_budget_hours: '',
    planned_budget_money: '',
    reward_xp: '100',
    reward_sapphires: '5',
    color_hex: '#222222',
  });

  const projects = useLiveQuery(
    () => db.projects.filter((p) => !p.is_deleted && p.entity_kind === kind).toArray(),
    [kind],
    []
  );
  const spheres = useLiveQuery(() => db.sphere_of_life.filter((s) => !s.is_deleted && (kind==='microsphere'||!s.is_system)).sortBy('sort_order'), [kind], []);
  const tasks = useLiveQuery(() => db.task.filter((t) => !t.is_deleted).toArray(), [], []);
  const milestones = useLiveQuery(()=>db.project_milestones.filter(m=>!m.is_deleted).toArray(),[],[]);
  const [milestoneDraft,setMilestoneDraft]=useState<{original:ProjectMilestone|null;title:string;deadline:string}|null>(null);
  async function saveMilestone(){if(!editing||!milestoneDraft?.title.trim()||saving)return;setSaving(true);try{await upsertLocal("project_milestones",{is_completed:false,reward_xp:0,reward_sapphires:0,...milestoneDraft.original,project_id:editing.id,title:milestoneDraft.title.trim(),deadline_date:milestoneDraft.deadline||null});setMilestoneDraft(null);}catch(e){setError(String(e));}finally{setSaving(false);}}
  async function removeMilestone(m:ProjectMilestone){if(!confirm("Удалить веху? Задачи останутся в проекте."))return;try{await db.transaction("rw",db.task,db.project_milestones,db.sync_queue,async()=>{for(const t of await db.task.filter(t=>!t.is_deleted&&t.milestone_id===m.id).toArray())await upsertLocal("task",{...t,milestone_id:null});await softDeleteLocal("project_milestones",m.id);});}catch(e){setError(String(e));}}
  const timeLogs = useLiveQuery(() => db.accounting_time.filter((t) => !t.is_deleted).toArray(), [], []);

  const expenses=useLiveQuery(()=>db.transactions.filter(t=>!t.is_deleted&&t.tx_type==='expense').toArray(),[],[]);
  const statusOptions:[ProjectStatus|'all',string][]=[['all','Все'],['idea','Идеи'],['active','Активные'],['on_hold','На паузе'],['completed','Завершённые'],['cancelled','Отменённые'],['archived','Архив']];
  const scopedProjects=projects.filter(p=>!sphereFilter||p.sphere_id===sphereFilter);
  const filtered=scopedProjects.filter(p=>viewMode==='graveyard'?p.status==='cancelled':statusFilter==='all'?true:p.status===statusFilter);
  function actualHours(id:string){return timeLogs.filter(l=>l.project_id===id&&l.ended_at).reduce((sum,l)=>sum+Number(l.duration_sec||0),0)/3600;}
  function actualMoney(id:string){const totals=new Map<string,number>();for(const t of expenses.filter(t=>t.project_id===id)){totals.set(t.currency,(totals.get(t.currency)||0)+Number(t.amount));}return Array.from(totals).map(([currency,amount])=>amount.toLocaleString('ru-RU',{maximumFractionDigits:2})+' '+(currency==='RUB'?'₽':currency)).join(' · ')||'0 ₽';}

  function progress(id: string) {
    const linked = tasks.filter(t => t.project_id === id);
    const done = linked.filter(t => t.status === 'ВЫПОЛНЕНО').length;
    return {done,total:linked.length,pct:linked.length ? Math.round(done/linked.length*100):0};
  }
  function renderProgress(id: string) {
    const {done,total,pct}=progress(id);
    return <div className="space-y-1"><div className="flex justify-between text-xs"><span>Задачи: {done}/{total}</span><span>{pct}%</span></div><div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2.5 bg-surface-muted border border-border"><div className="h-full bg-ink" style={{width:pct+'%'}}/></div></div>;
  }
  async function removeProject(p: Project) {
    if (confirm('Удалить проект «'+p.name+'»? Задачи, время и финансовые записи сохранятся.')) await softDeleteLocal('projects',p.id);
  }
  async function saveReward(e: React.FormEvent) {
    e.preventDefault();
    if(!reward || saving) return;
    setSaving(true);
    try {
      await saveProject(reward.project.id,{virtual_reward_title:reward.title.trim()||null,virtual_reward_image_url:reward.url.trim()||null});
      setReward(null);
    } catch(e) { alert(e instanceof Error?e.message:'Ошибка сохранения'); } finally {setSaving(false);}
  }
  function actions(p:Project) {
    return <div className="flex gap-1"><button className="btn-ghost p-1" title="Редактировать" onClick={()=>openEdit(p)}><Edit2 size={14}/></button><button className="btn-ghost p-1" title="Виртуальная награда" onClick={()=>setReward({project:p,title:p.virtual_reward_title||'',url:p.virtual_reward_image_url||''})}><Gift size={14}/></button><button className="btn-ghost p-1" title="Удалить проект" onClick={()=>removeProject(p)}><Trash2 size={14}/></button></div>;
  }
  const columns: {key:string;label:string;value:(p:Project)=>string|number}[]=[
    {key:'name',label:'Проект',value:p=>p.name},{key:'sphere',label:'Сфера',value:p=>spheres.find(s=>s.id===p.sphere_id)?.name||''},
    {key:'status',label:'Статус',value:p=>p.status},{key:'start',label:'Начало',value:p=>p.start_date||''},{key:'deadline',label:'Дедлайн',value:p=>p.deadline_date||''},
    {key:'progress',label:'Прогресс (%)',value:p=>progress(p.id).pct},{key:'hours',label:'Часы (факт)',value:p=>Math.round(timeLogs.filter(l=>l.project_id===p.id).reduce((a,b)=>a+(b.duration_sec||0),0)/36)/100},
    {key:'budgetHours',label:'План часов',value:p=>p.planned_budget_hours??''},{key:'budgetMoney',label:'Бюджет ₽',value:p=>p.planned_budget_money??''},{key:'xp',label:'XP',value:p=>p.reward_xp},{key:'sapphires',label:'Сапфиры',value:p=>p.reward_sapphires},{key:'reward',label:'Виртуальная награда',value:p=>p.virtual_reward_title||''}
  ];
  const tableRows=filtered.filter(p=>columns.every(c=>String(c.value(p)).toLowerCase().includes((tableFilters[c.key]||'').toLowerCase()))).sort((a,b)=>{
    const c=columns.find(c=>c.key===tableSort.key)!;const x=c.value(a),y=c.value(b);return (tableSort.desc?-1:1)*(typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'ru',{numeric:true}));
  });
  const ganttStart=new Date(Date.UTC(ganttDate.getFullYear(),ganttScale===1?ganttDate.getMonth():0,1));
  const ganttEnd=new Date(Date.UTC(ganttStart.getUTCFullYear(),ganttStart.getUTCMonth()+ganttScale,1));
  const ganttTicks=Array.from({length:ganttScale===1?new Date(Date.UTC(ganttStart.getUTCFullYear(),ganttStart.getUTCMonth()+1,0)).getUTCDate():ganttScale===12?12:5},(_,i)=>ganttScale===1?new Date(ganttStart.getTime()+i*86400000):new Date(Date.UTC(ganttStart.getUTCFullYear(),ganttStart.getUTCMonth()+i*(ganttScale===12?1:12),1)));
  const ganttPercent=(d:number)=>100*(d-ganttStart.getTime())/(ganttEnd.getTime()-ganttStart.getTime());

  function openNew() {
    setEditing(null);
    setTaskDraft(null);
    setMilestoneDraft(null);
    setError('');
    setForm({ ideal_result: '', smart_description: '', project_comments: '', name: '', sphere_id: spheres[0]?.id || '', status: 'active', start_date: todayISO(), deadline_date: '', planned_budget_hours: '', planned_budget_money: '', reward_xp: '100', reward_sapphires: '5', color_hex: '#222222' });
    setModalOpen(true);
  }

  function openEdit(p: Project) {
    setEditing(p);
    setTaskDraft(null);
    setMilestoneDraft(null);
    setError('');
    setForm({ ideal_result: p.ideal_result||"", smart_description: p.smart_description||"", project_comments: p.project_comments||"", name: p.name, sphere_id: p.sphere_id, status: p.status, start_date: p.start_date || '', deadline_date: p.deadline_date || '', planned_budget_hours: String(p.planned_budget_hours ?? ''), planned_budget_money: String(p.planned_budget_money ?? ''), reward_xp: String(p.reward_xp ?? 0), reward_sapphires: String(p.reward_sapphires ?? 0), color_hex: p.color_hex || '#222222' });
    setModalOpen(true);
  }

  function openTask(t?: Task, milestoneId = "") {
    setError('');
    setTaskDraft({ original: t || null, milestone_id: t?.milestone_id || milestoneId, title: t?.title || '', priority: t?.priority || 'P3', status: t?.status || 'ЗАПЛАНИРОВАННО', planned_date: t ? t.planned_date || '' : todayISO(), deadline_date: t?.deadline_date || '', start_time: t?.start_time || '', end_time: t?.end_time || '' });
  }

  async function saveLinkedTask() {
    if (!editing || !taskDraft || !taskDraft.title.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      const current = taskDraft.original ? await db.task.get(taskDraft.original.id) : null;
      if (taskDraft.original && (!current || current.is_deleted)) throw new Error('Задача больше не существует');
      await upsertLocal<Task>('task', {
        ...(current || {}), title: taskDraft.title.trim(), project_id: editing.id, milestone_id: taskDraft.milestone_id || null,
        sphere_id: current?.sphere_id ?? editing.sphere_id, priority: taskDraft.priority, status: taskDraft.status,
        planned_date: taskDraft.planned_date || null, deadline_date: taskDraft.deadline_date || null,
        start_time: taskDraft.start_time || null, end_time: taskDraft.end_time || null,
        completed_date: taskDraft.status === 'ВЫПОЛНЕНО' ? current?.completed_date || todayISO() : null,
      });
      setTaskDraft(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось сохранить задачу'); }
    finally { setSaving(false); }
  }

  async function saveItem(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.sphere_id) return;
    if (saving) return;
    if (!/^#[0-9a-fA-F]{6}$/.test(form.color_hex)) { setError('Введите HEX в формате #RRGGBB'); return; }
    if (isProject && form.start_date && form.deadline_date && form.deadline_date < form.start_date) { setError('Дедлайн раньше даты начала'); return; }
    setSaving(true);
    setError('');
    try {
    const result = await saveProject(editing?.id, {
      ...(isProject?{ideal_result:form.ideal_result,smart_description:form.smart_description,project_comments:form.project_comments}:{}),
      name: form.name.trim(),
      entity_kind: kind,
      sphere_id: form.sphere_id,
      status: form.status,
      start_date: isProject ? form.start_date || null : null,
      deadline_date: isProject ? form.deadline_date || null : null,
      planned_budget_hours: isProject && form.planned_budget_hours ? Number(form.planned_budget_hours) : null,
      planned_budget_money: isProject && form.planned_budget_money ? Number(form.planned_budget_money) : null,
      decay_threshold_days: editing?.decay_threshold_days ?? 30,
      reward_xp: isProject ? Number(form.reward_xp || 0) : 0,
      reward_sapphires: isProject ? Number(form.reward_sapphires || 0) : 0,
      color_hex: form.color_hex,
    });
    setModalOpen(false);
    if(result.awarded)setCongrats(result.project);
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось сохранить запись'); }
    finally { setSaving(false); }
  }

  async function completeProject(p: Project) {
    if(saving)return;
    setSaving(true);setCompletionError('');
    try {
      const result=await saveProject(p.id,{status:'completed'});
      if(result.awarded)setCongrats(result.project);
    } catch(e) { setCompletionError(e instanceof Error?e.message:'Не удалось завершить проект'); }
    finally { setSaving(false); }
  }

  const sidebar = (
    <div className="space-y-3 text-xs">
      <button
        className="btn-primary w-full"
        onClick={openNew}
      >
        <Plus className="w-3.5 h-3.5" /> {isProject ? 'Новый проект' : 'Новая микросфера'}
      </button>

      {isProject && (
        <div className="space-y-1">
          <p className="font-semibold uppercase text-ink-muted">Режим</p>
          {(
            [
              ['cards', 'Карточки'],
              ['list', 'Таблица'],
              ['gantt', 'Диаграмма Ганта'],
              ['graveyard', 'Кладбище проектов'],
            ] as const
          ).map(([m, label]) => (
            <button key={m} onClick={() => {setViewMode(m);if(m==='graveyard')setStatusFilter('cancelled');else if(viewMode==='graveyard')setStatusFilter('all');}} className={viewMode === m ? 'btn-primary w-full text-xs' : 'btn-secondary w-full text-xs'}>
              {label}
            </button>
          ))}
        </div>
      )}

      {isProject&&<div className="space-y-1"><p className="font-semibold uppercase text-ink-muted mb-1">Статусы</p>{statusOptions.map(([key,label])=><button type="button" key={key} aria-pressed={statusFilter===key} className={(statusFilter===key?'btn-primary':'btn-secondary')+' w-full justify-between text-left gap-2'} onClick={()=>{setStatusFilter(key);if(viewMode==='graveyard'&&key!=='cancelled')setViewMode('cards');}}><span>{label}</span><span className="lm-status-count">{scopedProjects.filter(p=>key==='all'||p.status===key).length}</span></button>)}</div>}
      <div>
        <p className="font-semibold uppercase text-ink-muted mb-1">Сфера жизни</p>
        <SearchSelect options={spheres} value={sphereFilter} onChange={setSphereFilter} placeholder="Все сферы"/>
      </div>
    </div>
  );

  return (
    <Layout {...shell} sidebarContent={sidebar}>
      {completionError&&<p role="alert" className="mb-3 text-red-700">{completionError}</p>}
      <h1 className="text-lg font-semibold mb-3">
        {isProject ? 'Трекер проектов (конечные цели)' : 'Трекер микросфер (постоянные подкатегории без дедлайна)'}
      </h1>

      {!isProject ? (
        <div className="space-y-4">
          {spheres.filter((s) => !sphereFilter || s.id === sphereFilter).map((sp) => {
            const list = filtered.filter((m) => m.sphere_id === sp.id);
            return (
              <div key={sp.id} className="card space-y-2">
                <div className="flex justify-between items-center border-b border-border pb-1">
                  <h2 className="text-sm font-semibold">{sp.name}</h2>
                  <span className="badge font-mono">{list.length}</span>
                </div>
                {list.length === 0 ? (
                  <p className="text-xs text-ink-muted">Микросфер пока нет.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {list.map((ms) => {
                      const msTasks = tasks.filter((t) => t.project_id === ms.id && t.status !== 'ВЫПОЛНЕНО').length;
                      const msHours = timeLogs.filter((l) => l.project_id === ms.id).reduce((a, b) => a + (b.duration_sec || 0), 0) / 3600;
                      return (
                        <div key={ms.id} className="border border-border p-2.5 text-xs flex justify-between items-center">
                          <div>
                            <p className="font-medium">{ms.name}</p>
                            <p className="text-ink-muted font-mono">Задач: {msTasks} · {msHours.toFixed(1)}ч</p>
                          </div>
                          <div className="flex items-center gap-2"><input type="color" aria-label={"Цвет "+ms.name} title="Изменить цвет" className="lm-sphere-color" value={/^#[0-9a-fA-F]{6}$/.test(ms.color_hex||"")?ms.color_hex!:"#222222"} onChange={e=>{void upsertLocal("projects",{...ms,color_hex:e.target.value});}}/><button type="button" className="btn-ghost p-1" title="Редактировать микросферу" aria-label="Редактировать микросферу" onClick={() => openEdit(ms)}><Edit2 className="w-3.5 h-3.5" /></button></div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : viewMode === 'list' ? (
        <div className="card overflow-x-auto"><table className="w-full text-xs border-collapse"><thead><tr>{columns.map(c=><th key={c.key} className="p-2 text-left"><button onClick={()=>setTableSort({key:c.key,desc:tableSort.key===c.key?!tableSort.desc:false})}>{c.label} {tableSort.key===c.key?(tableSort.desc?'↓':'↑'): '↕'}</button><input className="input min-w-[90px] mt-1" aria-label={'Фильтр '+c.label} placeholder="Фильтр" value={tableFilters[c.key]||''} onChange={e=>setTableFilters({...tableFilters,[c.key]:e.target.value})}/></th>)}<th>Действия</th></tr></thead><tbody>{tableRows.map(p=><tr key={p.id} className="border-t border-border">{columns.map(c=><td key={c.key} className="p-2">{c.key==='name'?<button className="text-left hover:underline" onClick={()=>openEdit(p)}>{p.name}</button>:c.value(p)}</td>)}<td>{actions(p)}</td></tr>)}</tbody></table></div>
      ) : viewMode === 'gantt' ? (
        <div className="card space-y-3 overflow-x-auto">
          <div className="flex flex-wrap gap-2 items-center"><button className="btn-secondary" onClick={()=>setGanttDate(new Date(ganttStart.getUTCFullYear(),ganttStart.getUTCMonth()-ganttScale,1))}>←</button><b>{ganttStart.toISOString().slice(0,10)} — {new Date(ganttEnd.getTime()-86400000).toISOString().slice(0,10)}</b><button className="btn-secondary" onClick={()=>setGanttDate(new Date(ganttStart.getUTCFullYear(),ganttStart.getUTCMonth()+ganttScale,1))}>→</button><button className="btn-secondary" onClick={()=>setGanttDate(new Date())}>Сегодня</button>{[[1,'Месяц'],[12,'Год'],[60,'5 лет']].map(([n,label])=><button key={n} className={ganttScale===n?'btn-primary':'btn-secondary'} onClick={()=>setGanttScale(Number(n))}>{label}</button>)}</div>
          <div className="min-w-[760px] text-xs"><div className="flex"><div className="w-48 shrink-0">Проект</div><div className="relative flex-1 h-8 border border-border">{ganttTicks.map(d=><span key={d.toISOString()} className="absolute text-[10px]" style={{left:ganttPercent(d.getTime())+'%'}}>{ganttScale===1?d.getUTCDate():ganttScale===12?d.toLocaleDateString('ru-RU',{month:'short',timeZone:'UTC'}):d.getUTCFullYear()}</span>)}</div></div>
          {filtered.map(p=>{const start=Date.parse(p.start_date||''),end=Date.parse(p.deadline_date||'')+86400000;const left=Math.max(0,ganttPercent(start)),right=Math.min(100,ganttPercent(end));return <div className="flex border-b border-border" key={p.id}><button className="w-48 shrink-0 text-left p-2 truncate" onClick={()=>openEdit(p)}>{p.name}</button><div className="relative flex-1 h-10">{ganttTicks.map(d=><div key={d.toISOString()} className="absolute h-full border-l border-border" style={{left:ganttPercent(d.getTime())+'%'}}/>)}{Number.isFinite(left)&&Number.isFinite(right)&&right>left?<button title={p.name+' '+p.start_date+' — '+p.deadline_date} onClick={()=>openEdit(p)} className="absolute top-2 h-6 rounded overflow-hidden text-white text-left px-1" style={{left:left+'%',width:(right-left)+'%',backgroundColor:p.color_hex||'#222222'}}>{progress(p.id).pct}%</button>:(!p.start_date||!p.deadline_date)&&<span className="absolute top-2 text-ink-muted">Нет дат</span>}</div></div>})}</div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filtered.map((p) => {
            const pTasks = tasks.filter((t) => t.project_id === p.id);
            const doneCount = pTasks.filter((t) => t.status === 'ВЫПОЛНЕНО').length;
            const spentHours = timeLogs.filter((l) => l.project_id === p.id).reduce((a, b) => a + (b.duration_sec || 0), 0) / 3600;
            const lastAct = timeLogs.filter((l) => l.project_id === p.id).map((l) => l.started_at).sort().pop() || p.updated_at;
            const daysIdle = Math.floor((Date.now() - Date.parse(lastAct)) / 86400000);
            const decaying = p.status === 'active' && daysIdle > (p.decay_threshold_days || 30);

            return (
              <div key={p.id} className={`card space-y-2 text-xs ${decaying ? 'border-red-600' : ''}`}>
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <h2 className="text-sm font-semibold">{p.name}</h2>
                    <p className="text-ink-muted">{spheres.find((s) => s.id === p.sphere_id)?.name}</p>
                  </div>
                  <div><span className="badge font-mono">{p.status}</span>{actions(p)}</div>
                </div>
                {renderProgress(p.id)}
                <div className="flex items-center gap-2"><button type="button" className="w-16 h-16 shrink-0 border border-border bg-surface-muted overflow-hidden flex items-center justify-center" title="Назначить виртуальную награду" onClick={()=>setReward({project:p,title:p.virtual_reward_title||'',url:p.virtual_reward_image_url||''})}>{p.virtual_reward_image_url?<img src={p.virtual_reward_image_url} alt={p.virtual_reward_title||"Награда"} className="w-full h-full object-cover"/>:<Gift size={20}/>}</button><div><p className="text-ink-muted">Виртуальная награда</p><p>{p.virtual_reward_title||"Не назначена"}</p></div></div>
                {decaying && (
                  <p className="text-red-700 flex items-center gap-1 font-medium">
                    <Flame className="w-3.5 h-3.5" /> Остывание: {daysIdle} дн. без активности
                  </p>
                )}
                <div className="font-mono text-ink-muted space-y-0.5">
                  <p>Задачи: {doneCount}/{pTasks.length} · Дедлайн: {p.deadline_date || '—'}</p>
                  <p>Время: {spentHours.toFixed(1)}ч {p.planned_budget_hours ? `/ ${p.planned_budget_hours}ч` : ''}</p>
                  <p>Награда: +{p.reward_xp} XP · +{p.reward_sapphires} 💎</p>
                </div>
                {p.status === 'active' && (
                  <button className="btn-secondary w-full text-xs" disabled={saving} onClick={() => void completeProject(p)}>
                    <Award className="w-3.5 h-3.5" /> Завершить проект и получить награду
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-label="Проект или микросфера" className={`card w-full max-h-[90vh] overflow-y-auto text-xs ${editing ? 'max-w-5xl' : 'max-w-md'}`}>
          <h2 className="text-base font-semibold mb-3">{editing ? (isProject ? 'Редактировать проект' : 'Редактировать микросферу') : (isProject ? 'Новый проект' : 'Новая микросфера')}</h2>
          <div className={editing ? 'grid grid-cols-1 md:grid-cols-2 gap-4' : ''}>
          <form onSubmit={saveItem} className="space-y-3">
            <textarea rows={2} className="input lm-project-name resize-y" required placeholder="Название" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <SearchSelect options={spheres} value={form.sphere_id} onChange={id=>setForm({...form,sphere_id:id})} placeholder="Выберите сферу"/>
            {isProject && editing && (
              <figure className="min-w-0 space-y-2">
                <figcaption className="break-words text-xs text-ink-muted">
                  Виртуальная награда: {editing.virtual_reward_title || (editing.virtual_reward_image_url ? editing.name : 'не назначена')}
                </figcaption>
                <RewardImage src={editing.virtual_reward_image_url} alt={editing.virtual_reward_title || 'Виртуальная награда'} className={editing.virtual_reward_image_url ? 'aspect-square w-full max-w-[320px]' : 'h-16 w-full'} />
              </figure>
            )}
            {isProject && (
              <>
                <label className="block">Статус
                  <select className="input" aria-label="Статус проекта" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ProjectStatus })}>
                    {([['idea','Идея'],['active','Активный'],['on_hold','На паузе'],['completed','Завершён'],['cancelled','Отменён'],['archived','В архиве']] as const).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                {([["ideal_result","ИКР — идеальный конечный результат",4],["smart_description","Описание по SMART",5],["project_comments","Комментарии к проекту",9]] as const).map(([key,label,rows])=><label key={key} className="block">{label}<textarea className="input w-full" rows={rows} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-ink-muted">Дата старта</label>
                    <input type="date" className="input" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-ink-muted">Дедлайн</label>
                    <input type="date" className="input" value={form.deadline_date} onChange={(e) => setForm({ ...form, deadline_date: e.target.value })} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs">Бюджет времени (часы)<input type="number" step="0.01" min="0" className="input" placeholder="Бюджет часов" value={form.planned_budget_hours} onChange={(e) => setForm({ ...form, planned_budget_hours: e.target.value })} /></label>
                  <label className="block text-xs">Денежный бюджет (₽)<input type="number" step="0.01" min="0" className="input" placeholder="Бюджет ₽" value={form.planned_budget_money} onChange={(e) => setForm({ ...form, planned_budget_money: e.target.value })} /></label>
                </div>
                <div className="grid grid-cols-2 gap-2"><div className="rounded-lg bg-surface-muted p-2"><p className="text-ink-muted text-xs">Фактическое время</p><b>{editing?actualHours(editing.id).toLocaleString('ru-RU',{maximumFractionDigits:2}):'0'} ч</b></div><div className="rounded-lg bg-surface-muted p-2"><p className="text-ink-muted text-xs">Фактические расходы</p><b>{editing?actualMoney(editing.id):'0 ₽'}</b></div></div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs">Награда XP<input type="number" step="0.01" min="0" className="input" placeholder="Награда XP" value={form.reward_xp} onChange={(e) => setForm({ ...form, reward_xp: e.target.value })} /></label>
                  <label className="block text-xs">Награда сапфиров<input type="number" step="0.01" min="0" className="input" placeholder="Награда Сапфиры" value={form.reward_sapphires} onChange={(e) => setForm({ ...form, reward_sapphires: e.target.value })} /></label>
                </div>
              </>
            )}
            <div className="flex items-center gap-2">
              <label className="text-ink-muted">Цвет тайм-блоков:</label>
              <input aria-label="Палитра цвета" type="color" value={/^#[0-9a-fA-F]{6}$/.test(form.color_hex) ? form.color_hex : '#222222'} onChange={(e) => setForm({ ...form, color_hex: e.target.value })} />
              <input aria-label="HEX" className="input font-mono w-28" pattern="#[0-9a-fA-F]{6}" value={form.color_hex} onChange={(e) => setForm({ ...form, color_hex: e.target.value })} />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" disabled={saving} className="btn-secondary" onClick={() => { setModalOpen(false); setTaskDraft(null); }}>Отмена</button>
              <button type="submit" disabled={saving || !!taskDraft} className="btn-primary">Сохранить</button>
            </div>
          </form>
          {editing && <section className="border-t md:border-t-0 md:border-l border-border pt-3 md:pt-0 md:pl-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-sm">Задачи ({tasks.filter(t => t.project_id === editing.id).length})</h3>
              <button type="button" disabled={saving || !!taskDraft} className="btn-secondary" onClick={() => openTask()}><Plus className="w-3.5 h-3.5" /> Новая задача</button>
            </div>
            {renderProgress(editing.id)}
            {isProject&&<><button type="button" className="btn-secondary" onClick={()=>setMilestoneDraft({original:null,title:"",deadline:""})}>+ Новая веха</button>{milestoneDraft&&<div className="border border-border p-3 space-y-2"><input className="input" placeholder="Название вехи" value={milestoneDraft.title} onChange={e=>setMilestoneDraft({...milestoneDraft,title:e.target.value})}/><label>Срок<input type="date" className="input" value={milestoneDraft.deadline} onChange={e=>setMilestoneDraft({...milestoneDraft,deadline:e.target.value})}/></label><div className="flex gap-2"><button type="button" className="btn-primary" disabled={saving} onClick={saveMilestone}>Сохранить веху</button><button type="button" className="btn-secondary" onClick={()=>setMilestoneDraft(null)}>Отмена</button></div></div>}</> }
            {taskDraft && <div className="border border-border p-3 space-y-2">
              <h4 className="font-semibold">{taskDraft.original ? 'Редактировать задачу' : 'Новая задача'}</h4>
              <input className="input" placeholder="Название задачи" value={taskDraft.title} onChange={e => setTaskDraft({...taskDraft,title:e.target.value})}/>
              {isProject&&<label>Веха<select className="input" value={taskDraft.milestone_id} onChange={e=>setTaskDraft({...taskDraft,milestone_id:e.target.value})}><option value="">Без вехи</option>{milestones.filter(m=>m.project_id===editing.id).map(m=><option key={m.id} value={m.id}>{m.title}</option>)}</select></label>}
              <div className="grid grid-cols-2 gap-2">
                <select aria-label="Приоритет" className="input" value={taskDraft.priority} onChange={e => setTaskDraft({...taskDraft,priority:e.target.value as TaskPriority})}>{PRIORITIES.map(p => <option key={p}>{p}</option>)}</select>
                <select aria-label="Статус задачи" className="input" value={taskDraft.status} onChange={e => setTaskDraft({...taskDraft,status:e.target.value as TaskStatus})}>{TASK_STATUSES.map(t => <option key={t}>{t}</option>)}</select>
                <label>Планируемая дата<input className="input" type="date" value={taskDraft.planned_date} onChange={e => setTaskDraft({...taskDraft,planned_date:e.target.value})}/></label>
                <label>Дедлайн<input className="input" type="date" value={taskDraft.deadline_date} onChange={e => setTaskDraft({...taskDraft,deadline_date:e.target.value})}/></label>
                <label>Начало<input className="input" type="time" value={taskDraft.start_time} onChange={e => setTaskDraft({...taskDraft,start_time:e.target.value})}/></label>
                <label>Конец<input className="input" type="time" value={taskDraft.end_time} onChange={e => setTaskDraft({...taskDraft,end_time:e.target.value})}/></label>
              </div>
              <div className="flex justify-end gap-2"><button type="button" disabled={saving} className="btn-secondary" onClick={() => setTaskDraft(null)}>Отмена</button><button type="button" disabled={saving || !taskDraft.title.trim()} className="btn-primary" onClick={saveLinkedTask}>Сохранить задачу</button></div>
            </div>}
            <div className="space-y-2">
              {[...(isProject?milestones.filter(m=>m.project_id===editing.id):[]),null].map(m=>{
                const linked=tasks.filter(t=>t.project_id===editing.id&&(m?t.milestone_id===m.id:!isProject||!milestones.some(x=>x.project_id===editing.id&&x.id===t.milestone_id)));
                const done=linked.filter(t=>t.status==='ВЫПОЛНЕНО').length;
                return <details key={m?.id||'none'} className="border border-border rounded-md p-2" open={m?undefined:true}>
                  <summary className="cursor-pointer font-semibold">{m?.title||'Без вехи'} · {done}/{linked.length}{m?.deadline_date?' · '+m.deadline_date:''}</summary>
                  {m&&<div className="flex flex-wrap gap-1 my-2"><button type="button" className="btn-secondary" onClick={()=>setMilestoneDraft({original:m,title:m.title,deadline:m.deadline_date||''})}>Изменить</button><button type="button" className="btn-secondary" disabled={saving} onClick={()=>removeMilestone(m)}>Удалить</button><button type="button" className="btn-secondary" disabled={saving||!!taskDraft} onClick={()=>openTask(undefined,m.id)}>+ Задача</button></div>}
                  {linked.map(t=><button key={t.id} type="button" disabled={saving||!!taskDraft} onClick={()=>openTask(t)} className="w-full text-left border border-border p-2 mt-1 hover:bg-surface-muted"><span className={t.status==='ВЫПОЛНЕНО'?'line-through':'font-medium'}>{t.title}</span><span className="block text-ink-muted">{t.priority} · {t.status}{t.planned_date?' · '+t.planned_date:''}</span></button>)}
                  {!linked.length&&<p className="text-ink-muted py-2">Задач пока нет.</p>}
                </details>;
              })}
            </div>
          </section>}
          </div>
          {error && <p role="alert" className="text-red-700 mt-2">{error}</p>}
          </div>
        </div>
      )}

      {reward && <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"><form onSubmit={saveReward} className="card max-w-lg w-full max-h-[90vh] overflow-y-auto space-y-3"><h2 className="break-words font-semibold">Виртуальная награда: {reward.project.name}</h2><label>Название<input className="input" value={reward.title} onChange={e=>setReward({...reward,title:e.target.value})}/></label><label>URL изображения<input type="url" className="input" value={reward.url} onChange={e=>setReward({...reward,url:e.target.value})}/></label>{reward.url.trim() && <RewardImage src={reward.url.trim()} alt={reward.title || "Предпросмотр награды"} className="mx-auto aspect-square w-full max-w-[320px]" />}<div className="flex justify-end gap-2"><button type="button" disabled={saving} className="btn-secondary" onClick={()=>setReward(null)}>Отмена</button><button disabled={saving} className="btn-primary">Сохранить</button></div></form></div>}
      {congrats && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="card max-w-sm w-full text-center space-y-3">
            <Award className="w-10 h-10 mx-auto" />
            <h2 className="text-base font-semibold">Проект завершен!</h2>
            <p className="text-sm">{congrats.name}</p>{congrats.virtual_reward_title && <p>{congrats.virtual_reward_title}</p>}{congrats.virtual_reward_image_url && <img className="max-h-48 mx-auto object-contain" alt={congrats.virtual_reward_title||"Виртуальная награда"} src={congrats.virtual_reward_image_url}/>}
            <p className="font-mono text-sm">Начислено: +{congrats.earned_reward?.xp??0} XP · +{congrats.earned_reward?.sapphires??0} 💎</p>
            <button className="btn-primary w-full" onClick={() => setCongrats(null)}>Отлично</button>
          </div>
        </div>
      )}
    </Layout>
  );
};
