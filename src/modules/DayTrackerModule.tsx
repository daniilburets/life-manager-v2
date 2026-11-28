import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus } from 'lucide-react';
import { Layout } from '../components/Layout';
import { db, upsertLocal } from '../lib/db';
import { classifySleep, todayISO } from '../types/models';
import type { ShellProps } from '../types/shell';

export const DayTrackerModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const [tab, setTab] = useState<'card' | 'matrix' | 'streaks'>('matrix');
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [monthCursor, setMonthCursor] = useState(() => todayISO().slice(0, 7));

  const [sleepHours, setSleepHours] = useState('8');
  const [steps, setSteps] = useState('8000');
  const [weight, setWeight] = useState('');
  const [pulseAvg, setPulseAvg] = useState('');

  const habits = useLiveQuery(() => db.daily_habits.filter((h) => !h.is_deleted && h.is_active).toArray(), [], []);
  const logs = useLiveQuery(() => db.daily_habit_logs.filter((l) => !l.is_deleted && l.log_date.startsWith(monthCursor)).toArray(), [monthCursor], []);
  const streaks = useLiveQuery(() => db.abstinence_streaks.filter((s) => !s.is_deleted && !s.is_archived).toArray(), [], []);
  const bio = useLiveQuery(() => db.daily_biometrics.where('log_date').equals(selectedDate).first(), [selectedDate]);

  const [y, m] = monthCursor.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const dayList = Array.from({ length: daysInMonth }, (_, i) => `${monthCursor}-${String(i + 1).padStart(2, '0')}`);

  function shiftMonth(delta: number) {
    const d = new Date(y, m - 1 + delta, 1);
    setMonthCursor(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }

  async function toggleCell(habitId: string, dateStr: string) {
    const ex = logs.find((l) => l.habit_id === habitId && l.log_date === dateStr);
    if (ex) {
      await upsertLocal('daily_habit_logs', { ...ex, status: ex.status === 'done' ? 'skipped' : 'done' });
    } else {
      await upsertLocal('daily_habit_logs', { habit_id: habitId, log_date: dateStr, status: 'done' });
    }
  }

  async function addHabit() {
    const name = prompt('Название новой привычки:');
    if (!name?.trim()) return;
    await upsertLocal('daily_habits', { name: name.trim(), habit_type: 'boolean', points_weight: 1, is_active: true });
  }

  async function addStreak() {
    const title = prompt('Название аскезы / счетчика:');
    if (!title?.trim()) return;
    await upsertLocal('abstinence_streaks', {
      title: title.trim(),
      streak_type: 'abstinence',
      started_at: new Date().toISOString(),
      relapse_history: [],
      is_archived: false,
    });
  }

  async function saveBiometrics(e: React.FormEvent) {
    e.preventDefault();
    const sh = Number(sleepHours || 0);
    const st = Number(steps || 0);
    await upsertLocal('daily_biometrics', {
      ...(bio || {}),
      log_date: selectedDate,
      sleep_hours: sh,
      sleep_quality_label: classifySleep(sh),
      awake_hours: Number((24 - sh).toFixed(2)),
      steps: st,
      pulse_avg: pulseAvg ? Number(pulseAvg) : null,
      weight_kg: weight ? Number(weight) : null,
      calories_burned: Math.round(1650 + st * 0.04),
    });
    alert('Карточка дня сохранена.');
  }

  const sidebar = (
    <div className="space-y-2 text-xs">
      <button className={tab === 'matrix' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setTab('matrix')}>Матрица привычек</button>
      <button className={tab === 'card' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setTab('card')}>Карточка дня</button>
      <button className={tab === 'streaks' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setTab('streaks')}>Стрики и аскезы</button>
      <div className="border-t border-border pt-2 space-y-1.5">
        <button className="btn-secondary w-full" onClick={addHabit}><Plus className="w-3.5 h-3.5" /> Добавить привычку</button>
        <button className="btn-secondary w-full" onClick={addStreak}><Plus className="w-3.5 h-3.5" /> Новый стрик</button>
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

          <div className="card overflow-x-auto p-2">
            <table className="text-[11px] border-collapse w-full">
              <thead>
                <tr className="border-b border-ink">
                  <th className="text-left p-1 sticky left-0 bg-white min-w-[140px]">Привычка</th>
                  {dayList.map((d) => <th key={d} className="p-1 font-mono text-center">{d.slice(8)}</th>)}
                  <th className="p-1 font-mono text-right">%</th>
                </tr>
              </thead>
              <tbody>
                {habits.map((h) => {
                  const doneCount = dayList.filter((d) => logs.some((l) => l.habit_id === h.id && l.log_date === d && l.status === 'done')).length;
                  const pct = Math.round((doneCount / daysInMonth) * 100);
                  return (
                    <tr key={h.id} className="border-b border-border">
                      <td className="p-1 font-medium sticky left-0 bg-white">{h.name}</td>
                      {dayList.map((d) => {
                        const isDone = logs.some((l) => l.habit_id === h.id && l.log_date === d && l.status === 'done');
                        return (
                          <td key={d} className="p-0.5 text-center">
                            <button
                              type="button"
                              onClick={() => toggleCell(h.id, d)}
                              className={`w-5 h-5 border text-[10px] ${isDone ? 'bg-ink text-white border-ink' : 'bg-white border-border hover:border-ink'}`}
                            >
                              {isDone ? '✓' : ''}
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
                      const cnt = habits.filter((h) => logs.some((l) => l.habit_id === h.id && l.log_date === d && l.status === 'done')).length;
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
        <form onSubmit={saveBiometrics} className="card max-w-lg space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Карточка дня</h2>
            <input type="date" className="input w-40" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-ink-muted">Сон (часы)</label>
              <input type="number" step="0.1" className="input" value={sleepHours} onChange={(e) => setSleepHours(e.target.value)} />
              <p className="text-[11px] text-ink-muted mt-0.5">Оценка: {classifySleep(Number(sleepHours || 0))}</p>
            </div>
            <div>
              <label className="text-ink-muted">Шаги</label>
              <input type="number" className="input" value={steps} onChange={(e) => setSteps(e.target.value)} />
            </div>
            <div>
              <label className="text-ink-muted">Пульс (средний)</label>
              <input type="number" className="input" value={pulseAvg} onChange={(e) => setPulseAvg(e.target.value)} />
            </div>
            <div>
              <label className="text-ink-muted">Вес (кг)</label>
              <input type="number" step="0.1" className="input" value={weight} onChange={(e) => setWeight(e.target.value)} />
            </div>
          </div>
          <button type="submit" className="btn-primary">Сохранить биометрию</button>
        </form>
      )}

      {tab === 'streaks' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {streaks.map((s) => {
            const refTime = s.last_relapse_at || s.started_at;
            const days = Math.max(0, Math.floor((Date.now() - Date.parse(refTime)) / 86400000));
            return (
              <div key={s.id} className="card flex items-center justify-between text-xs">
                <div>
                  <p className="text-sm font-semibold">{s.title}</p>
                  <p className="font-mono text-lg font-bold mt-1">{days} дн.</p>
                </div>
                <button
                  className="btn-secondary text-xs"
                  onClick={() => upsertLocal('abstinence_streaks', { ...s, last_relapse_at: new Date().toISOString(), relapse_history: [...(s.relapse_history || []), new Date().toISOString()] })}
                >
                  Срыв / Сброс
                </button>
              </div>
            );
          })}
        </div>
      )}
    </Layout>
  );
};
