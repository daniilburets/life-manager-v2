import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Award, Flame } from 'lucide-react';
import { Layout } from '../components/Layout';
import { db, upsertLocal, adjustGameMetric } from '../lib/db';
import { Project, ProjectEntityKind, ProjectStatus } from '../types/models';
import type { ShellProps } from '../types/shell';

export const ProjectsModule: React.FC<{ shell: ShellProps; kind: ProjectEntityKind }> = ({ shell, kind }) => {
  const isProject = kind === 'project';
  const [viewMode, setViewMode] = useState<'cards' | 'list' | 'gantt' | 'graveyard'>('cards');
  const [sphereFilter, setSphereFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [congrats, setCongrats] = useState<Project | null>(null);
  const [form, setForm] = useState({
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
  const spheres = useLiveQuery(() => db.sphere_of_life.filter((s) => !s.is_deleted && !s.is_system).sortBy('sort_order'), [], []);
  const tasks = useLiveQuery(() => db.task.filter((t) => !t.is_deleted).toArray(), [], []);
  const timeLogs = useLiveQuery(() => db.accounting_time.filter((t) => !t.is_deleted).toArray(), [], []);

  const filtered = projects.filter((p) => {
    if (sphereFilter && p.sphere_id !== sphereFilter) return false;
    if (viewMode === 'graveyard') return p.status === 'cancelled';
    return p.status !== 'cancelled';
  });

  async function createItem(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.sphere_id) return;
    await upsertLocal<Project>('projects', {
      name: form.name.trim(),
      entity_kind: kind,
      sphere_id: form.sphere_id,
      status: form.status,
      start_date: isProject ? form.start_date || null : null,
      deadline_date: isProject ? form.deadline_date || null : null,
      planned_budget_hours: isProject && form.planned_budget_hours ? Number(form.planned_budget_hours) : null,
      planned_budget_money: isProject && form.planned_budget_money ? Number(form.planned_budget_money) : null,
      decay_threshold_days: 30,
      reward_xp: isProject ? Number(form.reward_xp || 0) : 0,
      reward_sapphires: isProject ? Number(form.reward_sapphires || 0) : 0,
      color_hex: form.color_hex,
    });
    setModalOpen(false);
  }

  async function completeProject(p: Project) {
    await upsertLocal('projects', { ...p, status: 'completed' });
    if (p.reward_xp) await adjustGameMetric('xp', p.reward_xp);
    if (p.reward_sapphires) await adjustGameMetric('sapphires', p.reward_sapphires);
    setCongrats(p);
  }

  const sidebar = (
    <div className="space-y-3 text-xs">
      <button
        className="btn-primary w-full"
        onClick={() => {
          setForm((f) => ({ ...f, sphere_id: spheres[0]?.id || '' }));
          setModalOpen(true);
        }}
      >
        <Plus className="w-3.5 h-3.5" /> {isProject ? 'Новый проект' : 'Новая микросфера'}
      </button>

      {isProject && (
        <div className="space-y-1">
          <p className="font-semibold uppercase text-ink-muted">Режим</p>
          {(
            [
              ['cards', 'Карточки'],
              ['list', 'Список'],
              ['gantt', 'Диаграмма Ганта'],
              ['graveyard', 'Кладбище проектов'],
            ] as const
          ).map(([m, label]) => (
            <button key={m} onClick={() => setViewMode(m)} className={viewMode === m ? 'btn-primary w-full text-xs' : 'btn-secondary w-full text-xs'}>
              {label}
            </button>
          ))}
        </div>
      )}

      <div>
        <p className="font-semibold uppercase text-ink-muted mb-1">Сфера жизни</p>
        <select className="input text-xs" value={sphereFilter} onChange={(e) => setSphereFilter(e.target.value)}>
          <option value="">Все сферы</option>
          {spheres.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
    </div>
  );

  return (
    <Layout {...shell} sidebarContent={sidebar}>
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
                          <span className="w-3 h-3 border border-ink" style={{ backgroundColor: ms.color_hex || '#222' }} />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : viewMode === 'gantt' ? (
        <div className="card overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-ink text-left">
                <th className="py-1.5 pr-3">Проект</th>
                <th className="py-1.5 pr-3">Начало</th>
                <th className="py-1.5 pr-3">Дедлайн</th>
                <th className="py-1.5">Прогресс задач</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => {
                const pTasks = tasks.filter((t) => t.project_id === p.id);
                const pct = pTasks.length ? Math.round((pTasks.filter((t) => t.status === 'ВЫПОЛНЕНО').length / pTasks.length) * 100) : 0;
                return (
                  <tr key={p.id} className="border-b border-border">
                    <td className="py-2 pr-3 font-medium">{p.name}</td>
                    <td className="py-2 pr-3 font-mono">{p.start_date || '—'}</td>
                    <td className="py-2 pr-3 font-mono">{p.deadline_date || '—'}</td>
                    <td className="py-2 w-1/2">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-3 bg-surface-muted border border-border">
                          <div className="h-full bg-ink" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="font-mono w-9 text-right">{pct}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
                  <span className="badge font-mono">{p.status}</span>
                </div>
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
                  <button className="btn-secondary w-full text-xs" onClick={() => completeProject(p)}>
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
          <form onSubmit={createItem} className="card w-full max-w-md space-y-3 text-xs">
            <h2 className="text-base font-semibold">{isProject ? 'Новый проект' : 'Новая микросфера'}</h2>
            <input className="input" required placeholder="Название" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <select className="input" required value={form.sphere_id} onChange={(e) => setForm({ ...form, sphere_id: e.target.value })}>
              <option value="">Выберите сферу</option>
              {spheres.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            {isProject && (
              <>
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
                  <input type="number" className="input" placeholder="Бюджет часов" value={form.planned_budget_hours} onChange={(e) => setForm({ ...form, planned_budget_hours: e.target.value })} />
                  <input type="number" className="input" placeholder="Бюджет ₽" value={form.planned_budget_money} onChange={(e) => setForm({ ...form, planned_budget_money: e.target.value })} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input type="number" className="input" placeholder="Награда XP" value={form.reward_xp} onChange={(e) => setForm({ ...form, reward_xp: e.target.value })} />
                  <input type="number" className="input" placeholder="Награда Сапфиры" value={form.reward_sapphires} onChange={(e) => setForm({ ...form, reward_sapphires: e.target.value })} />
                </div>
              </>
            )}
            <div className="flex items-center gap-2">
              <label className="text-ink-muted">Цвет тайм-блоков:</label>
              <input type="color" value={form.color_hex} onChange={(e) => setForm({ ...form, color_hex: e.target.value })} />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Отмена</button>
              <button type="submit" className="btn-primary">Сохранить</button>
            </div>
          </form>
        </div>
      )}

      {congrats && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="card max-w-sm w-full text-center space-y-3">
            <Award className="w-10 h-10 mx-auto" />
            <h2 className="text-base font-semibold">Проект завершен!</h2>
            <p className="text-sm">{congrats.name}</p>
            <p className="font-mono text-sm">Начислено: +{congrats.reward_xp} XP · +{congrats.reward_sapphires} 💎</p>
            <button className="btn-primary w-full" onClick={() => setCongrats(null)}>Отлично</button>
          </div>
        </div>
      )}
    </Layout>
  );
};
