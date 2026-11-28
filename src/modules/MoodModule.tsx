import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus } from 'lucide-react';
import { Layout } from '../components/Layout';
import { db, upsertLocal } from '../lib/db';
import { MOOD_LEVELS } from '../types/models';
import type { ShellProps } from '../types/shell';

export const MoodModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const [open, setOpen] = useState(false);
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [timeStr, setTimeStr] = useState(() => new Date().toTimeString().slice(0, 5));
  const [mood, setMood] = useState(4);
  const [stress, setStress] = useState(3);
  const [anxiety, setAnxiety] = useState(3);
  const [energy, setEnergy] = useState(4);
  const [note, setNote] = useState('');

  const logs = useLiveQuery(() => db.mood_logs.filter((m) => !m.is_deleted).reverse().sortBy('logged_at'), [], []);
  const currentLevel = MOOD_LEVELS.find((l) => l.score === mood) || MOOD_LEVELS[3];

  function setNow() {
    const d = new Date();
    setDateStr(d.toISOString().slice(0, 10));
    setTimeStr(d.toTimeString().slice(0, 5));
  }

  async function saveMood(e: React.FormEvent) {
    e.preventDefault();
    const hour = Number(timeStr.slice(0, 2));
    const slot = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
    await upsertLocal('mood_logs', {
      logged_at: `${dateStr}T${timeStr}:00`,
      day_slot: slot,
      mood_score: mood,
      stress_score: stress,
      anxiety_score: anxiety,
      energy_score: energy,
      tags: [],
      note: note.trim() || null,
    });
    setNote('');
    setOpen(false);
  }

  const sidebar = (
    <div className="space-y-3 text-xs">
      <button className="btn-primary w-full" onClick={() => { setNow(); setOpen(true); }}>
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
      <div className="space-y-2">
        {logs.map((m) => {
          const meta = MOOD_LEVELS.find((l) => l.score === m.mood_score);
          return (
            <div key={m.id} className="card flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                <span className="w-8 h-8 rounded-full border border-ink shrink-0" style={{ backgroundColor: meta?.hex || '#ccc' }} />
                <div>
                  <p className="font-semibold">{m.mood_score}/7 — {meta?.label}</p>
                  <p className="text-ink-muted font-mono">
                    {m.logged_at.slice(0, 16).replace('T', ' ')} · Энергия: {m.energy_score} · Стресс: {m.stress_score} · Тревога: {m.anxiety_score}
                  </p>
                  {m.note && <p className="mt-0.5">{m.note}</p>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {open && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={saveMood} className="card w-full max-w-md space-y-4 text-xs">
            <div className="flex items-center gap-2">
              <button type="button" className="btn-secondary text-xs" onClick={setNow}>Сейчас</button>
              <input type="date" className="input" value={dateStr} onChange={(e) => setDateStr(e.target.value)} />
              <input type="time" className="input" value={timeStr} onChange={(e) => setTimeStr(e.target.value)} />
            </div>

            <div className="flex flex-col items-center py-2">
              <div
                className="w-20 h-20 rounded-full border-2 border-ink transition-colors"
                style={{ backgroundColor: currentLevel.hex }}
              />
              <p className="mt-2 text-sm font-semibold">{currentLevel.score} — {currentLevel.label}</p>
            </div>

            <div className="space-y-2.5">
              {[
                ['Настроение', mood, setMood],
                ['Стресс', stress, setStress],
                ['Тревожность', anxiety, setAnxiety],
                ['Энергия', energy, setEnergy],
              ].map(([label, val, setter]) => (
                <div key={label as string}>
                  <div className="flex justify-between mb-0.5">
                    <span>{label as string}</span>
                    <span className="font-mono font-semibold">{val as number}/7</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={7}
                    value={val as number}
                    onChange={(e) => (setter as React.Dispatch<React.SetStateAction<number>>)(Number(e.target.value))}
                    className="w-full accent-black"
                  />
                </div>
              ))}
            </div>

            <textarea className="input" rows={2} placeholder="Заметка" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Отмена</button>
              <button type="submit" className="btn-primary">Сохранить</button>
            </div>
          </form>
        </div>
      )}
    </Layout>
  );
};
