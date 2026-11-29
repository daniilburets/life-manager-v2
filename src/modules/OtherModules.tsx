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

const mealTypes:[FoodDiary['meal_type'],string][]=[['breakfast','Завтрак'],['lunch','Обед'],['dinner','Ужин'],['snack','Перекус'],['drink','Напитки']];
const nutrientFields=[['calories','Калории'],['protein','Белки'],['fat','Жиры'],['carbs','Углеводы'],['sugar','Сахар'],['fiber','Клетчатка'],['saturated_fat','Насыщенные жиры'],['unsaturated_fat','Ненасыщенные жиры'],['caffeine_mg','Кофеин (мг)']] as const;
const totals=(rows:FoodDiary[])=>({calories:rows.reduce((a,d)=>a+Number(d.calories||0),0),protein:rows.reduce((a,d)=>a+Number(d.protein||0),0),fat:rows.reduce((a,d)=>a+Number(d.fat||0),0),carbs:rows.reduce((a,d)=>a+Number(d.carbs||0),0)});
const fmt=(n:number)=>n.toLocaleString('ru-RU',{maximumFractionDigits:1});
export const NutritionModule:React.FC<{shell:ShellProps;sub:'diary'|'stock'|'products'}>=({shell,sub})=>{
 const products=useLiveQuery(()=>db.product_directory.filter(p=>!p.is_deleted).toArray(),[],[]);
 const diary=useLiveQuery(()=>db.food_diary.filter(f=>!f.is_deleted).reverse().sortBy('eaten_at'),[],[]);
 const stock=useLiveQuery(()=>db.food_stock.filter(f=>!f.is_deleted&&f.status!=='finished'&&f.status!=='discarded').toArray(),[],[]);
 const locations=useLiveQuery(()=>db.storage_locations.filter(x=>!x.is_deleted).toArray(),[],[]);
 const [editor,setEditor]=useState<'product'|'meal'|'stock'|null>(null);const [productEdit,setProductEdit]=useState<ProductDirectory|null>(null);
 const [v,setV]=useState<Record<string,string>>({});const [mealMode,setMealMode]=useState('meal');const [lines,setLines]=useState([{product:'',weight:'100'}]);const [stockSort,setStockSort]=useState('desc');const [amounts,setAmounts]=useState<Record<string,string>>({});const [period,setPeriod]=useState(7);const [saving,setSaving]=useState(false);
 const set=(key:string,value:string)=>setV(o=>({...o,[key]:value}));
 function openProduct(p?:ProductDirectory){setProductEdit(p||null);setV(p?strings(p as unknown as Record<string,unknown>):Object.fromEntries(nutrientFields.map(([k])=>[k,'0'])));setEditor('product');}
 function openMeal(){setV({date:localDate(),time:new Date().toTimeString().slice(0,5),meal_type:'lunch'});setLines([{product:'',weight:'100'}]);setMealMode('meal');setEditor('meal');}
 function openStock(){setV({product_id:'',quantity:'100',unit:'г',purchased_date:localDate(),status:'in_stock',min_threshold:'0'});setEditor('stock');}
 const productFields:Field[]=[{key:'name',label:'Название',required:true},{key:'category',label:'Категория'},...nutrientFields.map(([key,label])=>({key,label:label+' / 100 г',type:'number',step:'.01',min:0,required:true}))];
 async function save(e:React.FormEvent){e.preventDefault();if(saving)return;setSaving(true);try{
  if(editor==='product'){if(!v.name?.trim())throw Error('Укажите название');await upsertLocal('product_directory',{...(productEdit||{}),name:v.name.trim(),category:v.category||null,...Object.fromEntries(nutrientFields.map(([k])=>[k,Number(v[k]||0)]))});}
  if(editor==='meal'){const at=new Date(v.date+'T'+v.time);if(!Number.isFinite(at.getTime()))throw Error('Укажите дату и время');const selected=mealMode==='single'?lines.slice(0,1):lines;const records=selected.map(l=>{const p=products.find(p=>p.id===l.product);const weight=Number(l.weight);if(!p||!Number.isFinite(weight)||weight<=0)throw Error('Выберите продукт и положительный вес в каждой строке');return {eaten_at:at.toISOString(),meal_type:v.meal_type,product_id:p.id,weight_g:weight,note:v.note||null,...Object.fromEntries(nutrientFields.map(([k])=>[k,Number((Number(p[k]||0)*weight/100).toFixed(2))]))};});await db.transaction('rw',db.food_diary,db.sync_queue,async()=>{for(const record of records)await upsertLocal('food_diary',record);});}
  if(editor==='stock'){if(!v.product_id||!Number.isFinite(Number(v.quantity))||Number(v.quantity)<=0)throw Error('Выберите продукт и количество');await upsertLocal('food_stock',{product_id:v.product_id,quantity:Number(v.quantity),unit:'г',location_id:v.location_id||null,purchased_date:v.purchased_date||null,expiration_date:v.expiration_date||null,min_threshold:Number(v.min_threshold||0),status:'in_stock'});}
  setEditor(null);
 }catch(e){alert(e instanceof Error?e.message:String(e));}finally{setSaving(false);}}
 async function changeStock(s:FoodStock,delta:number){const amount=Number(amounts[s.id]||1);if(!Number.isFinite(amount)||amount<=0||!Number.isInteger(amount)){alert('Введите целое число граммов');return;}if(!['г','g','гр','грамм','кг','kg'].includes(s.unit.toLowerCase())){alert('Для этой единицы измерения изменение в граммах недоступно.');return;}const k=['кг','kg'].includes(s.unit.toLowerCase())?1000:1;await db.transaction('rw',db.food_stock,db.sync_queue,async()=>{const current=await db.food_stock.get(s.id);if(!current||current.is_deleted)return;const quantity=Math.max(0,Math.round((Number(current.quantity)+delta*amount/k)*1000)/1000);await upsertLocal('food_stock',{...current,quantity,status:quantity===0?'finished':current.status});});}
 const dayGroups=new Map<string,FoodDiary[]>();for(const d of diary){const date=localDate(new Date(d.eaten_at));dayGroups.set(date,[...(dayGroups.get(date)||[]),d]);}
 const chartDays=Array.from({length:period},(_,i)=>{const d=new Date();d.setDate(d.getDate()-period+1+i);const date=localDate(d);return{date,...totals(dayGroups.get(date)||[])};});const max=Math.max(1,...chartDays.map(d=>d.calories));const sum=totals(chartDays.flatMap(d=>dayGroups.get(d.date)||[]));const macro=[{name:'Белки',value:sum.protein*4,color:'#1766a6'},{name:'Жиры',value:sum.fat*9,color:'#555b64'},{name:'Углеводы',value:sum.carbs*4,color:'#9dccff'}];const macroTotal=macro.reduce((a,m)=>a+m.value,0);let offset=0;
 const action=sub==='products'?()=>openProduct():sub==='stock'?openStock:openMeal;const actionLabel=sub==='diary'?'Записать еду':'Добавить продукт';
 const grams=(s:FoodStock)=>Number(s.quantity)*(['кг','kg'].includes(s.unit.toLowerCase())?1000:1);
 return <Layout {...shell} sidebarContent={<div className="space-y-2"><button className="btn-primary w-full" onClick={action}>{actionLabel}</button>{sub==='stock'&&<select className="input" value={stockSort} onChange={e=>setStockSort(e.target.value)}><option value="desc">По убыванию количества</option><option value="asc">По возрастанию количества</option></select>}</div>}><div className="flex flex-wrap items-center justify-between gap-2"><h1>{sub==='diary'?'Дневник питания':sub==='stock'?'Запасы продуктов':'Справочник продуктов'}</h1><button className="btn-primary" onClick={action}>{actionLabel}</button></div>
 {sub==='products'&&<div className="card overflow-x-auto"><table className="w-full text-xs"><thead><tr><th>Продукт</th><th>Категория</th>{nutrientFields.map(([k,l])=><th key={k}>{l}</th>)}</tr></thead><tbody>{products.map(p=><tr key={p.id}><td><button className="font-semibold text-left" onClick={()=>openProduct(p)}>{p.name}</button></td><td>{p.category}</td>{nutrientFields.map(([k])=><td key={k}>{p[k]}</td>)}</tr>)}</tbody></table></div>}
 {sub==='stock'&&<><select className="input max-w-xs mb-3" value={stockSort} onChange={e=>setStockSort(e.target.value)}><option value="desc">Количество ↓</option><option value="asc">Количество ↑</option></select><div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">{[...stock].sort((a,b)=>(stockSort==='desc'?-1:1)*(grams(a)-grams(b))).map(s=><div key={s.id} className="card space-y-3"><h2>{products.find(p=>p.id===s.product_id)?.name||'Продукт'}</h2><strong className="text-2xl">{s.quantity} {s.unit}</strong><p className="text-xs text-ink-muted">Годен до {s.expiration_date||'—'}</p><div className="flex gap-1 items-center"><button className="btn-secondary" onClick={()=>changeStock(s,-1)}>Списать</button><input aria-label="Количество граммов" type="number" min="1" step="1" className="input w-20" value={amounts[s.id]||'1'} onChange={e=>setAmounts(o=>({...o,[s.id]:e.target.value}))}/><button className="btn-primary" onClick={()=>changeStock(s,1)}>Добавить</button></div></div>)}</div></>}
 {sub==='diary'&&<><section className="card mb-5 space-y-4"><div className="flex justify-between items-center"><h2>Аналитика питания</h2><div className="flex gap-1">{[7,30].map(n=><button key={n} className={period===n?'btn-primary':'btn-secondary'} onClick={()=>setPeriod(n)}>{n} дн.</button>)}</div></div><div className="grid md:grid-cols-3 gap-4"><div className="md:col-span-2"><p className="text-xs text-ink-muted">Калории по дням</p><div className="flex items-end gap-1 h-40 mt-3">{chartDays.map(d=><div className="flex-1 min-w-0 flex flex-col justify-end items-center h-full" key={d.date} title={d.date+': '+fmt(d.calories)+' ккал'}><div className="bg-accent rounded-t w-full" style={{height:Math.max(1,d.calories/max*125)}}/><span className="text-[9px]">{period===7?d.date.slice(8):''}</span></div>)}</div></div><div><p className="text-xs text-ink-muted">Доли энергии из БЖУ</p><svg viewBox="0 0 140 140" className="w-36 mx-auto"><circle cx="70" cy="70" r="50" stroke="#e9ebef" strokeWidth="22" fill="none"/>{macroTotal>0&&macro.map(m=>{const fraction=m.value/macroTotal*100,start=offset;offset+=fraction;return <circle key={m.name} cx="70" cy="70" r="50" stroke={m.color} strokeWidth="22" fill="none" pathLength="100" strokeDasharray={fraction+' '+(100-fraction)} strokeDashoffset={-start} transform="rotate(-90 70 70)"/>})}<text x="70" y="75" fontSize="12" textAnchor="middle">БЖУ</text></svg><div className="space-y-1 text-xs">{macro.map(m=><div key={m.name} className="flex justify-between"><span style={{color:m.color}}>{m.name}</span><span>{macroTotal?Math.round(m.value/macroTotal*100):0}%</span></div>)}</div></div></div><p className="text-xs">Всего за период: {fmt(sum.calories)} ккал · Б {fmt(sum.protein)} · Ж {fmt(sum.fat)} · У {fmt(sum.carbs)} г</p></section>{[...dayGroups.entries()].sort(([a],[b])=>b.localeCompare(a)).map(([date,rows])=>{const t=totals(rows);return <section className="mb-5" key={date}><div className="flex flex-wrap justify-between items-baseline gap-2 mb-3"><h2 className="!text-xl">{new Date(date+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'})}</h2><span className="badge">{fmt(t.calories)} ккал · Б {fmt(t.protein)} · Ж {fmt(t.fat)} · У {fmt(t.carbs)}</span></div><div className="card space-y-4">{mealTypes.map(([type,label])=>{const entries=rows.filter(r=>r.meal_type===type).sort((a,b)=>a.eaten_at.localeCompare(b.eaten_at));return entries.length>0&&<div key={type}><h3 className="mb-2">{label}</h3>{entries.map(d=><div key={d.id} className="flex justify-between gap-2 py-2 text-xs"><span>{new Date(d.eaten_at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})} · {products.find(p=>p.id===d.product_id)?.name||'Продукт'} ({d.weight_g} г)</span><span>{fmt(Number(d.calories||0))} ккал</span></div>)}</div>})}</div></section>})}</>}
 {editor&&<Editor title={editor==='product'?'Продукт':editor==='stock'?'Добавить запас':'Записать еду'} onClose={()=>!saving&&setEditor(null)} onSave={save}>{editor==='product'?<FieldSet fields={productFields} values={v} set={set}/>:editor==='stock'?<FieldSet fields={[{key:'product_id',label:'Продукт',search:products},{key:'quantity',label:'Вес, г',type:'number',min:1,step:'1',required:true},{key:'location_id',label:'Место хранения',search:locations},{key:'purchased_date',label:'Дата покупки',type:'date'},{key:'expiration_date',label:'Годен до',type:'date'},{key:'min_threshold',label:'Минимальный запас, г',type:'number',min:0,step:'1'}]} values={v} set={set}/>:<><div className="flex flex-wrap gap-2">{[['meal','Записать приём пищи'],['single','Отдельный продукт']].map(([k,l])=><button key={k} type="button" className={mealMode===k?'btn-primary':'btn-secondary'} onClick={()=>setMealMode(k)}>{l}</button>)}</div><FieldSet fields={[{key:'date',label:'Дата',type:'date',required:true},{key:'time',label:'Время',type:'time',required:true},{key:'meal_type',label:'Приём пищи',options:mealTypes},{key:'note',label:'Заметка'}]} values={v} set={set}/>{(mealMode==='single'?lines.slice(0,1):lines).map((l,i)=><div key={i} className="grid grid-cols-[1fr_100px_auto] gap-2 items-center"><SearchSelect options={products} value={l.product} placeholder="Продукт" onChange={id=>setLines(old=>old.map((x,j)=>j===i?{...x,product:id}:x))}/><input className="input" type="number" min="1" step="1" required aria-label="Вес, г" value={l.weight} onChange={e=>setLines(old=>old.map((x,j)=>j===i?{...x,weight:e.target.value}:x))}/><button type="button" className="btn-ghost" disabled={lines.length===1||mealMode==='single'} onClick={()=>setLines(old=>old.filter((_,j)=>i!==j))}>×</button></div>)}{mealMode==='meal'&&<button type="button" className="btn-secondary" onClick={()=>setLines(old=>[...old,{product:'',weight:'100'}])}>+ Добавить продукт</button>}</>}</Editor>}
 </Layout>;
};

const bookFormats:[string,string][]=[['paper','Бумажная'],['ebook_phone','Электронная (телефон)'],['ebook_tablet','Электронная (планшет)'],['audio','Аудиокнига']];
const bookStatuses:[string,string][]=[['planned','Запланирована'],['reading','Читаю'],['completed','Прочитана'],['dropped','Брошена']];
export const ReadingModule:React.FC<{shell:ShellProps}>=({shell})=>{
 const books=useLiveQuery(()=>db.books.filter(b=>!b.is_deleted).toArray(),[],[]);const sessions=useLiveQuery(()=>db.reading_sessions.filter(s=>!s.is_deleted).toArray(),[],[]);const spheres=useLiveQuery(()=>db.sphere_of_life.filter(s=>!s.is_deleted).toArray(),[],[]);
 const [year,setYear]=useState(new Date().getFullYear());const [kind,setKind]=useState<'pages'|'audio'>('pages');const [editor,setEditor]=useState<'book'|'session'|null>(null);const [editing,setEditing]=useState<Book|null>(null);const [v,setV]=useState<Record<string,string>>({});
 const set=(k:string,value:string)=>setV(o=>({...o,[k]:value}));
 function openBook(b?:Book){setEditing(b||null);setV({format:'paper',status:'planned',total_units:'0',...strings((b||{}) as unknown as Record<string,unknown>)});setEditor('book');}
 function openSession(id=''){setV({book_id:id,session_date:localDate(),units_read:'20'});setEditor('session');}
 const fields:Field[]=[{key:'title',label:'Название',required:true},{key:'author',label:'Автор'},{key:'publish_year',label:'Год издания',type:'number',step:'1'},{key:'genre',label:'Жанр'},{key:'format',label:'Формат',options:bookFormats},{key:'status',label:'Статус',options:bookStatuses},{key:'total_units',label:v.format==='audio'?'Длительность, мин':'Количество страниц',type:'number',min:0,step:'1',required:true},{key:'started_date',label:'Дата начала',type:'date'},{key:'finished_date',label:'Дата окончания',type:'date'},{key:'rating_utility',label:'Полезность (1–10)',type:'number',min:1,max:10,step:'1'},{key:'rating_uniqueness',label:'Уникальность (1–10)',type:'number',min:1,max:10,step:'1'},{key:'rating_interest',label:'Интерес (1–10)',type:'number',min:1,max:10,step:'1'},{key:'sphere_id',label:'Сфера жизни',search:spheres},{key:'notes_url',label:'Ссылка на заметки',type:'url'},{key:'cover_url',label:'Ссылка на обложку',type:'url'}];
 async function save(e:React.FormEvent){e.preventDefault();if(editor==='book'){if(!v.title?.trim())return;const data:Record<string,unknown>={...(editing||{})};for(const f of fields)data[f.key]=f.type==='number'?numeric(v[f.key]):v[f.key]||null;await upsertLocal('books',{...data,title:v.title.trim(),total_units:Number(v.total_units||0)});}else{if(!books.some(b=>b.id===v.book_id)||Number(v.units_read)<=0||!Number.isInteger(Number(v.units_read))){alert('Выберите книгу и положительное число страниц или минут');return;}await upsertLocal<ReadingSession>('reading_sessions',{book_id:v.book_id,session_date:v.session_date,units_read:Number(v.units_read),location:v.location||null,note:v.note||null});}setEditor(null);}
 const eligible=new Set(books.filter(b=>kind==='audio'?b.format==='audio':b.format!=='audio').map(b=>b.id));const relevant=sessions.filter(s=>eligible.has(s.book_id));const months=Array.from({length:12},(_,i)=>relevant.filter(s=>s.session_date.startsWith(year+'-'+String(i+1).padStart(2,'0'))).reduce((a,s)=>a+Number(s.units_read),0));const max=Math.max(1,...months);const unit=kind==='audio'?'мин':'стр.';
 const controls=<div className="space-y-2"><button className="btn-primary w-full" onClick={()=>openBook()}>Добавить книгу</button><button className="btn-secondary w-full" onClick={()=>openSession()}>Добавить запись прочитанного</button></div>;
 return <Layout {...shell} sidebarContent={controls}><div className="flex flex-wrap items-center justify-between gap-2"><h1>Трекер чтения</h1><div className="flex flex-wrap gap-2"><button className="btn-secondary" onClick={()=>openSession()}>Записать прочитанное</button><button className="btn-primary" onClick={()=>openBook()}>Добавить книгу</button></div></div><section className="card mb-5 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2>Прочитано за год</h2><div className="flex gap-2 items-center"><button className="btn-secondary" onClick={()=>setYear(y=>y-1)}>←</button><b>{year}</b><button className="btn-secondary" onClick={()=>setYear(y=>y+1)}>→</button></div></div><div className="flex gap-2"><button className={kind==='pages'?'btn-primary':'btn-secondary'} onClick={()=>setKind('pages')}>Страницы</button><button className={kind==='audio'?'btn-primary':'btn-secondary'} onClick={()=>setKind('audio')}>Аудио, минуты</button></div><div className="text-2xl font-bold">{months.reduce((a,b)=>a+b,0)} {unit}</div><div className="overflow-x-auto"><div className="flex items-end gap-2 min-w-[500px] h-48">{months.map((n,i)=><div key={i} className="flex-1 flex flex-col justify-end items-center h-full" title={n+' '+unit}><span className="text-[10px]">{n||''}</span><div className="bg-accent rounded-t w-full" style={{height:Math.max(1,n/max*150)}}/><span className="text-[10px]">{['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'][i]}</span></div>)}</div></div></section><div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">{books.map(b=>{const read=sessions.filter(s=>s.book_id===b.id).reduce((a,s)=>a+Number(s.units_read),0);const pct=b.total_units?Math.min(100,Math.round(read/b.total_units*100)):0;return <article className="card space-y-3" key={b.id}><button className="flex items-start gap-3 text-left w-full" onClick={()=>openBook(b)}>{b.cover_url?<img className="w-24 h-32 object-cover rounded-lg" src={b.cover_url} alt={b.title}/>:<div className="w-24 h-32 shrink-0 rounded-lg bg-surface-muted grid place-items-center text-xs text-ink-muted">Обложка</div>}<div className="min-w-0"><h2>{b.title}</h2><p className="text-xs text-ink-muted">{b.author}</p><span className="badge mt-2">{bookStatuses.find(([k])=>k===b.status)?.[1]}</span></div></button><div className="h-2 bg-surface-muted rounded-full"><div className="bg-accent h-full rounded-full" style={{width:pct+'%'}}/></div><div className="flex justify-between text-xs"><span>{read}/{b.total_units} {b.format==='audio'?'мин':'стр.'}</span><b>{pct}%</b></div><button className="btn-secondary w-full" onClick={()=>openSession(b.id)}>+ Прочитано</button></article>})}</div>{editor&&<Editor title={editor==='book'?(editing?'Редактировать книгу':'Новая книга'):'Запись прочитанного'} onClose={()=>setEditor(null)} onSave={save}><FieldSet fields={editor==='book'?fields:[{key:'book_id',label:'Книга',search:books.map(b=>({id:b.id,name:b.title}))},{key:'session_date',label:'Дата',type:'date',required:true},{key:'units_read',label:books.find(b=>b.id===v.book_id)?.format==='audio'?'Прослушано (мин)':'Прочитано (стр.)',type:'number',min:1,step:'1',required:true},{key:'location',label:'Место'},{key:'note',label:'Заметка',type:'textarea'}]} values={v} set={set}/>{editor==='book'&&v.cover_url&&<img className="max-h-44 rounded-lg" src={v.cover_url} alt="Предпросмотр обложки"/>}</Editor>}</Layout>;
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
