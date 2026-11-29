import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, ExternalLink, Trash2, Edit2 } from 'lucide-react';
import { Layout } from '../components/Layout';
import { db, upsertLocal, softDeleteLocal, adjustGameMetric } from '../lib/db';
import { calcWishlistPriority, WishlistItem } from '../types/models';
import type { ShellProps } from '../types/shell';

const STATUS_LABELS: Record<WishlistItem['status'], string> = {
  want: 'Хочу',
  planned: 'Планирую',
  later: 'Потом',
  bought: 'Купил',
  gifted: 'Подарили',
  rejected: 'Отказываюсь',
};

export const WishlistModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [editing,setEditing]=useState<WishlistItem|null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    title: '',
    status: 'want' as WishlistItem['status'],
    score_want: 5,
    score_need: 5,
    score_urgent: 5,
    planned_budget: '',
    sapphire_price: '0',
    shop_url: '',
    comment: '',
    image_url: '',
  });

  const items = useLiveQuery(() => db.wishlist.filter((w) => !w.is_deleted).toArray(), [], []);
  const accounts=useLiveQuery(()=>db.accounts.filter(a=>!a.is_deleted&&!a.is_archived).toArray(),[],[]);
  const wishAccounts=accounts.filter(a=>a.name.trim().toLowerCase().replace(/[\s‐‑–—-]+/g,'')==='ozonкарта');
  const wishTotal=wishAccounts.reduce((sum,a)=>sum+Number(a.balance)*Number(a.fx_rate_to_rub||1),0);
  function openWish(item?:WishlistItem){
    setEditing(item||null);
    setForm({title:item?.title||'',status:item?.status||'want',score_want:item?.score_want??5,score_need:item?.score_need??5,score_urgent:item?.score_urgent??5,planned_budget:String(item?.planned_budget??''),sapphire_price:String(item?.sapphire_price??0),shop_url:item?.shop_url||'',comment:item?.comment||'',image_url:item?.image_url||''});
    setOpen(true);
  }
  const filtered = items
    .filter((i) => !statusFilter || i.status === statusFilter)
    .sort((a, b) => calcWishlistPriority(b.score_want, b.score_need, b.score_urgent) - calcWishlistPriority(a.score_want, a.score_need, a.score_urgent));

  const sumPlanned = items.filter((i) => i.status === 'planned').reduce((a, i) => a + Number(i.planned_budget || 0), 0);
  const sumWant = items.filter((i) => i.status === 'want').reduce((a, i) => a + Number(i.planned_budget || 0), 0);

  async function saveWish(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) return;
    await upsertLocal<WishlistItem>('wishlist', {
      ...(editing||{}),
      title: form.title.trim(),
      status: form.status,
      score_want: form.score_want,
      score_need: form.score_need,
      score_urgent: form.score_urgent,
      planned_budget: form.planned_budget ? Number(form.planned_budget) : null,
      actual_price: editing?.actual_price??null,
      sapphire_price: Number(form.sapphire_price || 0),
      shop_url: form.shop_url || null,
      comment: form.comment || null,
      image_url: form.image_url.trim()||null,
    });
    setOpen(false);
  }

  async function markBought(item: WishlistItem) {
    const price = prompt('Итоговая цена покупки (₽):', String(item.planned_budget || 0));
    if (price === null) return;
    await upsertLocal('wishlist', { ...item, status: 'bought', actual_price: Number(price || 0) });
    if (item.sapphire_price > 0) await adjustGameMetric('sapphires', -item.sapphire_price);
  }

  const sidebar = (
    <div className="space-y-3 text-xs">
      <button className="btn-primary w-full" onClick={() => openWish()}><Plus className="w-3.5 h-3.5" /> Добавить желание</button>
      <select className="input text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
        <option value="">Все статусы</option>
        {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <div className="border-t border-border pt-2 font-mono space-y-1">
        <p>Wish-счёт: <b>{wishAccounts.length?wishTotal.toLocaleString('ru-RU')+' ₽':'Не найден'}</b></p>
        <p>Сумма «Планирую»: <b>{sumPlanned.toLocaleString('ru-RU')} ₽</b></p>
        <p>Сумма «Хочу»: <b>{sumWant.toLocaleString('ru-RU')} ₽</b></p>
      </div>
    </div>
  );

  return (
    <Layout {...shell} sidebarContent={sidebar}>
      <h1 className="text-lg font-semibold mb-3">Wish-лист</h1>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {filtered.map((item) => {
          const prio = calcWishlistPriority(item.score_want, item.score_need, item.score_urgent);
          return (
            <div key={item.id} className="card space-y-2 text-xs">
              {item.image_url&&<img src={item.image_url} alt={item.title} className="w-full h-40 rounded-lg object-cover"/>}
              <div className="flex justify-between items-start">
                <h2 className="text-sm font-semibold">{item.title}</h2>
                <span className="badge">{STATUS_LABELS[item.status]}</span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="font-mono text-2xl font-bold">{prio}</span>
                <div className="text-right font-mono">
                  <p>{item.planned_budget ? `${item.planned_budget.toLocaleString('ru-RU')} ₽` : '—'}</p>
                  {item.sapphire_price > 0 && <p className="text-ink-muted">{item.sapphire_price} 💎</p>}
                </div>
              </div>
              {item.comment && <p className="text-ink-muted">{item.comment}</p>}
              <div className="flex gap-1.5 pt-1">
                {item.shop_url && (
                  <a href={item.shop_url} target="_blank" rel="noreferrer" className="btn-secondary flex-1 text-xs">
                    <ExternalLink className="w-3 h-3" /> Магазин
                  </a>
                )}
                {item.status !== 'bought' && (
                  <button className="btn-secondary flex-1 text-xs" onClick={() => markBought(item)}>Купил</button>
                )}
                <button className="btn-ghost p-1" title="Редактировать" onClick={()=>openWish(item)}><Edit2 size={14}/></button>
                <button className="btn-ghost p-1" onClick={() => softDeleteLocal('wishlist', item.id)}><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            </div>
          );
        })}
      </div>

      {open && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={saveWish} className="card w-full max-w-md max-h-[90vh] overflow-y-auto space-y-3 text-xs">
            <h2 className="text-base font-semibold">
              {editing?'Редактировать желание':'Новое желание'} · Приоритет: {calcWishlistPriority(form.score_want, form.score_need, form.score_urgent)}
            </h2>
            <input className="input" required placeholder="Название" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as WishlistItem['status'] })}>
              {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            {[
              ['Хочу (0.25)', 'score_want'],
              ['Надо (0.45)', 'score_need'],
              ['Срочно (0.30)', 'score_urgent'],
            ].map(([label, key]) => (
              <div key={key}>
                <div className="flex justify-between"><span>{label}</span><span className="font-mono">{form[key as 'score_want']}/10</span></div>
                <input type="range" min={1} max={10} value={form[key as 'score_want']} onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })} className="w-full accent-black" />
              </div>
            ))}
            <div className="grid grid-cols-2 gap-2">
              <input type="number" className="input" placeholder="Бюджет ₽" value={form.planned_budget} onChange={(e) => setForm({ ...form, planned_budget: e.target.value })} />
              <input type="number" className="input" placeholder="Цена в Сапфирах" value={form.sapphire_price} onChange={(e) => setForm({ ...form, sapphire_price: e.target.value })} />
            </div>
            <input className="input" placeholder="Ссылка на магазин" value={form.shop_url} onChange={(e) => setForm({ ...form, shop_url: e.target.value })} />
            <label>Ссылка на фотографию<input className="input" type="url" value={form.image_url} onChange={e=>setForm({...form,image_url:e.target.value})}/></label>{form.image_url&&<img src={form.image_url} alt="Предпросмотр" className="w-24 h-24 object-cover rounded"/>}<label>Комментарий<textarea className="input" value={form.comment} onChange={e=>setForm({...form,comment:e.target.value})}/></label>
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
