import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Play, Receipt, Smile, PackagePlus, AlertTriangle, CheckSquare, Clock, Folder, Wallet, CalendarDays, Sparkles, Gift } from 'lucide-react';
import { Layout } from '../components/Layout';
import { db, upsertLocal } from '../lib/db';
import { MOOD_LEVELS, todayISO } from '../types/models';
import type { ShellProps } from '../types/shell';

export const DashboardModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const today = todayISO();
  const [visible, setVisible] = useState({
    today: true,
    timer: true,
    habits: true,
    signals: true,
    summary: true,
    projects: true,
    finances: true,
    calendar: true,
  });

  const tasks = useLiveQuery(() => db.task.filter((t) => !t.is_deleted).toArray(), [], []);
  const habits = useLiveQuery(() => db.daily_habits.filter((h) => !h.is_deleted && h.is_active).toArray(), [], []);
  const habitLogs = useLiveQuery(() => db.daily_habit_logs.where('log_date').equals(today).filter((l) => !l.is_deleted).toArray(), [today], []);
  const timeLogs = useLiveQuery(() => db.accounting_time.filter((t) => !t.is_deleted && t.started_at.startsWith(today)).toArray(), [today], []);
  const moods = useLiveQuery(() => db.mood_logs.filter((m) => !m.is_deleted && m.logged_at.startsWith(today)).toArray(), [today], []);
  const food = useLiveQuery(() => db.food_diary.filter((f) => !f.is_deleted && f.eaten_at.startsWith(today)).toArray(), [today], []);
  const foodStock = useLiveQuery(() => db.food_stock.filter((f) => !f.is_deleted && f.status !== 'finished' && f.status !== 'discarded').toArray(), [], []);
  const consumables = useLiveQuery(() => db.inventory_items.filter((i) => !i.is_deleted && i.is_consumable).toArray(), [], []);
  const projects = useLiveQuery(() => db.projects.filter((p) => !p.is_deleted && p.entity_kind === 'project' && p.status === 'active').toArray(), [], []);
  const transactions = useLiveQuery(() => db.transactions.filter((t) => !t.is_deleted && t.occurred_at.startsWith(today) && t.tx_type === 'expense').toArray(), [today], []);

  const accounts = useLiveQuery(()=>db.accounts.filter(a=>!a.is_deleted&&!a.is_archived).toArray(),[],[]);
  const recent = useLiveQuery(()=>db.transactions.filter(t=>!t.is_deleted).reverse().sortBy('occurred_at'),[],[]);
  const weekLogs = useLiveQuery(()=>db.accounting_time.filter(t=>!t.is_deleted&&!!t.ended_at).toArray(),[],[]);
  const now=new Date();
  const localDate=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  const monday=new Date(now.getFullYear(),now.getMonth(),now.getDate()-((now.getDay()+6)%7));
  const weekDays=Array.from({length:7},(_,i)=>new Date(monday.getFullYear(),monday.getMonth(),monday.getDate()+i));
  const weekly=weekDays.map(d=>{const end=new Date(d.getFullYear(),d.getMonth(),d.getDate()+1);return weekLogs.reduce((a,l)=>a+Math.max(0,Math.min(Date.parse(l.ended_at||''),end.getTime())-Math.max(Date.parse(l.started_at),d.getTime()))/3600000,0);});
  const weekMax=Math.max(1,...weekly);
  const monthFirst=new Date(now.getFullYear(),now.getMonth(),1);
  const monthDays=new Date(now.getFullYear(),now.getMonth()+1,0).getDate();
  const monthOffset=(monthFirst.getDay()+6)%7;
  const todayTasks = tasks.filter((t) => t.planned_date === today);
  const overdueTasks = tasks.filter((t) => t.planned_date && t.planned_date < today && ['ЗАПЛАНИРОВАННО', 'В ПРОЦЕССЕ'].includes(t.status));
  const doneToday = todayTasks.filter((t) => t.status === 'ВЫПОЛНЕНО').length;

  const trackedHours = Number(
    (timeLogs.reduce((acc, s) => acc + (s.duration_sec || 0), 0) / 3600).toFixed(2)
  );
  const trackedPct = Math.min(100, Math.round((trackedHours / 24) * 100));

  const lowConsumables = consumables.filter((c) => c.quantity <= c.min_stock_threshold);
  const expiringFood = foodStock.filter((f) => {
    if (!f.expiration_date) return false;
    const diff = (Date.parse(f.expiration_date) - Date.parse(today)) / 86400000;
    return diff <= 3;
  });

  const latestMood = moods.sort((a, b) => b.logged_at.localeCompare(a.logged_at))[0];
  const moodMeta = latestMood ? MOOD_LEVELS.find((m) => m.score === latestMood.mood_score) : null;
  const kcalToday = Math.round(food.reduce((a, f) => a + Number(f.calories || 0), 0));
  const expToday = Math.round(transactions.reduce((a, t) => a + Number(t.amount || 0), 0));

  async function toggleHabitToday(habitId: string) {
    const existing = habitLogs.find((l) => l.habit_id === habitId);
    if (existing) {
      await upsertLocal('daily_habit_logs', { ...existing, status: existing.status === 'done' ? 'skipped' : 'done' });
    } else {
      await upsertLocal('daily_habit_logs', { habit_id: habitId, log_date: today, status: 'done' });
    }
  }

  async function toggleTaskDone(taskId: string) {
    const t = tasks.find((x) => x.id === taskId);
    if (!t) return;
    const nextStatus = t.status === 'ВЫПОЛНЕНО' ? 'ЗАПЛАНИРОВАННО' : 'ВЫПОЛНЕНО';
    await upsertLocal('task', {
      ...t,
      status: nextStatus,
      completed_date: nextStatus === 'ВЫПОЛНЕНО' ? today : null,
    });
  }

  const sidebar = (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Быстрый ввод</p>
        <button className="btn-primary w-full justify-start text-xs" onClick={() => shell.onSelectTab('tasks')}>
          <Plus className="w-3.5 h-3.5" /> Новая задача в Inbox
        </button>
        <button className="btn-secondary w-full justify-start text-xs" onClick={() => shell.onSelectTab('time')}>
          <Play className="w-3.5 h-3.5" /> Старт таймера
        </button>
        <button className="btn-secondary w-full justify-start text-xs" onClick={() => shell.onSelectTab('finances')}>
          <Receipt className="w-3.5 h-3.5" /> Расход / Умный чек
        </button>
        <button className="btn-secondary w-full justify-start text-xs" onClick={() => shell.onSelectTab('mood')}>
          <Smile className="w-3.5 h-3.5" /> Зафиксировать настроение
        </button>
        <button className="btn-secondary w-full justify-start text-xs" onClick={() => shell.onSelectTab('inventory')}>
          <PackagePlus className="w-3.5 h-3.5" /> Быстрый вброс вещи
        </button>
      </div>

      <div className="space-y-1.5 pt-3 border-t border-border">
        <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Видимость виджетов</p>
        {(
          [
            ['today', 'Сегодня (задачи)'],
            ['timer', 'Таймер и время'],
            ['habits', 'Привычки дня'],
            ['signals', 'Сигналы системы'],
            ['summary', 'Сводка дня'],
            ['projects', 'Активные проекты'],
            ['finances','Финансы'],
            ['calendar','Календарь'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={visible[key]}
              onChange={(e) => setVisible((v) => ({ ...v, [key]: e.target.checked }))}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </div>
  );

  return (
    <Layout {...shell} sidebarContent={sidebar}>
      <div className="lm-hero">
        <div><p className="lm-kicker mb-2">Личное пространство · Life Manager</p><h1>Панель управления</h1><p className="text-sm text-ink-muted mt-2 capitalize">{now.toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</p></div>
        <svg className="lm-hero-art" viewBox="0 0 340 150" fill="none" aria-hidden="true">
          <path d="M8 139H331" stroke="#9bb6ce" strokeWidth="1.5"/>
          <g stroke="#456c91" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
            <rect x="115" y="39" width="103" height="73" rx="8" fill="#d6e5f2"/><rect x="124" y="48" width="85" height="50" rx="5" fill="#527ba4"/><path d="M143 71h5m35 0h5m-34 12q9 9 18 0" stroke="#f7fbff" strokeWidth="3"/><path d="M155 112v10h23v-10" fill="#d6e5f2"/><rect x="107" y="122" width="118" height="15" rx="4" fill="#e5edf5"/><path d="M119 129h73m10 0h10"/>
            <path d="M57 138Q61 95 48 63M57 116q-23-14-28-31 24 1 28 31M59 104q23-19 34-13-7 19-34 22" fill="#b5cce0"/>
            <path d="M48 64c-31 3-35-23-17-27-11-22 15-30 25-9 20-18 37 4 20 19 22 11 4 32-19 19z" fill="#9dbedb"/><circle cx="49" cy="49" r="10" fill="#527ba4"/>
            <path d="M271 138Q264 91 279 47M270 116q-25-13-30-32 25 4 30 32M272 98q25-19 37-13-9 19-37 22" fill="#b5cce0"/>
            <path d="M278 48c-24 1-28-18-12-26-7-17 13-24 21-10 17-13 31 5 17 17 15 12 1 25-19 22z" fill="#9dbedb"/><circle cx="280" cy="34" r="8" fill="#527ba4"/>
            <path d="M25 113v12m-6-6h12M100 24v14m-7-7h14M236 47v12m-6-6h12M317 62v14m-7-7h14M94 94v10m-5-5h10" stroke="#7899b9"/>
          </g>
        </svg>
      </div>
      <div className="lm-dashboard grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
        {visible.today && (
          <section className="card space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="lm-widget-heading"><CheckSquare size={17}/> Задачи на сегодня</h2>
              <span className="badge font-mono">{doneToday}/{todayTasks.length}</span>
            </div>
            {todayTasks.length === 0 ? (
              <p className="text-xs text-ink-muted">На сегодня задач нет. Перейдите в «Задачи», чтобы добавить план.</p>
            ) : (
              <ul className="space-y-1.5">
                {todayTasks.slice(0, 6).map((t) => (
                  <li key={t.id} className="flex items-center gap-2 text-xs">
                    <input type="checkbox" checked={t.status === 'ВЫПОЛНЕНО'} onChange={() => toggleTaskDone(t.id)} />
                    <span className={t.status === 'ВЫПОЛНЕНО' ? 'line-through text-ink-muted flex-1' : 'flex-1'}>{t.title}</span>
                    <span className="badge">{t.priority}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {visible.timer && (
          <section className="card space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="lm-widget-heading"><Clock size={17}/> Время дня</h2>
              <span className="badge font-mono">{trackedHours} ч ({trackedPct}%)</span>
            </div>
            <div className="flex flex-wrap items-center gap-4"><div className="lm-ring relative"><svg viewBox="0 0 116 116" className="absolute inset-0 w-full h-full" aria-hidden="true"><circle cx="58" cy="58" r="48" fill="none" stroke="#dce8f2" strokeWidth="16"/><circle cx="58" cy="58" r="48" fill="none" stroke="#527ea8" strokeWidth="16" pathLength="100" strokeDasharray={trackedPct+' '+(100-trackedPct)} transform="rotate(-90 58 58)"/></svg><div className="lm-ring-inner relative"><b className="text-sm">{trackedHours} ч</b><span className="text-[10px] text-ink-muted">сегодня</span></div></div><div className="flex-1 min-w-[110px]"><p className="text-xs text-ink-muted mb-2">Эта неделя</p><div className="flex items-end gap-1 h-20">{weekly.map((h,i)=><div key={i} className="flex-1 flex flex-col items-center justify-end gap-1" title={h.toFixed(2)+' ч'}><div className="w-full rounded-t bg-accent" style={{height:Math.max(2,h/weekMax*60),opacity:.45+i*.07}}/><span className="text-[9px]">{['Пн','Вт','Ср','Чт','Пт','Сб','Вс'][i]}</span></div>)}</div></div></div>
            <button className="btn-secondary text-xs w-full" onClick={() => shell.onSelectTab('time')}>
              Открыть таймер и тайм-блоки
            </button>
          </section>
        )}

        {visible.habits && (
          <section className="card space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Привычки дня</h2>
              <span className="badge font-mono">
                {habitLogs.filter((l) => l.status === 'done').length}/{habits.length}
              </span>
            </div>
            {habits.length === 0 ? (
              <p className="text-xs text-ink-muted">Привычки не заведены. Добавьте их в «Трекер дня».</p>
            ) : (
              <div className="space-y-1.5">
                {habits.map((h) => {
                  const done = habitLogs.some((l) => l.habit_id === h.id && l.status === 'done');
                  return (
                    <label key={h.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input type="checkbox" checked={done} onChange={() => toggleHabitToday(h.id)} />
                      <span className={done ? 'line-through text-ink-muted' : ''}>{h.name}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {visible.signals && (
          <section className="card space-y-2">
            <div className="flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" />
              <h2 className="text-sm font-semibold">Сигналы системы</h2>
            </div>
            <ul className="text-xs space-y-1">
              <li>Просроченные задачи: <b className={overdueTasks.length ? 'text-red-700' : ''}>{overdueTasks.length}</b></li>
              <li>Дефицит расходников: <b className={lowConsumables.length ? 'text-amber-700' : ''}>{lowConsumables.length}</b></li>
              <li>Продукты ≤ 3 дня годности: <b className={expiringFood.length ? 'text-red-700' : ''}>{expiringFood.length}</b></li>
            </ul>
          </section>
        )}

        {visible.summary && (
          <section className="card space-y-2">
            <h2 className="text-sm font-semibold">Сводка дня</h2>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="border border-border p-2">
                <p className="text-ink-muted">Калории</p>
                <p className="font-mono font-semibold text-sm">{kcalToday} ккал</p>
              </div>
              <div className="border border-border p-2">
                <p className="text-ink-muted">Расходы</p>
                <p className="font-mono font-semibold text-sm">{expToday.toLocaleString('ru-RU')} ₽</p>
              </div>
              <div className="border border-border p-2 col-span-2 flex items-center justify-between">
                <span className="text-ink-muted">Настроение</span>
                {moodMeta ? (
                  <span className="flex items-center gap-1.5 font-medium">
                    <span className="inline-block w-3 h-3 rounded-full border border-ink" style={{ backgroundColor: moodMeta.hex }} />
                    {moodMeta.score}/7 — {moodMeta.label}
                  </span>
                ) : (
                  <span className="text-ink-muted">Не отмечено</span>
                )}
              </div>
            </div>
          </section>
        )}

        {visible.projects && (
          <section className="card space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="lm-widget-heading"><Folder size={17}/> Активные проекты</h2>
              <span className="badge font-mono">{projects.length}</span>
            </div>
            {projects.length === 0 ? (
              <p className="text-xs text-ink-muted">Нет активных проектов.</p>
            ) : (
              <div className="grid gap-2">{projects.slice(0,5).map(p=>{const linked=tasks.filter(t=>t.project_id===p.id);const done=linked.filter(t=>t.status==='ВЫПОЛНЕНО').length;const pct=linked.length?Math.round(done/linked.length*100):0;return <button key={p.id} onClick={()=>shell.onSelectTab('projects')} className="lm-mini-panel text-left flex gap-2 items-center"><div className="w-12 h-12 rounded-lg border border-border overflow-hidden shrink-0 flex items-center justify-center bg-white">{p.virtual_reward_image_url?<img alt={p.virtual_reward_title||'Награда'} src={p.virtual_reward_image_url} className="w-full h-full object-cover"/>:<Gift size={19}/>}</div><div className="min-w-0 flex-1"><p className="font-semibold text-xs truncate">{p.name}</p><p className="text-[10px] text-ink-muted">{done}/{linked.length} задач · {pct}%</p><div className="h-1.5 bg-white rounded-full mt-1"><div className="h-full rounded-full" style={{width:pct+'%',background:p.color_hex||'#527ea8'}}/></div></div></button>})}</div>
            )}
          </section>
        )}
        {visible.finances&&<section className="card space-y-3 xl:col-span-2"><div className="flex justify-between items-center"><h2 className="lm-widget-heading"><Wallet size={17}/> Финансы</h2><button className="btn-ghost text-xs" onClick={()=>shell.onSelectTab('finances')}>Открыть →</button></div><div className="grid sm:grid-cols-2 gap-3"><div className="space-y-2">{[...accounts].sort((a,b)=>Number(b.balance)*Number(b.fx_rate_to_rub||1)-Number(a.balance)*Number(a.fx_rate_to_rub||1)).slice(0,3).map(a=><div key={a.id} className="lm-mini-panel"><p className="text-xs text-ink-muted">{a.name}</p><p className="font-semibold font-mono">{Number(a.balance).toLocaleString('ru-RU')} {a.currency}</p></div>)}{!accounts.length&&<p className="text-xs text-ink-muted">Нет счетов</p>}</div><div className="min-w-0"><p className="text-xs font-semibold mb-2">Последние операции</p>{recent.slice(0,5).map(t=><div key={t.id} className="flex justify-between gap-2 border-b border-border py-2 text-xs"><span className="truncate">{t.title}</span><span className="font-mono whitespace-nowrap">{t.tx_type==='expense'?'−':t.tx_type==='income'?'+':''}{Number(t.amount).toLocaleString('ru-RU')} {t.currency}</span></div>)}{!recent.length&&<p className="text-xs text-ink-muted">Нет операций</p>}</div></div></section>}
        {visible.calendar&&<section className="card space-y-2"><div className="flex justify-between items-center"><h2 className="lm-widget-heading"><CalendarDays size={17}/> Календарь</h2><Sparkles size={16}/></div><p className="text-sm font-semibold capitalize">{now.toLocaleDateString('ru-RU',{month:'long',year:'numeric'})}</p><div className="grid grid-cols-7 gap-1 text-center text-xs">{['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(x=><span key={x} className="text-ink-muted">{x}</span>)}{Array.from({length:monthOffset},(_,i)=><span key={'empty'+i}/>)}{Array.from({length:monthDays},(_,i)=>{const date=localDate(new Date(now.getFullYear(),now.getMonth(),i+1));const count=tasks.filter(t=>t.planned_date===date).length;return <button type="button" key={date} title={date+': '+count+' задач'} onClick={()=>shell.onSelectTab('tasks')} className={'rounded-md p-1 '+(date===localDate(now)?'bg-accent text-white':'hover:bg-surface-muted')}><span>{i+1}</span><span className="block h-1">{count?'·':''}</span></button>})}</div></section>}
      </div>
    </Layout>
  );
};
