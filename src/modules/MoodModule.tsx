import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus } from 'lucide-react';
import { Layout } from '../components/Layout';
import { db, upsertLocal } from '../lib/db';
import { MOOD_LEVELS } from '../types/models';
import type { ShellProps } from '../types/shell';

function localDay(value:string){const d=new Date(value);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}

export const MoodModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const [scale,setScale]=useState(30);
  const [open, setOpen] = useState(false);
  const [dateStr, setDateStr] = useState(() => localDay(new Date().toISOString()));
  const [timeStr, setTimeStr] = useState(() => new Date().toTimeString().slice(0, 5));
  const [mood, setMood] = useState(4);
  const [stress, setStress] = useState(3);
  const [anxiety, setAnxiety] = useState(3);
  const [energy, setEnergy] = useState(4);
  const [note, setNote] = useState('');

  const logs = useLiveQuery(() => db.mood_logs.filter((m) => !m.is_deleted).reverse().sortBy('logged_at'), [], []);
  const end=new Date();end.setHours(23,59,59,999);const start=new Date(end);start.setDate(start.getDate()-scale+1);start.setHours(0,0,0,0);
  const metrics=[{key:'mood_score',name:'Настроение',color:'#1766a6'},{key:'stress_score',name:'Стресс',color:'#c2410c'},{key:'energy_score',name:'Энергия',color:'#15803d'},{key:'anxiety_score',name:'Тревога',color:'#7c3aed'}] as const;
  const grouped=new Map<string,typeof logs>();
  for(const l of logs){const d=new Date(l.logged_at);if(d<start||d>end)continue;const key=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');grouped.set(key,[...(grouped.get(key)||[]),l]);}
  const points=[...grouped.entries()].sort(([a],[b])=>a.localeCompare(b));
  const x=(date:string)=>42+(Date.parse(date+'T12:00:00')-start.getTime())/(end.getTime()-start.getTime())*700;
  const y=(score:number)=>220-(score-1)/6*190;
  const currentLevel = MOOD_LEVELS.find((l) => l.score === mood) || MOOD_LEVELS[3];

  function setNow() {
    const d = new Date();
    setDateStr(localDay(d.toISOString()));
    setTimeStr(d.toTimeString().slice(0, 5));
  }

  async function saveMood(e: React.FormEvent) {
    e.preventDefault();
    const hour = Number(timeStr.slice(0, 2));
    const slot = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
    await upsertLocal('mood_logs', {
      logged_at: new Date(`${dateStr}T${timeStr}:00`).toISOString(),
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
      <section className="card space-y-3 mb-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2>Динамика состояния</h2><div className="flex flex-wrap gap-1">{[[7,'Неделя'],[30,'Месяц'],[183,'Полгода'],[365,'Год']].map(([n,label])=><button key={n} className={scale===n?'btn-primary':'btn-secondary'} onClick={()=>setScale(Number(n))}>{label}</button>)}</div></div><div className="flex flex-wrap gap-4 text-xs">{metrics.map(m=><span key={m.key} style={{color:m.color}}>● {m.name}</span>)}</div>{!points.length?<p className="text-ink-muted">Нет записей за выбранный период.</p>:<svg viewBox="0 0 770 255" className="w-full" role="img" aria-label="Средние ежедневные оценки состояния">{Array.from({length:7},(_,i)=><g key={i}><line x1="42" x2="742" y1={y(i+1)} y2={y(i+1)} stroke="#d9dde3"/><text x="25" y={y(i+1)+4} textAnchor="middle" fontSize="11">{i+1}</text></g>)}{metrics.map(m=><g key={m.key}><polyline fill="none" stroke={m.color} strokeWidth="2.5" points={points.map(([d,ls])=>x(d)+','+y(ls.reduce((a,l)=>a+Number(l[m.key]),0)/ls.length)).join(' ')}/>{points.map(([d,ls])=>{const value=ls.reduce((a,l)=>a+Number(l[m.key]),0)/ls.length;return <circle key={d} cx={x(d)} cy={y(value)} r="3" fill={m.color}><title>{d}: {m.name} {value.toFixed(2)}</title></circle>})}</g>)}<text x="42" y="245" fontSize="10">{start.toLocaleDateString('ru-RU')}</text><text x="742" y="245" textAnchor="end" fontSize="10">{end.toLocaleDateString('ru-RU')}</text></svg>}<p className="text-xs text-ink-muted">Средние оценки по дням; дни без записей не заменяются нулями.</p></section>
      <div className="space-y-5">
        {[...new Set(logs.map(m=>localDay(m.logged_at)))].sort((a,b)=>b.localeCompare(a)).map(date=><section key={date}><h2 className="mb-2">{new Date(date+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'})}</h2><div className="grid grid-cols-3 gap-2">{([['morning','Утро'],['afternoon','День'],['evening','Вечер']] as const).map(([slot,label])=>{const entries=logs.filter(m=>localDay(m.logged_at)===date&&m.day_slot===slot);return <div key={slot} className="card !p-2 min-w-0 min-h-[140px] text-center text-xs"><p className="font-semibold mb-2">{label}</p>{entries.length?entries.map(m=>{const meta=MOOD_LEVELS.find(l=>l.score===m.mood_score);return <div key={m.id} className="space-y-1 mb-2"><div className="flex flex-col items-center gap-2"><span className="w-12 h-12 sm:w-16 sm:h-16 shrink-0 rounded-full" style={{background:`radial-gradient(circle at 30% 25%, #ffffffaa, ${meta?.hex||"#ccc"} 45%, color-mix(in srgb, ${meta?.hex||"#ccc"} 70%, black))`,boxShadow:`0 0 14px ${meta?.hex||"#ccc"}88`}}/><strong>{m.mood_score}/7</strong></div><p>{meta?.label}</p><p className="text-ink-muted">Э: {m.energy_score} · С: {m.stress_score} · Т: {m.anxiety_score}</p><p>{new Date(m.logged_at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}</p>{m.note&&<p className="break-words">{m.note}</p>}</div>}):<p className="text-ink-muted">Нет записи</p>}</div>})}</div></section>)}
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
                className="w-24 h-24 rounded-full transition-colors"
                style={{ background: `radial-gradient(circle at 30% 25%, #ffffffaa, ${currentLevel.hex} 45%, color-mix(in srgb, ${currentLevel.hex} 70%, black))`, boxShadow: `0 0 14px ${currentLevel.hex}88` }}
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
