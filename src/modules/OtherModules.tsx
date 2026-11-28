import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Wrench, Download } from 'lucide-react';
import { Layout } from '../components/Layout';
import { db, upsertLocal } from '../lib/db';
import { todayISO } from '../types/models';
import type { ShellProps } from '../types/shell';

export const InventoryModule: React.FC<{ shell: ShellProps; consumablesOnly?: boolean }> = ({ shell, consumablesOnly }) => {
  const items = useLiveQuery(
    () => db.inventory_items.filter((i) => !i.is_deleted && (consumablesOnly ? i.is_consumable : true)).toArray(),
    [consumablesOnly],
    []
  );

  async function quickAdd() {
    const raw = prompt('Быстрый ввод (формат: Предмет x2 или просто название):');
    if (!raw?.trim()) return;
    const match = raw.trim().match(/^(.+?)\s*[xх]\s*(\d+)$/i);
    const name = match ? match[1].trim() : raw.trim();
    const qty = match ? Number(match[2]) : 1;
    await upsertLocal('inventory_items', {
      name,
      quantity: qty,
      unit: 'шт',
      status: 'in_use',
      is_consumable: Boolean(consumablesOnly),
      min_stock_threshold: consumablesOnly ? 1 : 0,
      tags: [],
    });
  }

  async function sendToMaintenance(itemName: string) {
    await upsertLocal('task', {
      title: `Провести техническое обслуживание ${itemName}`,
      status: 'ЗАПЛАНИРОВАННО',
      planned_date: todayISO(),
      priority: 'P3',
    });
    alert('Задача на ТО создана в трекере задач.');
  }

  const sidebar = (
    <div className="space-y-2 text-xs">
      <button className="btn-primary w-full" onClick={quickAdd}>
        <Plus className="w-3.5 h-3.5" /> {consumablesOnly ? 'Добавить расходник' : 'Быстрый вброс вещи'}
      </button>
    </div>
  );

  return (
    <Layout {...shell} sidebarContent={sidebar}>
      <h1 className="text-lg font-semibold mb-3">{consumablesOnly ? 'Учет расходников' : 'Склад / Инвентарь'}</h1>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
        {items.map((item) => (
          <div key={item.id} className={`card space-y-2 ${item.is_consumable && item.quantity <= item.min_stock_threshold ? 'border-red-600' : ''}`}>
            <div className="flex justify-between">
              <span className="font-semibold text-sm">{item.name}</span>
              <span className="badge font-mono">{item.quantity} {item.unit}</span>
            </div>
            <div className="flex gap-1.5">
              <button className="btn-secondary px-2 py-0.5" onClick={() => upsertLocal('inventory_items', { ...item, quantity: Math.max(0, item.quantity - 1) })}>-1</button>
              <button className="btn-secondary px-2 py-0.5" onClick={() => upsertLocal('inventory_items', { ...item, quantity: item.quantity + 1 })}>+1</button>
              {!consumablesOnly && (
                <button className="btn-secondary ml-auto text-xs" onClick={() => sendToMaintenance(item.name)}>
                  <Wrench className="w-3 h-3" /> На ТО
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </Layout>
  );
};

export const NutritionModule: React.FC<{ shell: ShellProps; sub: 'diary' | 'stock' | 'products' }> = ({ shell, sub }) => {
  const products = useLiveQuery(() => db.product_directory.filter((p) => !p.is_deleted).toArray(), [], []);
  const diary = useLiveQuery(() => db.food_diary.filter((f) => !f.is_deleted).reverse().sortBy('eaten_at'), [], []);
  const stock = useLiveQuery(() => db.food_stock.filter((f) => !f.is_deleted).toArray(), [], []);

  async function addProduct() {
    const name = prompt('Название продукта:');
    if (!name?.trim()) return;
    const kcal = Number(prompt('Калории на 100 г:', '100') || 0);
    await upsertLocal('product_directory', {
      name: name.trim(),
      calories: kcal,
      protein: 0, fat: 0, carbs: 0, sugar: 0, fiber: 0, saturated_fat: 0, unsaturated_fat: 0, caffeine_mg: 0,
    });
  }

  async function addMeal() {
    if (products.length === 0) {
      alert('Сначала добавьте продукт в Справочник продуктов.');
      return;
    }
    const weight = Number(prompt(`Вес для «${products[0].name}» (г):`, '100') || 0);
    if (weight <= 0) return;
    const k = weight / 100;
    await upsertLocal('food_diary', {
      eaten_at: new Date().toISOString(),
      meal_type: 'lunch',
      product_id: products[0].id,
      weight_g: weight,
      calories: Number((products[0].calories * k).toFixed(1)),
      protein: Number((products[0].protein * k).toFixed(1)),
      fat: Number((products[0].fat * k).toFixed(1)),
      carbs: Number((products[0].carbs * k).toFixed(1)),
      sugar: 0, fiber: 0, saturated_fat: 0, unsaturated_fat: 0, caffeine_mg: 0,
    });
  }

  const sidebar = (
    <div className="space-y-2 text-xs">
      <button className="btn-primary w-full" onClick={sub === 'products' ? addProduct : addMeal}>
        <Plus className="w-3.5 h-3.5" /> {sub === 'products' ? 'Добавить продукт' : 'Записать еду'}
      </button>
    </div>
  );

  return (
    <Layout {...shell} sidebarContent={sidebar}>
      <h1 className="text-lg font-semibold mb-3">
        {sub === 'diary' ? 'Дневник питания' : sub === 'stock' ? 'Холодильник / Запасы продуктов' : 'Справочник продуктов'}
      </h1>
      {sub === 'products' && (
        <div className="card space-y-1.5 text-xs">
          {products.map((p) => (
            <div key={p.id} className="flex justify-between border-b border-border py-1">
              <span className="font-medium">{p.name}</span>
              <span className="font-mono">{p.calories} ккал / 100г</span>
            </div>
          ))}
        </div>
      )}
      {sub === 'diary' && (
        <div className="card space-y-1.5 text-xs">
          {diary.map((d) => (
            <div key={d.id} className="flex justify-between border-b border-border py-1">
              <span>{products.find((p) => p.id === d.product_id)?.name || 'Продукт'} ({d.weight_g} г)</span>
              <span className="font-mono">{d.calories} ккал</span>
            </div>
          ))}
        </div>
      )}
      {sub === 'stock' && (
        <div className="card space-y-1.5 text-xs">
          {stock.length === 0 ? <p className="text-ink-muted">Запасов пока нет.</p> : stock.map((s) => (
            <div key={s.id} className="flex justify-between border-b border-border py-1">
              <span>{products.find((p) => p.id === s.product_id)?.name || 'Продукт'}</span>
              <span className="font-mono">{s.quantity} {s.unit} · до {s.expiration_date || '—'}</span>
            </div>
          ))}
        </div>
      )}
    </Layout>
  );
};

export const ReadingModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const today = todayISO();
  const books = useLiveQuery(() => db.books.filter((b) => !b.is_deleted).toArray(), [], []);
  const sessions = useLiveQuery(() => db.reading_sessions.filter((s) => !s.is_deleted).toArray(), [], []);

  const readToday = sessions.filter((s) => s.session_date === today).reduce((a, s) => a + s.units_read, 0);
  const readMonth = sessions.filter((s) => s.session_date.startsWith(today.slice(0, 7))).reduce((a, s) => a + s.units_read, 0);
  const readYear = sessions.filter((s) => s.session_date.startsWith(today.slice(0, 4))).reduce((a, s) => a + s.units_read, 0);

  async function addBook() {
    const title = prompt('Название книги:');
    if (!title?.trim()) return;
    const total = Number(prompt('Всего страниц / минут:', '300') || 300);
    await upsertLocal('books', { title: title.trim(), format: 'paper', status: 'reading', total_units: total });
  }

  async function addSession(bookId: string) {
    const pages = Number(prompt('Сколько страниц/минут прочитано:', '20') || 0);
    if (pages <= 0) return;
    await upsertLocal('reading_sessions', { book_id: bookId, session_date: today, units_read: pages });
  }

  return (
    <Layout {...shell} sidebarContent={<button className="btn-primary w-full text-xs" onClick={addBook}><Plus className="w-3.5 h-3.5" /> Добавить книгу</button>}>
      <h1 className="text-lg font-semibold mb-3">Трекер чтения</h1>
      <div className="grid grid-cols-3 gap-3 mb-4 text-xs">
        <div className="card"><p className="text-ink-muted">Сегодня</p><p className="text-lg font-mono font-bold">{readToday}</p></div>
        <div className="card"><p className="text-ink-muted">В этом месяце</p><p className="text-lg font-mono font-bold">{readMonth}</p></div>
        <div className="card"><p className="text-ink-muted">В этом году</p><p className="text-lg font-mono font-bold">{readYear}</p></div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
        {books.map((b) => {
          const read = sessions.filter((s) => s.book_id === b.id).reduce((a, s) => a + s.units_read, 0);
          const pct = b.total_units ? Math.min(100, Math.round((read / b.total_units) * 100)) : 0;
          return (
            <div key={b.id} className="card space-y-2">
              <div className="flex justify-between"><span className="font-semibold">{b.title}</span><span className="badge">{b.status}</span></div>
              <div className="h-2 bg-surface-muted border border-border"><div className="h-full bg-ink" style={{ width: `${pct}%` }} /></div>
              <div className="flex justify-between items-center font-mono">
                <span>{pct}% ({read}/{b.total_units})</span>
                <button className="btn-secondary text-xs py-0.5" onClick={() => addSession(b.id)}>+ Прочитано</button>
              </div>
            </div>
          );
        })}
      </div>
    </Layout>
  );
};

function pearson(xs: number[], ys: number[]): number | null {
  if (xs.length < 3 || xs.length !== ys.length) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < xs.length; i++) {
    const vx = xs[i] - mx;
    const vy = ys[i] - my;
    num += vx * vy;
    dx += vx * vx;
    dy += vy * vy;
  }
  const den = Math.sqrt(dx * dy);
  return den === 0 ? null : Number((num / den).toFixed(3));
}

export const CorrelationsModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const [periodDays, setPeriodDays] = useState(90);
  const bio = useLiveQuery(() => db.daily_biometrics.filter((b) => !b.is_deleted).toArray(), [], []);
  const moods = useLiveQuery(() => db.mood_logs.filter((m) => !m.is_deleted).toArray(), [], []);

  const rows = bio.map((b) => {
    const dayMoods = moods.filter((m) => m.logged_at.startsWith(b.log_date));
    const avgMood = dayMoods.length ? dayMoods.reduce((a, m) => a + m.mood_score, 0) / dayMoods.length : null;
    const avgEnergy = dayMoods.length ? dayMoods.reduce((a, m) => a + m.energy_score, 0) / dayMoods.length : null;
    return { date: b.log_date, sleep: b.sleep_hours ?? null, steps: b.steps ?? null, mood: avgMood, energy: avgEnergy };
  }).slice(-periodDays);

  const pairCorr = (k1: 'sleep' | 'steps', k2: 'mood' | 'energy') => {
    const valid = rows.filter((r) => r[k1] !== null && r[k2] !== null);
    return { r: pearson(valid.map((v) => v[k1]!), valid.map((v) => v[k2]!)), n: valid.length };
  };

  function exportCsv() {
    const csv = ['date,sleep_hours,steps,mood_avg,energy_avg', ...rows.map((r) => `${r.date},${r.sleep ?? ''},${r.steps ?? ''},${r.mood ?? ''},${r.energy ?? ''}`)].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'daily_metrics_summary.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const sidebar = (
    <div className="space-y-3 text-xs">
      <select className="input text-xs" value={periodDays} onChange={(e) => setPeriodDays(Number(e.target.value))}>
        <option value={30}>30 дней</option>
        <option value={90}>90 дней</option>
        <option value={365}>365 дней</option>
      </select>
      <button className="btn-secondary w-full" onClick={exportCsv}>
        <Download className="w-3.5 h-3.5" /> Экспорт матрицы CSV
      </button>
    </div>
  );

  return (
    <Layout {...shell} sidebarContent={sidebar}>
      <h1 className="text-lg font-semibold mb-3">Корреляционная матрица (Факторы × Цели)</h1>
      <div className="card overflow-x-auto text-xs">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-ink text-left">
              <th className="py-2">Фактор \ Цель</th>
              <th className="py-2 text-center">Настроение</th>
              <th className="py-2 text-center">Энергия</th>
            </tr>
          </thead>
          <tbody>
            {(['sleep', 'steps'] as const).map((factor) => (
              <tr key={factor} className="border-b border-border">
                <td className="py-2 font-medium">{factor === 'sleep' ? 'Длительность сна' : 'Шаги'}</td>
                {(['mood', 'energy'] as const).map((target) => {
                  const { r, n } = pairCorr(factor, target);
                  return (
                    <td key={target} className="py-2 text-center font-mono">
                      {r !== null ? `r = ${r} (N=${n})` : `мало данных (N=${n})`}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Layout>
  );
};
