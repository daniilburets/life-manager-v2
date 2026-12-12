import React, { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Pencil, Plus } from 'lucide-react';
import { Layout } from '../components/Layout';
import { db, upsertLocal } from '../lib/db';
import { MOOD_LEVELS } from '../types/models';
import type { MoodLog } from '../types/models';
import type { ShellProps } from '../types/shell';
import './MoodModule.css';

const slots = [
  ['morning', 'Утро'],
  ['afternoon', 'День'],
  ['evening', 'Вечер'],
] as const;
const otherSlot = ['other', 'Другое время'] as const;
const metrics = [
  { key: 'mood_score', name: 'Настроение', color: '#1766a6' },
  { key: 'stress_score', name: 'Стресс', color: '#c2410c' },
  { key: 'energy_score', name: 'Энергия', color: '#15803d' },
  { key: 'anxiety_score', name: 'Тревожность', color: '#7c3aed' },
] as const;
const dateFormatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
const timeFormatter = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });

function localDay(d: Date) {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

function moodOrb(hex: string): React.CSSProperties {
  return {
    background: `radial-gradient(circle at 30% 25%, #ffffffaa, ${hex} 45%, color-mix(in srgb, ${hex} 70%, black))`,
    boxShadow: `0 0 14px ${hex}88`,
  };
}

function Entry({ entry, onEdit, compact = false }: { entry: MoodLog; onEdit: (entry: MoodLog) => void; compact?: boolean }) {
  const level = MOOD_LEVELS.find((item) => item.score === entry.mood_score);
  const time = timeFormatter.format(new Date(entry.logged_at));
  return (
    <button
      type="button"
      onClick={() => onEdit(entry)}
      aria-label={`Редактировать запись за ${dateFormatter.format(new Date(entry.logged_at))}, ${time}`}
      className={`mood-entry w-full min-w-0 rounded-md p-1.5 text-xs hover:bg-surface-muted focus-visible:outline focus-visible:outline-2 ${compact ? 'text-left' : 'text-center'}`}
    >
      <span className={`flex gap-1.5 items-center ${compact ? 'justify-between' : 'justify-center'}`}>
        <time dateTime={entry.logged_at}>{time}</time><Pencil aria-hidden="true" className="w-3 h-3 shrink-0" />
      </span>
      {!compact && <span aria-hidden="true" className="block w-10 h-10 sm:w-16 sm:h-16 rounded-full mx-auto my-2" style={moodOrb(level?.hex || '#ccc')} />}
      <strong className="block mt-1">{entry.mood_score}/7{compact && level && ` · ${level.label}`}</strong>
      {!compact && <span className="block">{level?.label}</span>}
      <span className="block mt-1 text-ink-muted">Э: {entry.energy_score} · С: {entry.stress_score} · Т: {entry.anxiety_score}</span>
      {entry.note && <span className="block mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{entry.note}</span>}
    </button>
  );
}

function MoodEditor({ entry, onClose }: { entry: MoodLog | null; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const original = useRef(new Date(entry?.logged_at ?? Date.now())).current;
  const [date, setDate] = useState(() => localDay(original));
  const [time, setTime] = useState(() => original.toTimeString().slice(0, 5));
  const [scores, setScores] = useState(() => ({
    mood_score: entry?.mood_score ?? 4,
    stress_score: entry?.stress_score ?? 3,
    anxiety_score: entry?.anxiety_score ?? 3,
    energy_score: entry?.energy_score ?? 4,
  }));
  const [note, setNote] = useState(entry?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const level = MOOD_LEVELS.find((item) => item.score === scores.mood_score) ?? MOOD_LEVELS[3];

  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);

  function setNow() {
    const now = new Date();
    setDate(localDay(now));
    setTime(now.toTimeString().slice(0, 5));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    const timeChanged = !entry || date !== localDay(original) || time !== original.toTimeString().slice(0, 5);
    const loggedAt = timeChanged ? new Date(`${date}T${time}:00`) : original;
    if (!Number.isFinite(loggedAt.getTime()) || (timeChanged && (localDay(loggedAt) !== date || loggedAt.toTimeString().slice(0, 5) !== time))) {
      setError('Проверь дату и местное время записи.');
      return;
    }
    const hour = loggedAt.getHours();
    const slot = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';

    setError('');
    setSaving(true);
    try {
      const current = entry ? await db.mood_logs.get(entry.id) : null;
      if (entry && (!current || current.is_deleted)) throw new Error('Запись больше не существует.');
      await upsertLocal('mood_logs', {
        ...current,
        logged_at: loggedAt.toISOString(),
        day_slot: timeChanged ? slot : entry!.day_slot,
        ...scores,
        tags: current?.tags ?? [],
        note: note.trim() || null,
      });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить запись.');
      setSaving(false);
    }
  }

  return (
    <dialog
      className="mood-dialog card max-w-md text-xs"
      ref={dialog}
      aria-labelledby="mood-dialog-title"
      onCancel={(e) => { e.preventDefault(); if (!saving) onClose(); }}
    >
      <form onSubmit={save} className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id="mood-dialog-title" className="min-w-0">{entry ? 'Редактировать запись' : 'Зафиксировать состояние'}</h2>
          <button type="button" className="btn-secondary text-xs shrink-0" onClick={setNow}>Сейчас</button>
        </div>
        <div className="grid grid-cols-2 items-end gap-2">
          <label className="min-w-0">Дата<input type="date" required className="input mt-1 block w-full min-w-0" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="min-w-0">Время<input type="time" required className="input mt-1 block w-full min-w-0" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        </div>

        <div className="flex flex-col items-center py-1">
          <div className="w-16 h-16 sm:w-24 sm:h-24 rounded-full" style={moodOrb(level.hex)} />
          <p className="mt-2 text-sm font-semibold">{level.score} — {level.label}</p>
        </div>

        <div className="space-y-2">
          {metrics.map(({ key, name }) => (
            <label key={key} className="block">
              <span className="flex justify-between">
                <span>{name}</span><span aria-hidden="true" className="font-mono font-semibold">{scores[key]}/7</span>
              </span>
              <span className="mood-range-frame">
                <input
                  type="range"
                  min={1}
                  max={7}
                  step={1}
                  value={scores[key]}
                  onChange={(e) => {
                    const value = Number(e.target.value);
                    setScores((current) => ({ ...current, [key]: value }));
                  }}
                  className="mood-range"
                />
              </span>
            </label>
          ))}
        </div>
        <textarea aria-label="Заметка" className="input" rows={2} placeholder="Заметка" value={note} onChange={(e) => setNote(e.target.value)} />
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Отмена</button>
          <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Сохранение…' : 'Сохранить'}</button>
        </div>
      </form>
    </dialog>
  );
}

export const MoodModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const [scale, setScale] = useState(30);
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const [editor, setEditor] = useState<MoodLog | null | undefined>(undefined);
  const logs = useLiveQuery(() => db.mood_logs.filter((m) => !m.is_deleted).sortBy('logged_at'), [], []);
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  const start = new Date(end);
  start.setDate(start.getDate() - scale + 1);
  start.setHours(0, 0, 0, 0);

  const grouped = new Map<string, MoodLog[]>();
  for (const entry of logs) {
    const date = localDay(new Date(entry.logged_at));
    if (!grouped.has(date)) grouped.set(date, []);
    grouped.get(date)!.push(entry);
  }
  const points = [...grouped].filter(([date]) => date >= localDay(start) && date <= localDay(end));
  const rows = [...grouped].reverse();
  const allSlots = logs.some((entry) => entry.day_slot === 'other') ? [...slots, otherSlot] : slots;
  const x = (date: string) => 42 + (Date.parse(date + 'T12:00:00') - start.getTime()) / (end.getTime() - start.getTime()) * 700;
  const y = (score: number) => 220 - (score - 1) / 6 * 190;
  const readableDate = (date: string) => dateFormatter.format(new Date(date + 'T12:00:00'));
  const sidebar = (
    <div className="space-y-3 text-xs">
      <button type="button" className="btn-primary w-full" onClick={() => setEditor(null)}>
        <Plus className="w-3.5 h-3.5" /> Зафиксировать состояние
      </button>
      <div className="space-y-1 border-t border-border pt-2">
        <p className="font-semibold uppercase text-ink-muted">Шкала (1–7)</p>
        {MOOD_LEVELS.map((l) => (
          <div key={l.score} className="flex items-center gap-2">
            <span className="w-3.5 h-3.5 rounded-full border border-ink" style={{ backgroundColor: l.hex }} />
            <span>{l.score} — {l.label}</span>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <Layout {...shell} sidebarContent={sidebar}>
      <h1 className="text-lg font-semibold mb-3">Трекер настроения</h1>
      <section className="card space-y-3 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>Динамика состояния</h2>
          <div className="flex flex-wrap gap-1">
            {([[7, 'Неделя'], [30, 'Месяц'], [183, 'Полгода'], [365, 'Год']] as const).map(([n, label]) =>
              <button key={n} type="button" aria-pressed={scale === n} className={scale === n ? 'btn-primary' : 'btn-secondary'} onClick={() => setScale(n)}>{label}</button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-4 text-xs">{metrics.map((m) => <span key={m.key} style={{ color: m.color }}>● {m.name}</span>)}</div>
        {!points.length ? <p className="text-ink-muted">Нет записей за выбранный период.</p> :
          <svg viewBox="0 0 770 255" className="w-full" role="img" aria-label="Средние ежедневные оценки состояния">
            {Array.from({ length: 7 }, (_, i) =>
              <g key={i}><line x1="42" x2="742" y1={y(i + 1)} y2={y(i + 1)} stroke="#d9dde3" /><text x="25" y={y(i + 1) + 4} textAnchor="middle" fontSize="11">{i + 1}</text></g>
            )}
            {metrics.map((m) => {
              const series = points.map(([d, ls]) => ({ d, value: ls.reduce((a, l) => a + l[m.key], 0) / ls.length }));
              return <g key={m.key}><polyline fill="none" stroke={m.color} strokeWidth="2.5" points={series.map(({ d, value }) => x(d) + ',' + y(value)).join(' ')} />
                {series.map(({ d, value }) => <circle key={d} cx={x(d)} cy={y(value)} r="3" fill={m.color}><title>{d}: {m.name} {value.toFixed(2)}</title></circle>)}
              </g>;
            })}
            <text x="42" y="245" fontSize="10">{start.toLocaleDateString('ru-RU')}</text>
            <text x="742" y="245" textAnchor="end" fontSize="10">{end.toLocaleDateString('ru-RU')}</text>
          </svg>}
        <p className="text-xs text-ink-muted">Средние оценки по дням; дни без записей не заменяются нулями.</p>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2>Записи настроения</h2>
        <div className="flex flex-wrap gap-1">
          <button type="button" className="btn-primary" onClick={() => setEditor(null)}><Plus className="w-3.5 h-3.5" /> Добавить запись</button>
          {([['cards', 'Карточки'], ['table', 'Таблица']] as const).map(([option, label]) =>
            <button key={option} type="button" aria-pressed={view === option} className={view === option ? 'btn-primary' : 'btn-secondary'} onClick={() => setView(option)}>{label}</button>
          )}
        </div>
      </div>

      {!rows.length ? <p className="text-ink-muted">Записей пока нет.</p> : view === 'table' ? (
        <div className="mood-table-wrap card !p-0 overflow-x-auto" tabIndex={0} aria-label="Таблица записей настроения">
          <table className="w-full text-xs border-collapse">
            <thead><tr className="bg-surface-muted">
              <th scope="col">Дата</th>{allSlots.map(([slot, label]) => <th key={slot} scope="col">{label}</th>)}
            </tr></thead>
            <tbody>
              {rows.map(([date, entries]) => (
                <tr key={date}>
                  <th scope="row"><time dateTime={date}>{readableDate(date)}</time></th>
                  {allSlots.map(([slot]) => <td key={slot}>{entries.filter((item) => item.day_slot === slot).map((entry) =>
                    <Entry key={entry.id} entry={entry} onEdit={setEditor} compact />
                  )}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-5">
          {rows.map(([date, entries]) => (
            <section key={date}>
              <h3 className="mb-2 font-semibold"><time dateTime={date}>{readableDate(date)}</time></h3>
              <div className="grid grid-cols-3 gap-2">
                {slots.map(([slot, label]) => <div key={slot} className="card !p-1.5 min-w-0 min-h-[120px] text-center text-xs">
                  <p className="font-semibold mb-1">{label}</p>
                  {entries.filter((item) => item.day_slot === slot).map((entry) => <Entry key={entry.id} entry={entry} onEdit={setEditor} />)}
                </div>)}
              </div>
              {entries.some((item) => item.day_slot === 'other') && <div className="card mt-2 text-xs">
                <p className="font-semibold">{otherSlot[1]}</p>
                {entries.filter((item) => item.day_slot === 'other').map((entry) => <Entry key={entry.id} entry={entry} onEdit={setEditor} compact />)}
              </div>}
            </section>
          ))}
        </div>
      )}

      {editor !== undefined && <MoodEditor key={editor?.id ?? 'new'} entry={editor} onClose={() => setEditor(undefined)} />}
    </Layout>
  );
};
