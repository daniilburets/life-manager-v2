import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Play, Receipt, Smile, PackagePlus, AlertTriangle } from 'lucide-react';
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
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-lg font-semibold">Дашборд дня</h1>
          <p className="text-xs text-ink-muted font-mono">{today}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
        {visible.today && (
          <section className="card space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Сегодня</h2>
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
              <h2 className="text-sm font-semibold">Время дня</h2>
              <span className="badge font-mono">{trackedHours} ч ({trackedPct}%)</span>
            </div>
            <div className="w-full h-2 bg-surface-muted border border-border">
              <div className="h-full bg-ink" style={{ width: `${trackedPct}%` }} />
            </div>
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
              <h2 className="text-sm font-semibold">Активные проекты</h2>
              <span className="badge font-mono">{projects.length}</span>
            </div>
            {projects.length === 0 ? (
              <p className="text-xs text-ink-muted">Нет активных проектов.</p>
            ) : (
              <ul className="space-y-1 text-xs">
                {projects.slice(0, 5).map((p) => (
                  <li key={p.id} className="flex justify-between border-b border-border/60 pb-1">
                    <span className="truncate">{p.name}</span>
                    <span className="font-mono text-ink-muted">{p.deadline_date || 'без срока'}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </Layout>
  );
};
