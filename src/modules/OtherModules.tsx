import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Wrench, Download } from 'lucide-react';
import { SearchSelect } from '../components/SearchSelect';
import { Layout } from '../components/Layout';
import { db, upsertLocal } from '../lib/db';
import { todayISO, InventoryItem, ProductDirectory, FoodStock, FoodDiary, Book, ReadingSession } from '../types/models';
import type { ShellProps } from '../types/shell';

type Field = {key:string;label:string;type?:string;options?:[string,string][];required?:boolean;min?:number;max?:number;step?:string;search?:{id:string;name:string}[]};
function FieldSet({fields,values,set}:{fields:Field[];values:Record<string,string>;set:(key:string,value:string)=>void}){
  return <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{fields.map(f=><label key={f.key} className="block text-xs space-y-1"><span>{f.label}</span>{f.search?<SearchSelect options={f.search} value={values[f.key]||''} onChange={v=>set(f.key,v)} placeholder={f.label}/>:f.options?<select className="input" value={values[f.key]||''} required={f.required} onChange={e=>set(f.key,e.target.value)}>{f.options.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>:f.type==='textarea'?<textarea className="input" rows={2} value={values[f.key]||''} onChange={e=>set(f.key,e.target.value)}/>:<input className="input" type={f.type||'text'} min={f.min} max={f.max} step={f.step} required={f.required} value={values[f.key]||''} onChange={e=>set(f.key,e.target.value)}/>}</label>)}</div>;
}
function Editor({title,children,onClose,onSave}:{title:string;children:React.ReactNode;onClose:()=>void;onSave:(e:React.FormEvent)=>void}){
 return <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"><form className="card w-full max-w-2xl max-h-[90vh] overflow-y-auto space-y-4" onSubmit={onSave}><div className="flex justify-between items-center"><h2>{title}</h2><button type="button" className="btn-ghost" onClick={onClose} aria-label="Закрыть">×</button></div>{children}<div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Отмена</button><button className="btn-primary">Сохранить</button></div></form></div>;
}
function strings(obj:Record<string,unknown>){return Object.fromEntries(Object.entries(obj).map(([k,v])=>[k,Array.isArray(v)?v.join(', '):String(v??'')]));}
function localDate(d=new Date()){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
const numeric=(v:string|undefined)=>v==null||v===''?null:Number(v);
const invStatus:[string,string][]=[['in_use','Используется'],['in_storage','На хранении'],['packed','Упаковано'],['in_transit','В пути'],['unpacked','Распаковано'],['lent_out','Одолжено'],['in_repair','В ремонте'],['to_sell','На продажу'],['discarded','Списано']];
export const InventoryModule:React.FC<{shell:ShellProps;consumablesOnly?:boolean}>=({shell,consumablesOnly})=>{
 const items=useLiveQuery(()=>db.inventory_items.filter(i=>!i.is_deleted&&(!consumablesOnly||i.is_consumable)).toArray(),[consumablesOnly],[]);
 const locations=useLiveQuery(()=>db.storage_locations.filter(x=>!x.is_deleted).toArray(),[],[]);
 const spheres=useLiveQuery(()=>db.sphere_of_life.filter(x=>!x.is_deleted).toArray(),[],[]);
 const projects=useLiveQuery(()=>db.projects.filter(x=>!x.is_deleted).toArray(),[],[]);
 const receipts=useLiveQuery(()=>db.receipts.filter(x=>!x.is_deleted).toArray(),[],[]);
 const [view,setView]=useState('cards');const [edit,setEdit]=useState<InventoryItem|null|undefined>(undefined);const [v,setV]=useState<Record<string,string>>({});
 function open(item?:InventoryItem){setEdit(item||null);setV({quantity:'1',unit:'шт',status:'in_use',is_consumable:String(Boolean(consumablesOnly)),min_stock_threshold:'0',...strings((item||{}) as unknown as Record<string,unknown>)});}
 const fields:Field[]=[{key:'name',label:'Название',required:true},{key:'quantity',label:'Количество',type:'number',min:0,step:'.01',required:true},{key:'unit',label:'Единица',required:true},{key:'status',label:'Статус',options:invStatus},{key:'category',label:'Категория'},{key:'location_id',label:'Место хранения',search:locations},{key:'sphere_id',label:'Сфера',search:spheres},{key:'project_id',label:'Проект',search:projects.filter(p=>!v.sphere_id||p.sphere_id===v.sphere_id)},{key:'usage_frequency',label:'Частота использования'},{key:'importance_level',label:'Важность',type:'number',min:0,step:'1'},{key:'color',label:'Цвет'},{key:'model',label:'Модель'},{key:'purchase_price',label:'Цена покупки',type:'number',min:0,step:'.01'},{key:'purchase_date',label:'Дата покупки',type:'date'},{key:'lifespan_months',label:'Срок службы (мес.)',type:'number',min:0,step:'1'},{key:'dimensions',label:'Габариты'},{key:'weight_kg',label:'Вес (кг)',type:'number',min:0,step:'.001'},{key:'specs_description',label:'Характеристики',type:'textarea'},{key:'last_maintenance_date',label:'Последнее ТО',type:'date'},{key:'maintenance_interval_days',label:'Интервал ТО (дни)',type:'number',min:0,step:'1'},{key:'warranty_until',label:'Гарантия до',type:'date'},{key:'is_consumable',label:'Расходник',options:[['false','Нет'],['true','Да']]},{key:'min_stock_threshold',label:'Минимальный запас',type:'number',min:0,step:'.01'},{key:'lent_to',label:'Кому одолжено'},{key:'photo_url',label:'Ссылка на фото',type:'url'},{key:'receipt_id',label:'Чек',search:receipts.map(r=>({id:r.id,name:r.store_name+' · '+r.purchased_at.slice(0,10)}))},{key:'tags',label:'Теги через запятую'}];
 async function save(e:React.FormEvent){e.preventDefault();if(!v.name?.trim())return;const data:Record<string,unknown>={...(edit||{})};for(const f of fields)data[f.key]=f.type==='number'?numeric(v[f.key]):v[f.key]||null;Object.assign(data,{name:v.name.trim(),quantity:Number(v.quantity),is_consumable:v.is_consumable==='true',min_stock_threshold:Number(v.min_stock_threshold||0),tags:(v.tags||'').split(',').map(x=>x.trim()).filter(Boolean)});await upsertLocal('inventory_items',data);setEdit(undefined);}
 async function maintenance(item:InventoryItem){await upsertLocal('task',{title:'Провести техническое обслуживание '+item.name,status:'ЗАПЛАНИРОВАННО',planned_date:todayISO(),priority:'P3',sphere_id:item.sphere_id||null,project_id:item.project_id||null});}
 const actions=(item:InventoryItem)=><div className="flex flex-wrap gap-1"><button className="btn-secondary" onClick={()=>upsertLocal('inventory_items',{...item,quantity:Math.max(0,Number(item.quantity)-1)})}>−1</button><button className="btn-secondary" onClick={()=>upsertLocal('inventory_items',{...item,quantity:Number(item.quantity)+1})}>+1</button><button className="btn-ghost" onClick={()=>open(item)}>Правка</button>{!consumablesOnly&&<button className="btn-ghost" onClick={()=>maintenance(item)}><Wrench size={14}/> ТО</button>}</div>;
 const controls=<div className="space-y-2"><button className="btn-primary w-full" onClick={()=>open()}>Добавить вещь</button><button className="btn-secondary w-full" onClick={()=>setView(view==='cards'?'table':'cards')}>{view==='cards'?'Таблица':'Карточки'}</button></div>;
 return <Layout {...shell} sidebarContent={controls}><div className="flex flex-wrap justify-between items-center gap-2"><h1>{consumablesOnly?'Расходники':'Инвентарь'}</h1><div className="flex gap-2"><button className="btn-secondary" onClick={()=>setView(view==='cards'?'table':'cards')}>{view==='cards'?'Таблица':'Карточки'}</button><button className="btn-primary" onClick={()=>open()}>Добавить вещь</button></div></div>{view==='table'?<div className="card overflow-x-auto"><table className="w-full text-xs"><thead><tr>{['Название','Количество','Категория','Место','Статус','Цена','Действия'].map(x=><th key={x} className="text-left">{x}</th>)}</tr></thead><tbody>{items.map(i=><tr key={i.id}><td><button onClick={()=>open(i)}>{i.name}</button></td><td>{i.quantity} {i.unit}</td><td>{i.category}</td><td>{locations.find(l=>l.id===i.location_id)?.name}</td><td>{invStatus.find(([x])=>x===i.status)?.[1]}</td><td>{i.purchase_price??'—'}</td><td>{actions(i)}</td></tr>)}</tbody></table></div>:<div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">{items.map(i=><div className="card space-y-3" key={i.id}>{(i as any).photo_url&&<img src={(i as any).photo_url} alt={i.name} className="w-full h-36 object-cover rounded-xl"/>}<button className="text-left font-semibold" onClick={()=>open(i)}>{i.name}</button><p className="text-xl font-bold">{i.quantity} {i.unit}</p><p className="text-xs text-ink-muted">{i.category||''} · {invStatus.find(([x])=>x===i.status)?.[1]}</p>{actions(i)}</div>)}</div>}{edit!==undefined&&<Editor title={edit?'Редактировать вещь':'Новая вещь'} onClose={()=>setEdit(undefined)} onSave={save}><FieldSet fields={fields} values={v} set={(k,val)=>setV(old=>({...old,[k]:val,...(k==='sphere_id'?{project_id:''}:k==='project_id'&&val?{sphere_id:projects.find(p=>p.id===val)?.sphere_id||old.sphere_id}:{})}))}/></Editor>}</Layout>;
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
