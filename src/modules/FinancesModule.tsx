import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Receipt as ReceiptIcon, Edit2, Trash2 } from 'lucide-react';
import { SalaryModule } from './SalaryModule';
import { FinanceAnalytics } from './FinanceAnalytics';
import { Layout } from '../components/Layout';
import { db, upsertLocal, softDeleteLocal } from '../lib/db';
import { Receipt, ReceiptItem, Transaction } from '../types/models';
import type { ShellProps } from '../types/shell';

interface SmartLine {
  id?:string;
  product_id?:string;
  stock_grams?:string;
  item_name: string;
  quantity: number;
  unit: string;
  unit_price: number;
  target_module: ReceiptItem['target_module'];
}

export const FinancesModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const [view, setView] = useState<'accounts' | 'journal' | 'receipts' | 'analytics' | 'salary'>('accounts');
  const [journalFilters,setJournalFilters]=useState<Record<string,string>>({});
  const [journalSort,setJournalSort]=useState({key:'date',desc:true});
  const [editing,setEditing]=useState<Transaction|null>(null);
  const [saving,setSaving]=useState(false);
  const [txError,setTxError]=useState('');
  const [txOpen, setTxOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptView,setReceiptView]=useState<Receipt|null>(null);
  const [receiptEdit,setReceiptEdit]=useState<Receipt|null>(null);
  const [receiptDate,setReceiptDate]=useState('');
  const [receiptComment,setReceiptComment]=useState('');
  const [receiptError,setReceiptError]=useState('');

  const products=useLiveQuery(()=>db.product_directory.filter(p=>!p.is_deleted).sortBy('name'),[],[]);
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.is_deleted).sortBy('sort_order'), [], []);
  const transactions = useLiveQuery(() => db.transactions.filter((t) => !t.is_deleted).reverse().sortBy('occurred_at'), [], []);
  const receipts = useLiveQuery(() => db.receipts.filter((r) => !r.is_deleted).reverse().sortBy('purchased_at'), [], []);

  const receiptItems=useLiveQuery(()=>db.receipt_items.filter(i=>!i.is_deleted).toArray(),[],[]);
  const projects = useLiveQuery(() => db.projects.toArray(), [], []);
  const journalAccounts = useLiveQuery(() => db.accounts.toArray(), [], []);
  const accountName=(id?:string|null)=>id?(journalAccounts.find(a=>a.id===id)?.name||'Неизвестный счёт'):'';
  const journalColumns:{key:string;label:string;value:(t:Transaction)=>string|number;display?:(t:Transaction)=>string}[]=[
    {key:'date',label:'Дата',value:t=>t.occurred_at,display:t=>new Date(t.occurred_at).toLocaleString('ru-RU')},
    {key:'title',label:'Операция',value:t=>t.title},
    {key:'type',label:'Тип',value:t=>({income:'Доход',expense:'Расход',transfer:'Перевод',currency_exchange:'Обмен валют'}[t.tx_type]||t.tx_type)},
    {key:'category',label:'Категория',value:t=>t.category||''},
    {key:'project',label:'Проект',value:t=>projects.find(p=>p.id===t.project_id)?.name||''},
    {key:'from',label:'Счёт списания',value:t=>accountName(t.from_account_id)},
    {key:'to',label:'Счёт зачисления',value:t=>accountName(t.to_account_id)},
    {key:'amount',label:'Сумма',value:t=>Number(t.amount),display:t=>Number(t.amount).toLocaleString('ru-RU')},
    {key:'currency',label:'Валюта',value:t=>t.currency}
  ];
  const journalRows=transactions.filter(t=>journalColumns.every(c=>[String(c.value(t)),c.display?.(t)||''].some(v=>v.toLowerCase().includes((journalFilters[c.key]||'').toLowerCase())))).sort((a,b)=>{
    const c=journalColumns.find(c=>c.key===journalSort.key)!;const x=c.value(a),y=c.value(b);return (journalSort.desc?-1:1)*(typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'ru',{numeric:true}));
  });
  const totalRub = accounts.filter(a=>!a.is_archived&&a.name.trim().toLocaleLowerCase('ru-RU')!=='кредитка (сбер)').reduce((acc, a) => acc + Number(a.balance) * Number(a.fx_rate_to_rub || 1), 0);

  // Одиночная операция
  const [txForm, setTxForm] = useState({
    title: '',
    tx_type: 'expense' as 'income' | 'expense' | 'transfer' | 'currency_exchange',
    amount: '',
    from_account_id: '',
    to_account_id: '',
    category: 'Прочее',
    date: '',
    target_amount: '',
  });

  // Умный чек (строго ручной ввод без QR и OCR)
  const [storeName, setStoreName] = useState('');
  const [receiptAccId, setReceiptAccId] = useState('');
  const [lines, setLines] = useState<SmartLine[]>([
    { item_name: '', quantity: 1, unit: 'шт', unit_price: 0, target_module: 'none' },
  ]);

  function dateInput(d:Date){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
  function openTx(t?:Transaction){
    setEditing(t||null);setTxError('');
    setTxForm({title:t?.title||'',tx_type:t?.tx_type||'expense',amount:t?String(t.amount):'',from_account_id:t?.from_account_id||'',to_account_id:t?.to_account_id||'',category:t?.category||'Прочее',date:dateInput(t?new Date(t.occurred_at):new Date()),target_amount:t?.target_amount==null?'':String(t.target_amount)});
    setTxOpen(true);
  }
  // Reverse old effects, then apply the new effects using a single local transaction.
  function effects(t:Pick<Transaction,'tx_type'|'amount'|'target_amount'|'from_account_id'|'to_account_id'>,sign:number,deltas:Map<string,number>){
    const add=(id:string|null|undefined,amount:number)=>{if(id)deltas.set(id,(deltas.get(id)||0)+sign*amount);};
    if(t.tx_type!=='income')add(t.from_account_id,-Number(t.amount));
    if(t.tx_type!=='expense')add(t.to_account_id,Number(t.tx_type==='currency_exchange'?t.target_amount??t.amount:t.amount));
  }
  async function applyDeltas(deltas:Map<string,number>){
    for(const [id,delta] of deltas){
      if(Math.abs(delta)<0.000001)continue;
      const account=await db.accounts.get(id);
      if(!account||account.is_deleted)throw Error('Связанный счёт недоступен. Баланс не изменён.');
      await upsertLocal('accounts',{...account,balance:Number((Number(account.balance)+delta).toFixed(2))});
    }
  }
  async function saveSingleTx(e:React.FormEvent){
    e.preventDefault();if(saving)return;
    const amount=Number(txForm.amount),target=Number(txForm.target_amount);
    const from=txForm.tx_type==='income'?null:txForm.from_account_id||null;
    const to=txForm.tx_type==='expense'?null:txForm.to_account_id||null;
    if(!txForm.title.trim()||!Number.isFinite(amount)||amount<=0||!txForm.date||(txForm.tx_type!=='income'&&!from)||(txForm.tx_type!=='expense'&&!to)||(from&&from===to)||(txForm.tx_type==='currency_exchange'&&(!Number.isFinite(target)||target<=0))){setTxError('Проверьте дату, сумму и счета.');return;}
    setSaving(true);setTxError('');
    try{
      await db.transaction('rw',db.transactions,db.accounts,db.sync_queue,async()=>{
        const old=editing?await db.transactions.get(editing.id):undefined;
        if(editing&&(!old||old.is_deleted))throw Error('Операция уже удалена.');
        if(old?.receipt_id)throw Error('Операция связана с чеком. Изменение пока недоступно.');
        const fromAcc=from?await db.accounts.get(from):undefined,toAcc=to?await db.accounts.get(to):undefined;
        if((from&&!fromAcc)||(to&&!toAcc))throw Error('Счёт не найден.');
        if(fromAcc&&toAcc&&fromAcc.currency!==toAcc.currency&&txForm.tx_type!=='currency_exchange')throw Error('Для разных валют выберите обмен валют.');
        const date=old?new Date(old.occurred_at):new Date();
        const [y,m,d]=txForm.date.split('-').map(Number);date.setFullYear(y,m-1,d);
        const next={...(old||{}),title:txForm.title.trim(),occurred_at:date.toISOString(),tx_type:txForm.tx_type,amount,currency:fromAcc?.currency||toAcc?.currency||'RUB',from_account_id:from,to_account_id:to,category:txForm.category.trim()||null,target_amount:txForm.tx_type==='currency_exchange'?target:null};
        const deltas=new Map<string,number>();if(old)effects(old,-1,deltas);effects(next,1,deltas);
        await applyDeltas(deltas);await upsertLocal('transactions',next);
      });
      setTxOpen(false);
    }catch(err){setTxError(err instanceof Error?err.message:'Ошибка сохранения');}finally{setSaving(false);}
  }
  async function removeTx(t:Transaction){
    if(saving||!confirm('Удалить операцию «'+t.title+'» и скорректировать балансы?'))return;
    setSaving(true);
    try{await db.transaction('rw',db.transactions,db.accounts,db.sync_queue,async()=>{
      const old=await db.transactions.get(t.id);if(!old||old.is_deleted)return;
      if(old.receipt_id)throw Error('Операция связана с чеком. Удаление пока недоступно.');
      const deltas=new Map<string,number>();effects(old,-1,deltas);await applyDeltas(deltas);await softDeleteLocal('transactions',old.id);
    });}catch(err){alert(err instanceof Error?err.message:'Ошибка удаления');}finally{setSaving(false);}
  }

  function openReceipt(r?:Receipt){
    setReceiptEdit(r||null);setReceiptView(null);setReceiptError('');
    setStoreName(r?.store_name||'');setReceiptAccId(r?.account_id||accounts[0]?.id||'');setReceiptDate(dateInput(r?new Date(r.purchased_at):new Date()));setReceiptComment(r?.comment||'');
    setLines(r?receiptItems.filter(i=>i.receipt_id===r.id).map(i=>({id:i.id,item_name:i.item_name,quantity:Number(i.quantity),unit:i.unit,unit_price:Number(i.unit_price),target_module:i.target_module})): [{item_name:'',quantity:1,unit:'шт',unit_price:0,target_module:'none'}]);
    setReceiptOpen(true);
  }
  function lockedLine(line:SmartLine){return Boolean(receiptEdit&&line.id&&receiptItems.find(i=>i.id===line.id&&(i.target_module!=='none'||i.product_id||i.inventory_item_id||i.wishlist_item_id)));}
  const receiptTotal=lines.length?Math.round(lines.reduce((sum,l)=>sum+l.quantity*l.unit_price,0)*100)/100:Number(receiptEdit?.total_amount||0);
  async function saveSmartReceipt(e:React.FormEvent){
    e.preventDefault();if(saving)return;
    if(!storeName.trim()||!receiptAccId||!receiptDate||(!receiptEdit&&!lines.length)||lines.some(l=>!l.item_name.trim()||!l.unit.trim()||!Number.isFinite(l.quantity)||l.quantity<=0||!Number.isFinite(l.unit_price)||l.unit_price<0)){setReceiptError('Проверьте магазин, счёт, дату и все позиции.');return;}
    setSaving(true);setReceiptError('');
    try{await db.transaction('rw',[db.receipts,db.receipt_items,db.accounts,db.transactions,db.inventory_items,db.food_stock,db.product_directory,db.sync_queue],async()=>{
      const old=receiptEdit?await db.receipts.get(receiptEdit.id):undefined;
      if(receiptEdit&&(!old||old.is_deleted))throw Error('Чек не найден');
      const acc=await db.accounts.get(receiptAccId);
      if(!acc||acc.is_deleted)throw Error('Счёт недоступен');
      if(old&&old.currency!==acc.currency)throw Error('Выберите счёт в валюте исходного чека');
      const date=old?new Date(old.purchased_at):new Date();const [y,m,d]=receiptDate.split('-').map(Number);date.setFullYear(y,m-1,d);const purchasedAt=date.toISOString();
      const existing=old?await db.receipt_items.where('receipt_id').equals(old.id).filter(i=>!i.is_deleted).toArray():[];
      const linked=old?await db.transactions.where('receipt_id').equals(old.id).filter(t=>!t.is_deleted).toArray():[];
      // Preserve receipt discounts/rounding not represented by item lines.
      const oldLinesTotal=existing.reduce((sum,l)=>sum+Number(l.quantity)*Number(l.unit_price),0);
      const total=old?Math.round((Number(old.total_amount)+lines.reduce((sum,l)=>sum+l.quantity*l.unit_price,0)-oldLinesTotal)*100)/100:receiptTotal;
      if(!Number.isFinite(total)||total<0)throw Error('Итоговая сумма не может быть отрицательной');
      for(const item of existing){const line=lines.find(l=>l.id===item.id);if(item.target_module!=='none'||item.product_id||item.inventory_item_id||item.wishlist_item_id){if(!line||line.item_name!==item.item_name||line.quantity!==Number(item.quantity)||line.unit_price!==Number(item.unit_price)||line.unit!==item.unit||line.target_module!==item.target_module)throw Error('Распределённые позиции нельзя менять, чтобы не нарушить учёт запасов и вещей.');}}
      if(old&&linked.length!==1&&(total!==Number(old.total_amount)||receiptAccId!==old.account_id))throw Error('У чека нет единственной связанной операции. Изменение суммы или счёта заблокировано.');
      if(linked.some(t=>t.tx_type!=='expense'||t.currency!==acc.currency))throw Error('Связанная операция не соответствует чеку.');
      const receipt=await upsertLocal<Receipt>('receipts',{...(old||{}),purchased_at:purchasedAt,store_name:storeName.trim(),total_amount:total,currency:acc.currency,account_id:acc.id,status:old?.status||'distributed',comment:receiptComment.trim()||null});
      const oldTx=linked[0];
      if(!old||linked.length===1){
        const next={...(oldTx||{}),occurred_at:purchasedAt,title:'Чек: '+storeName.trim(),tx_type:'expense' as const,amount:total,currency:acc.currency,from_account_id:acc.id,category:oldTx?.category||'Чек',receipt_id:receipt.id};
        const deltas=new Map<string,number>();if(oldTx)effects(oldTx,-1,deltas);effects(next,1,deltas);await applyDeltas(deltas);await upsertLocal('transactions',next);
      }
      for(const item of existing)if(!lines.some(l=>l.id===item.id))await softDeleteLocal('receipt_items',item.id);
      for(const line of lines){
        const previous=existing.find(i=>i.id===line.id);
        if(old&&!previous&&line.target_module!=='none')throw Error('Новые позиции в проведённом чеке доступны только как расход.');
        if(previous&&previous.target_module!==line.target_module)throw Error('Изменение назначения проведённой позиции недоступно.');
        let inventoryId=previous?.inventory_item_id||null;
        if(!old&&(line.target_module==='inventory'||line.target_module==='consumable')){
          const inventory=await upsertLocal('inventory_items',{name:line.item_name.trim(),quantity:line.quantity,unit:line.unit,purchase_price:line.unit_price,purchase_date:receiptDate,status:'in_use',is_consumable:line.target_module==='consumable',min_stock_threshold:line.target_module==='consumable'?1:0,receipt_id:receipt.id,tags:[]});inventoryId=inventory.id;
        }
        let productId=previous?.product_id||null;
        if(!old&&line.target_module==='food_stock'){
          const grams=Number(line.stock_grams);
          if(!Number.isFinite(grams)||grams<=0)throw Error('Укажите общий вес продукта в граммах: '+line.item_name);
          const product=await db.product_directory.get(line.product_id||'');
          if(!product||product.is_deleted)throw Error('Выберите продукт из справочника: '+line.item_name);
          productId=product.id;
          await upsertLocal('food_stock',{product_id:product.id,quantity:grams,unit:'г',purchased_date:receiptDate,receipt_id:receipt.id,min_threshold:0,status:'in_stock'});
        }
        await upsertLocal('receipt_items',{...(previous||{}),product_id:productId,receipt_id:receipt.id,item_name:line.item_name.trim(),quantity:line.quantity,unit:line.unit,unit_price:line.unit_price,target_module:line.target_module,inventory_item_id:inventoryId});
      }
    });setReceiptOpen(false);}catch(err){setReceiptError(err instanceof Error?err.message:String(err));}finally{setSaving(false);}
  }

  const sidebar = (
    <div className="space-y-3 text-xs">
      <div className="border border-ink bg-white p-2.5 rounded-2xl">
        <p className="text-ink-muted">Итого по всем счетам</p>
        <p className="text-base font-mono font-bold">{Math.round(totalRub).toLocaleString('ru-RU')} ₽</p>
      </div>
      <div className="space-y-1">
        <button className={view === 'accounts' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setView('accounts')}>Счета и балансы ({accounts.length})</button>
        <button className={view === 'journal' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setView('journal')}>Журнал операций</button>
        <button className={view === 'receipts' ? 'btn-primary w-full' : 'btn-secondary w-full'} onClick={() => setView('receipts')}>Чеки</button>
        <button className={view==="analytics"?"btn-primary w-full":"btn-secondary w-full"} onClick={()=>setView("analytics")}>Аналитика</button>
        <button className={view==="salary"?"btn-primary w-full":"btn-secondary w-full"} onClick={()=>setView("salary")}>Расчётные листки</button>
      </div>
      <div className="border-t border-border pt-2 space-y-1.5">
        <button className="btn-primary w-full" onClick={() => openTx()}>
          <Plus className="w-3.5 h-3.5" /> Новая операция / Перевод
        </button>
        <button className="btn-secondary w-full" onClick={() => openReceipt()}>
          <ReceiptIcon className="w-3.5 h-3.5" /> Добавить чек
        </button>
      </div>
    </div>
  );

  return (
    <Layout {...shell} sidebarContent={sidebar}>
      <h1 className="text-lg font-semibold mb-3">Трекер финансов</h1>

      {view === 'accounts' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[...accounts].sort((a,b)=>Number(b.balance)*Number(b.fx_rate_to_rub||1)-Number(a.balance)*Number(a.fx_rate_to_rub||1)).map((a) => (
            <div key={a.id} className={"card space-y-1 text-xs "+(Number(a.balance)===0?"opacity-50":"")}>
              <div className="flex justify-between">
                <span className="font-semibold">{a.name}</span>
                <span className="badge font-mono">{a.currency}</span>
              </div>
              <p className="font-mono text-base font-bold">
                {Number(a.balance).toLocaleString('ru-RU')} {a.currency}
              </p>
              {a.currency !== 'RUB' && (
                <p className="text-ink-muted font-mono">
                  ≈ {Math.round(Number(a.balance) * Number(a.fx_rate_to_rub)).toLocaleString('ru-RU')} ₽
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {view === 'journal' && (
        <div className="card overflow-x-auto space-y-2">
          <div className="flex justify-between items-center text-xs"><span>Операций: {journalRows.length} из {transactions.length}</span><button className="btn-secondary" onClick={()=>setJournalFilters({})}>Сбросить фильтры</button></div>
          <table className="w-full text-xs border-collapse"><thead><tr className="border-b border-ink">{journalColumns.map(c=><th key={c.key} className="p-2 text-left"><button onClick={()=>setJournalSort({key:c.key,desc:journalSort.key===c.key?!journalSort.desc:false})}>{c.label} {journalSort.key===c.key?(journalSort.desc?'↓':'↑'):'↕'}</button><input className="input min-w-[100px] mt-1" aria-label={'Фильтр '+c.label} placeholder="Фильтр" value={journalFilters[c.key]||''} onChange={e=>setJournalFilters({...journalFilters,[c.key]:e.target.value})}/></th>)}<th>Действия</th></tr></thead>
          <tbody>{journalRows.map(t=><tr key={t.id} className="border-b border-border">{journalColumns.map(c=><td key={c.key} className="p-2">{c.display?c.display(t):c.value(t)||'—'}</td>)}<td className="whitespace-nowrap"><button disabled={saving} className="btn-ghost p-1" title="Редактировать" onClick={()=>{const receipt=receipts.find(r=>r.id===t.receipt_id);if(receipt)setReceiptView(receipt);else openTx(t);}}><Edit2 size={14}/></button><button disabled={saving} className="btn-ghost p-1" title="Удалить" onClick={()=>removeTx(t)}><Trash2 size={14}/></button></td></tr>)}</tbody></table>
          {journalRows.length===0 && <p className="text-ink-muted">Нет операций по выбранным фильтрам.</p>}
        </div>
      )}

      {view === 'receipts' && (
        <div className="space-y-2">
          {receipts.map((r) => (
            <button type="button" key={r.id} className="card w-full flex justify-between text-left text-xs hover:bg-surface-muted" onClick={()=>setReceiptView(r)}>
              <div>
                <p className="font-semibold">{r.store_name}</p>
                <p className="text-ink-muted font-mono">{r.purchased_at.slice(0, 16).replace('T', ' ')}</p>
              </div>
              <p className="font-mono font-bold text-sm">{Number(r.total_amount).toLocaleString('ru-RU')} {r.currency}</p>
            </button>
          ))}
        </div>
      )}

      {view==="analytics"&&<FinanceAnalytics transactions={transactions} accounts={journalAccounts.filter(a=>!a.is_deleted)}/>}
      {view==="salary"&&<SalaryModule/>}
      {txOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={saveSingleTx} className="card w-full max-w-md space-y-3 text-xs">
            <h2 className="text-base font-semibold">{editing?"Редактировать операцию":"Новая финансовая операция"}</h2>
            <label>Дата<input required type="date" className="input" value={txForm.date} onChange={e=>setTxForm({...txForm,date:e.target.value})}/></label>
            <label>Категория<input className="input" list="tx-categories" value={txForm.category} onChange={e=>setTxForm({...txForm,category:e.target.value})}/><datalist id="tx-categories">{Array.from(new Set(transactions.map(t=>t.category).filter(Boolean))).sort().map(c=><option key={c} value={c||""}/>)}</datalist></label>
            <select className="input" value={txForm.tx_type} onChange={(e) => setTxForm({ ...txForm, tx_type: e.target.value as typeof txForm.tx_type })}>
              <option value="expense">Расход</option>
              <option value="income">Доход</option>
              <option value="transfer">Перевод между счетами</option>
              <option value="currency_exchange">Обмен валют</option>
            </select>
            <input className="input" required placeholder="Название операции" value={txForm.title} onChange={(e) => setTxForm({ ...txForm, title: e.target.value })} />
            <input type="number" step="0.01" required className="input" placeholder="Сумма" value={txForm.amount} onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })} />
            {txForm.tx_type==="currency_exchange"&&<label>Сумма зачисления<input type="number" min="0.01" step="0.01" required className="input" value={txForm.target_amount} onChange={e=>setTxForm({...txForm,target_amount:e.target.value})}/></label>}
            {txForm.tx_type !== 'income' && (
              <select className="input" value={txForm.from_account_id} onChange={(e) => setTxForm({ ...txForm, from_account_id: e.target.value })}>
                <option value="">Счет списания</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
              </select>
            )}
            {txForm.tx_type !== 'expense' && (
              <select className="input" value={txForm.to_account_id} onChange={(e) => setTxForm({ ...txForm, to_account_id: e.target.value })}>
                <option value="">Счет зачисления</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
              </select>
            )}
            <div className="flex justify-end gap-2">
              {txError&&<p role="alert" className="text-red-700">{txError}</p>}
              <button type="button" disabled={saving} className="btn-secondary" onClick={() => setTxOpen(false)}>Отмена</button>
              <button type="submit" disabled={saving} className="btn-primary">Сохранить</button>
            </div>
          </form>
        </div>
      )}

      {receiptView&&<div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"><section className="card max-w-2xl w-full max-h-[90vh] overflow-y-auto space-y-4" role="dialog" aria-modal="true"><div className="flex justify-between"><h2>{receiptView.store_name}</h2><button className="btn-ghost" onClick={()=>setReceiptView(null)} aria-label="Закрыть">×</button></div><p className="text-xs text-ink-muted">{new Date(receiptView.purchased_at).toLocaleString('ru-RU')} · {accountName(receiptView.account_id)}</p><p className="text-2xl font-bold">{Number(receiptView.total_amount).toLocaleString('ru-RU')} {receiptView.currency}</p>{receiptView.comment&&<p>{receiptView.comment}</p>}<div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr><th>Позиция</th><th>Кол-во</th><th>Цена</th><th>Сумма</th></tr></thead><tbody>{receiptItems.filter(i=>i.receipt_id===receiptView.id).map(i=><tr key={i.id}><td>{i.item_name}</td><td>{i.quantity} {i.unit}</td><td>{i.unit_price}</td><td>{(Number(i.quantity)*Number(i.unit_price)).toLocaleString('ru-RU')}</td></tr>)}</tbody></table></div>{!receiptItems.some(i=>i.receipt_id===receiptView.id)&&<p className="text-xs text-ink-muted">В чеке нет сохранённых позиций.</p>}<div className="flex justify-center gap-2"><button className="btn-secondary" onClick={()=>setReceiptView(null)}>Закрыть</button><button className="btn-primary" onClick={()=>openReceipt(receiptView)}>Редактировать</button></div></section></div>}
      {receiptOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={saveSmartReceipt} className="card w-full max-w-6xl max-h-[90vh] overflow-y-auto space-y-3 text-xs">
            <h2 className="text-base font-semibold">{receiptEdit?"Редактировать чек":"Умный чек (ручной ввод без QR/OCR)"}</h2>
            <div className="grid grid-cols-2 gap-2">
              <input className="input" required placeholder="Магазин" value={storeName} onChange={(e) => setStoreName(e.target.value)} />
              <select className="input" value={receiptAccId} onChange={(e) => setReceiptAccId(e.target.value)}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <label>Дата покупки<input required type="date" className="input" value={receiptDate} onChange={e=>setReceiptDate(e.target.value)}/></label><label>Комментарий<textarea className="input" value={receiptComment} onChange={e=>setReceiptComment(e.target.value)}/></label>{receiptEdit&&<p className="text-ink-muted">Позиции, распределённые по другим модулям, защищены от изменения. Скидки и округления исходного чека сохраняются.</p>}
            <div className="space-y-2">
              {lines.map((line, idx) => (
                <div key={line.id||idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <input className="input sm:col-span-3" required disabled={lockedLine(line)} placeholder="Позиция" value={line.item_name} onChange={e=>setLines(lines.map((l,i)=>i===idx?{...l,item_name:e.target.value}:l))}/>
                  <input type="number" min=".01" step=".01" className="input sm:col-span-2" required disabled={lockedLine(line)} aria-label="Количество" value={line.quantity} onChange={e=>setLines(lines.map((l,i)=>i===idx?{...l,quantity:Number(e.target.value)}:l))}/>
                  <input className="input sm:col-span-2" required disabled={lockedLine(line)} aria-label="Единица" value={line.unit} onChange={e=>setLines(lines.map((l,i)=>i===idx?{...l,unit:e.target.value}:l))}/>
                  <input type="number" min="0" step=".01" className="input sm:col-span-2" required disabled={lockedLine(line)} aria-label="Цена" value={line.unit_price} onChange={e=>setLines(lines.map((l,i)=>i===idx?{...l,unit_price:Number(e.target.value)}:l))}/>
                  <button type="button" className="btn-ghost sm:col-span-1" disabled={lockedLine(line)} aria-label="Удалить позицию" onClick={()=>setLines(lines.filter((_,i)=>i!==idx))}>×</button>
                  <select aria-label="Назначение позиции" className="input sm:col-span-2" disabled={Boolean(receiptEdit)} value={line.target_module} onChange={e=>setLines(lines.map((l,i)=>i===idx?{...l,target_module:e.target.value as SmartLine['target_module']}:l))}><option value="none">Только расход</option><option value="inventory">В инвентарь</option><option value="consumable">В расходники</option><option value="food_stock">В продукты</option>{receiptEdit&&<option value="wishlist">Wish-лист</option>}</select>
                  {!receiptEdit&&line.target_module==='food_stock'&&<div className="sm:col-span-12 grid sm:grid-cols-2 gap-2"><label>Продукт из справочника<select required className="input" value={line.product_id||''} onChange={e=>setLines(old=>old.map((l,i)=>i===idx?{...l,product_id:e.target.value}:l))}><option value="">Выберите продукт</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Общий вес, г<input required type="number" min=".01" step=".01" className="input" value={line.stock_grams??''} onChange={e=>setLines(old=>old.map((l,i)=>i===idx?{...l,stock_grams:e.target.value}:l))}/></label></div>}
                </div>
              ))}
              <button type="button" className="btn-secondary text-xs" onClick={() => setLines([...lines, { item_name: '', quantity: 1, unit: 'шт', unit_price: 0, target_module: 'none' }])}>
                + Добавить позицию
              </button>
            </div>
            {receiptError&&<p className="text-red-700" role="alert">{receiptError}</p>}
            <div className="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-border">
              <span className="font-mono font-bold">
                Итого: {(receiptEdit?Number(receiptEdit.total_amount)+lines.reduce((a,l)=>a+l.quantity*l.unit_price,0)-receiptItems.filter(i=>i.receipt_id===receiptEdit.id).reduce((a,l)=>a+Number(l.quantity)*Number(l.unit_price),0):receiptTotal).toLocaleString('ru-RU')} {accounts.find(a=>a.id===receiptAccId)?.currency||'RUB'}
              </span>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary" onClick={() => setReceiptOpen(false)}>Отмена</button>
                <button type="submit" disabled={saving} className="btn-primary">{receiptEdit?"Сохранить":"Провести чек"}</button>
              </div>
            </div>
          </form>
        </div>
      )}
    </Layout>
  );
};
