import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Play, Square, RotateCcw } from 'lucide-react';
import { Layout } from '../components/Layout';
import { db, upsertLocal } from '../lib/db';
import { AccountingTime, todayISO } from '../types/models';
import type { ShellProps } from '../types/shell';

export const TimeTrackerModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const [mode, setMode] = useState<'timer' | 'analytics'>('timer');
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

  const today = todayISO();
  const hoursBySphere = useMemo(() => {
    const map: Record<string, number> = {};
    for (const l of logs) {
      if (!l.started_at.startsWith(today) || !l.duration_sec) continue;
      map[l.sphere_id] = (map[l.sphere_id] || 0) + l.duration_sec / 3600;
    }
    return map;
  }, [logs, today]);

  const totalTodayHours = Object.values(hoursBySphere).reduce((a, b) => a + b, 0);

  const sidebar = (
    <div className="space-y-2 text-xs">
      <button className={mode === 'timer' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setMode('timer')}>
        Таймер и лента
      </button>
      <button className={mode === 'analytics' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setMode('analytics')}>
        Аналитика по сферам
      </button>
      <div className="border-t border-border pt-2 font-mono">
        <p className="text-ink-muted">Отслежено сегодня:</p>
        <p className="text-sm font-semibold">{totalTodayHours.toFixed(2)} ч ({Math.min(100, Math.round((totalTodayHours / 24) * 100))}%)</p>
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
    </Layout>
  );
};
