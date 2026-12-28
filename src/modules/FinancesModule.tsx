import './financeTables.css';
import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Receipt as ReceiptIcon, Edit2, Trash2 } from 'lucide-react';
import { SalaryModule } from './SalaryModule';
import { FinanceAnalytics } from './FinanceAnalytics';
import BudgetModule from './BudgetModule';
import { SearchSelect } from '../components/SearchSelect';
import { categoryKey, operationCategories, operationCategoryHistory, operationCategoryKey, money, operationTitle, parseDecimal, receiptLineCents, roundDecimal, transactionEffect } from '../lib/financeOperations';
import { Layout } from '../components/Layout';
import { db, upsertLocal, softDeleteLocal } from '../lib/db';
import type { Account, ExpenseCategory, Receipt, ReceiptItem, Transaction } from '../types/models';
import type { ShellProps } from '../types/shell';

interface SmartLine {
  id?:string;
  product_id?:string;
  stock_grams?:string;
  package_size?:string;
  stock_unit?:string;
  item_name: string;
  quantity: number;
  unit: string;
  unit_price: number;
  target_module: ReceiptItem['target_module'];
}

export const FinancesModule: React.FC<{ shell: ShellProps }> = ({ shell }) => {
  const [view, setView] = useState<'accounts' | 'journal' | 'receipts' | 'analytics' | 'salary' | 'budget' | 'categories'>('accounts');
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
  const [accountEdit, setAccountEdit] = useState<Account | null>();
  const [accountForm, setAccountForm] = useState({name:'', currency:'RUB' as Account['currency'], rate:'1', balance:'0', archived:false});
  const [accountError, setAccountError] = useState('');
  const [accountOffset, setAccountOffset] = useState(0);
  const [categoryEdit, setCategoryEdit] = useState<{key:string; name:string; record?:ExpenseCategory} | null>();
  const [categoryName, setCategoryName] = useState('');
  const [categoryError, setCategoryError] = useState('');

  const products=useLiveQuery(()=>db.product_directory.filter(p=>!p.is_deleted).sortBy('name'),[],[]);
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.is_deleted).sortBy('sort_order'), [], []);
  const transactions = useLiveQuery(() => db.transactions.filter((t) => !t.is_deleted).reverse().sortBy('occurred_at'), [], []);
  const savedCategories = useLiveQuery(() => db.expense_categories.filter(c=>!c.is_deleted).toArray(), [], []);
  const receipts = useLiveQuery(() => db.receipts.filter((r) => !r.is_deleted).reverse().sortBy('purchased_at'), [], []);

  const receiptItems=useLiveQuery(()=>db.receipt_items.filter(i=>!i.is_deleted).toArray(),[],[]);
  const projects = useLiveQuery(() => db.projects.toArray(), [], []);
  const journalAccounts = useLiveQuery(() => db.accounts.toArray(), [], []);
  const accountName=(id?:string|null)=>id?(journalAccounts.find(a=>a.id===id)?.name||'Неизвестный счёт'):'';
  const journalColumns:{key:string;label:string;value:(t:Transaction)=>string|number;display?:(t:Transaction)=>string}[]=[
    {key:'date',label:'Дата',value:t=>t.occurred_at,display:t=>new Date(t.occurred_at).toLocaleString('ru-RU')},
    {key:'title',label:'Операция',value:t=>t.title},
    {key:'type',label:'Тип',value:t=>(operationTitle[t.tx_type]||t.tx_type)},
    {key:'category',label:'Категория',value:t=>t.category||''},
    {key:'project',label:'Проект',value:t=>projects.find(p=>p.id===t.project_id)?.name||''},
    {key:'from',label:'Счёт списания',value:t=>accountName(t.from_account_id)},
    {key:'to',label:'Счёт зачисления',value:t=>accountName(t.to_account_id)},
    {key:'amount',label:'Сумма',value:t=>Number(t.amount),display:t=>money(t.amount)},
    {key:'currency',label:'Валюта',value:t=>t.currency}
  ];
  const journalRows=transactions.filter(t=>journalColumns.every(c=>[String(c.value(t)),c.display?.(t)||''].some(v=>v.toLowerCase().includes((journalFilters[c.key]||'').toLowerCase())))).sort((a,b)=>{
    const c=journalColumns.find(c=>c.key===journalSort.key)!;const x=c.value(a),y=c.value(b);return (journalSort.desc?-1:1)*(typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'ru',{numeric:true}));
  });
  const totalRub = accounts.filter(a=>!a.is_archived&&a.name.trim().toLocaleLowerCase('ru-RU')!=='кредитка (сбер)').reduce((acc, a) => acc + Number(a.balance) * Number(a.fx_rate_to_rub || 1), 0);

  const categories = useMemo(() => operationCategories(transactions, savedCategories), [savedCategories, transactions]);
  const categoryHistory = useMemo(() => operationCategoryHistory(transactions, journalAccounts), [transactions, journalAccounts]);
  const operationTypes = Object.keys(operationTitle) as Transaction['tx_type'][];
  const categoryRows = categories.flatMap(c => c.types.length
    ? operationTypes.filter(type => c.types.includes(type)).map(type => ({...c, type: type as Transaction['tx_type'] | null}))
    : [{...c, type:null}]);
  for (const type of operationTypes) {
    if (categoryHistory.totals.has(operationCategoryKey(type))) categoryRows.push({key:'',name:'Без категории',types:[type],type});
  }
  const accountHistory = accountEdit ? transactions.filter(t => t.from_account_id === accountEdit.id || t.to_account_id === accountEdit.id) : [];
  const accountHasHistory = accountHistory.length > 0 || (accountEdit ? receipts.some(r => r.account_id === accountEdit.id) : false);


  // A credit card can be excluded from accumulated savings without being unusable.
  const transactionAccounts = (selectedId: string) => accounts.filter(a =>
    !a.is_archived || a.id === selectedId || a.name.trim().toLocaleLowerCase('ru-RU') === 'кредитка (сбер)');
  // Одиночная операция
  const [txForm, setTxForm] = useState({
    title: '',
    tx_type: 'expense' as Transaction['tx_type'],
    amount: '',
    from_account_id: '',
    to_account_id: '',
    category: '',
    date: '',
    target_amount: '',
    project_id: '',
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
    setTxForm({title:t?.title||'',tx_type:t?.tx_type||'expense',amount:t?String(t.amount):'',from_account_id:t?.from_account_id||'',to_account_id:t?.to_account_id||'',category:t?.category||'',project_id:t?.project_id||'',date:dateInput(t?new Date(t.occurred_at):new Date()),target_amount:t?.target_amount==null?'':String(Math.abs(t.target_amount))});
    setTxOpen(true);
  }
  // Reverse old effects, then apply the new effects using a single local transaction.
  function effects(t:Pick<Transaction,'tx_type'|'amount'|'target_amount'|'from_account_id'|'to_account_id'>,sign:number,deltas:Map<string,number>){
    for (const id of new Set([t.from_account_id, t.to_account_id])) {
      if (id) deltas.set(id, (deltas.get(id) || 0) + sign * transactionEffect(t, id));
    }
  }
  async function applyDeltas(deltas:Map<string,number>){
    for(const [id,delta] of deltas){
      if(Math.abs(delta)<0.000001)continue;
      const account=await db.accounts.get(id);
      if(!account||account.is_deleted)throw Error('Связанный счёт недоступен. Баланс не изменён.');
      const balance=roundDecimal(Number(account.balance)+delta,5);
      if(!Number.isSafeInteger(Math.round(balance*1e5)))throw Error('Новый баланс выходит за пределы точности.');
      await upsertLocal('accounts',{...account,balance});
    }
  }
  async function saveSingleTx(e:React.FormEvent){
    e.preventDefault();if(saving)return;
    const type=txForm.tx_type, amount=parseDecimal(txForm.amount,5), target=parseDecimal(txForm.target_amount,5);
    const from=type==='income'?null:txForm.from_account_id||null;
    const to=type==='expense'||type==='adjustment'?null:txForm.to_account_id||null;
    if(!txForm.title.trim()||!Number.isFinite(amount)||amount===0||!txForm.date||
        (type!=='income'&&!from)||((type==='income'||type==='transfer'||type==='currency_exchange')&&!to)||
        (from&&from===to)||(type==='currency_exchange'&&(!Number.isFinite(target)||target<=0))){
      setTxError('Проверьте дату, счета и ненулевую сумму (до 5 знаков после запятой).');return;
    }
    setSaving(true);setTxError('');
    try{
      await db.transaction('rw',db.transactions,db.accounts,db.projects,db.sync_queue,async()=>{
        const old=editing?await db.transactions.get(editing.id):undefined;
        if(editing&&(!old||old.is_deleted))throw Error('Операция уже удалена.');
        if(old?.receipt_id)throw Error('Операция связана с чеком. Изменение пока недоступно.');
        const fromAcc=from?await db.accounts.get(from):undefined,toAcc=to?await db.accounts.get(to):undefined;
        if((from&&(!fromAcc||fromAcc.is_deleted))||(to&&(!toAcc||toAcc.is_deleted)))throw Error('Счёт не найден.');
        if(fromAcc&&toAcc&&fromAcc.currency!==toAcc.currency&&type!=='currency_exchange')throw Error('Для разных валют выберите обмен валют.');
        if(fromAcc&&toAcc&&fromAcc.currency===toAcc.currency&&type==='currency_exchange')throw Error('Для одной валюты выберите перевод между счетами.');
        const date=old?new Date(old.occurred_at):new Date();
        const [y,m,d]=txForm.date.split('-').map(Number);date.setFullYear(y,m-1,d);
        const projectId=txForm.project_id||null;
        if(projectId&&projectId!==old?.project_id){
          const project=await db.projects.get(projectId);
          if(!project||project.is_deleted||project.entity_kind!=='project')throw Error('Проект больше недоступен.');
        }
        const selectedCategory = categories.find(c=>c.key === categoryKey(txForm.category));
        const next={...(old||{}),title:txForm.title.trim(),occurred_at:date.toISOString(),tx_type:type,amount,currency:fromAcc?.currency||toAcc?.currency||'RUB',from_account_id:from,to_account_id:to,project_id:projectId,category:selectedCategory?.name||txForm.category.trim()||null,target_amount:type==='currency_exchange'?Math.sign(amount)*target:null};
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

  function openAccount(account?:Account){
    setAccountForm({name:account?.name||'',currency:account?.currency||'RUB',rate:String(account?.fx_rate_to_rub ?? 1),balance:String(account?.balance ?? 0),archived:account?.is_archived??false});
    setAccountError('');setAccountOffset(0);setAccountEdit(account??null);
  }
  async function saveAccount(e:React.FormEvent){
    e.preventDefault();if(saving)return;
    const name=accountForm.name.trim(), rate=accountForm.currency==='RUB'?1:parseDecimal(accountForm.rate,6);
    const balance=parseDecimal(accountForm.balance,5);
    if(!name||!Number.isFinite(rate)||rate<=0||rate>=1e6||(!accountEdit&&!Number.isFinite(balance))){
      setAccountError('Введите название, положительный курс и корректный начальный баланс.');return;
    }
    setSaving(true);setAccountError('');
    try{
      await db.transaction('rw',db.accounts,db.transactions,db.receipts,db.sync_queue,async()=>{
        const old=accountEdit?await db.accounts.get(accountEdit.id):undefined;
        if(accountEdit&&(!old||old.is_deleted))throw Error('Счёт не найден.');
        if(old&&old.currency!==accountForm.currency){
          const [debit,credit,receipts]=await Promise.all([
            db.transactions.where('from_account_id').equals(old.id).filter(t=>!t.is_deleted).first(),
            db.transactions.where('to_account_id').equals(old.id).filter(t=>!t.is_deleted).first(),
            db.receipts.where('account_id').equals(old.id).filter(t=>!t.is_deleted).first(),
          ]);
          if(debit||credit||receipts||Number(old.balance)!==0)throw Error('Валюту счёта с балансом или историей менять нельзя.');
        }
        const duplicate=await db.accounts.filter(a=>!a.is_deleted&&a.id!==old?.id&&categoryKey(a.name)===categoryKey(name)&&a.currency===accountForm.currency).first();
        if(duplicate)throw Error('Счёт с таким названием и валютой уже есть.');
        const next=await upsertLocal<Account>('accounts',{...(old||{}),name,currency:accountForm.currency,fx_rate_to_rub:rate,balance:old?.balance??balance,
          sort_order:old?.sort_order??Math.max(0,...accounts.map(a=>a.sort_order))+1,is_archived:accountForm.archived});
        if(!old&&balance!==0)await upsertLocal<Transaction>('transactions',{occurred_at:new Date().toISOString(),title:'Начальный баланс',tx_type:'adjustment',amount:balance,currency:next.currency,from_account_id:next.id});
      });
      setAccountEdit(undefined);
    }catch(err){setAccountError(err instanceof Error?err.message:'Счёт не сохранён');}finally{setSaving(false);}
  }
  function openCategory(category?:{key:string;name:string;record?:ExpenseCategory}){
    setCategoryEdit(category||{key:'',name:''});setCategoryName(category?.name||'');setCategoryError('');
  }
  async function saveCategory(e:React.FormEvent){
    e.preventDefault();if(!categoryEdit||saving)return;
    const name=categoryName.trim(),key=categoryKey(name);
    if(!name||name.length>120){setCategoryError('Введите название длиной до 120 символов.');return;}
    if(categories.some(c=>c.key===key&&c.key!==categoryEdit.key)){setCategoryError('Категория с таким названием уже есть.');return;}
    setSaving(true);setCategoryError('');
    try{
      await db.transaction('rw',db.expense_categories,db.transactions,db.sync_queue,async()=>{
        const existing=categoryEdit.record ? await db.expense_categories.get(categoryEdit.record.id):undefined;
        if(categoryEdit.record&&(!existing||existing.is_deleted))throw Error('Категория не найдена.');
        const duplicate=await db.expense_categories.filter(c=>!c.is_deleted&&c.id!==existing?.id&&categoryKey(c.name)===key).first();
        if(duplicate)throw Error('Категория с таким названием уже есть.');
        await upsertLocal<ExpenseCategory>('expense_categories',{...(existing||{}),name});
        if(categoryEdit.key&&categoryEdit.name!==name){
          const matching=await db.transactions.filter(t=>!t.is_deleted&&categoryKey(t.category)===categoryEdit.key).toArray();
          for(const t of matching) await upsertLocal<Transaction>('transactions',{...t,category:name});
        }
      });
      setCategoryEdit(undefined);
    } catch(err){setCategoryError(err instanceof Error?err.message:'Категория не сохранена');}finally{setSaving(false);}
  }

  function openReceipt(r?:Receipt){
    setReceiptEdit(r||null);setReceiptView(null);setReceiptError('');
    setStoreName(r?.store_name||'');setReceiptAccId(r?.account_id||accounts.find(a=>!a.is_archived)?.id||'');setReceiptDate(dateInput(r?new Date(r.purchased_at):new Date()));setReceiptComment(r?.comment||'');
    setLines(r?receiptItems.filter(i=>i.receipt_id===r.id).map(i=>({id:i.id,item_name:i.item_name,quantity:Number(i.quantity),unit:i.unit,unit_price:Number(i.unit_price),target_module:i.target_module})): [{item_name:'',quantity:1,unit:'шт',unit_price:0,target_module:'none'}]);
    setReceiptOpen(true);
  }
  function receiptStock(line:SmartLine){
    if(line.target_module==='food_stock')return {quantity:Number(line.stock_grams),unit:'г'};
    if(line.target_module==='consumable'||line.target_module==='inventory'){
      if(!line.package_size?.trim())return {quantity:line.quantity,unit:line.unit.trim()};
      return {quantity:roundDecimal(line.quantity*parseDecimal(line.package_size,2),2),unit:line.stock_unit?.trim()||''};
    }
    return null;
  }
  const linesSubtotal=(items:ReadonlyArray<{quantity:number;unit_price:number}>)=>
    items.reduce((sum,l)=>sum+receiptLineCents(l.quantity,l.unit_price),0)/100;
  function lockedLine(line:SmartLine){return Boolean(receiptEdit&&line.id&&receiptItems.find(i=>i.id===line.id&&(i.target_module!=='none'||i.product_id||i.inventory_item_id||i.wishlist_item_id)));}
  const receiptTotal=lines.length?linesSubtotal(lines):Number(receiptEdit?.total_amount||0);
  async function saveSmartReceipt(e:React.FormEvent){
    e.preventDefault();if(saving)return;
    if(!storeName.trim()||!receiptAccId||!receiptDate||(!receiptEdit&&!lines.length)||lines.some(l=>!l.item_name.trim()||!l.unit.trim()||!Number.isFinite(l.quantity)||l.quantity<=0||!Number.isFinite(l.unit_price)||l.unit_price<0||l.unit_price>=1e10||l.quantity>=1e7)){setReceiptError('Проверьте магазин, счёт, дату и все позиции.');return;}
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
      const oldLinesTotal=linesSubtotal(existing);
      const total=old?roundDecimal(Number(old.total_amount)+linesSubtotal(lines)-oldLinesTotal,2):receiptTotal;
      if(!Number.isFinite(total)||total<0||total>=1e10)throw Error('Итоговая сумма выходит за допустимый диапазон.');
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
        const stock=previous ? null : receiptStock(line);
        if(!old&&(line.target_module==='inventory'||line.target_module==='consumable')){
          if(!stock||!stock.unit||!Number.isFinite(stock.quantity)||stock.quantity<=0||stock.quantity>=1e8)
            throw Error('Проверьте количество и единицу запаса: '+line.item_name);
          const inventory=await upsertLocal('inventory_items',{name:line.item_name.trim(),quantity:stock.quantity,unit:stock.unit,purchase_price:receiptLineCents(line.quantity,line.unit_price)/100,purchase_date:receiptDate,status:'in_use',is_consumable:line.target_module==='consumable',min_stock_threshold:line.target_module==='consumable'?1:0,receipt_id:receipt.id,tags:[]});inventoryId=inventory.id;
        }
        let productId=previous?.product_id||null;
        if(!old&&line.target_module==='food_stock'){
          const grams=stock?.quantity??0;
          if(!Number.isFinite(grams)||grams<=0)throw Error('Укажите общий вес продукта в граммах: '+line.item_name);
          const product=await db.product_directory.get(line.product_id||'');
          if(!product||product.is_deleted)throw Error('Выберите продукт из справочника: '+line.item_name);
          productId=product.id;
          await upsertLocal('food_stock',{product_id:product.id,quantity:grams,unit:'г',purchased_date:receiptDate,receipt_id:receipt.id,min_threshold:0,status:'in_stock'});
        }
        await upsertLocal('receipt_items',{...(previous||{}),product_id:productId,receipt_id:receipt.id,item_name:line.item_name.trim(),quantity:line.quantity,unit:line.unit,unit_price:line.unit_price,target_module:line.target_module,inventory_item_id:inventoryId,...(stock?{stock_quantity:stock.quantity,stock_unit:stock.unit}:{})});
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
        <button className={view==="budget"?"btn-primary w-full":"btn-secondary w-full"} onClick={()=>setView("budget")}>Бюджет</button>
        <button className={view==="categories"?"btn-primary w-full":"btn-secondary w-full"} onClick={()=>setView("categories")}>Категории операций</button>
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
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">Счета</h2>
            <button type="button" className="btn-primary" onClick={()=>openAccount()}><Plus size={16}/> Добавить счёт</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[...accounts].sort((a,b)=>Number(a.is_archived)-Number(b.is_archived)||Number(b.balance)*Number(b.fx_rate_to_rub||1)-Number(a.balance)*Number(a.fx_rate_to_rub||1)).map(a=>(
              <button type="button" key={a.id} className={'card min-w-0 space-y-1 text-left text-xs hover:bg-surface-muted '+(a.is_archived?'opacity-60':'')} onClick={()=>openAccount(a)}>
                <div className="flex justify-between gap-2">
                  <span className="font-semibold break-words min-w-0">{a.name}</span>
                  <span className="badge font-mono">{a.currency}</span>
                </div>
                <p className="font-mono text-base font-bold">{money(a.balance)} {a.currency}</p>
                {a.currency!=='RUB'&&<p className="text-ink-muted font-mono">≈ {money(a.balance*a.fx_rate_to_rub,2)} ₽</p>}
                {a.is_archived&&<p className="text-ink-muted">Архив</p>}
              </button>
            ))}
            {!accounts.length&&<p className="text-sm text-ink-muted">Счетов пока нет.</p>}
          </div>
        </section>
      )}

      {view === 'categories' && (
        <section className="card space-y-3">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <h2 className="font-semibold">Категории операций</h2>
            <button type="button" className="btn-primary" onClick={()=>openCategory()}><Plus size={16}/> Добавить категорию</button>
          </div>
          <p className="text-xs text-ink-muted">Среднее, минимум и максимум рассчитаны за шесть месяцев, включая текущий и месяцы без операций. Суммы разделены по типам операций и пересчитаны в рубли по курсам счетов; переводы и обмен валют показаны по сумме списания.</p>
          {categoryHistory.unavailableRate>0&&<p className="text-xs text-ink-muted">Не включено операций без курса: {categoryHistory.unavailableRate}.</p>}
          <div className="overflow-x-auto">
            <table className="finance-compact-table finance-column-lines w-full text-xs whitespace-nowrap">
              <thead><tr className="border-b border-ink">
                {['Название','Тип','Среднее в месяц','Минимум','Максимум',...categoryHistory.months.map(m=>m.label)].map(h=><th key={h} scope="col" className="px-3 py-2 text-right first:text-left">{h}</th>)}
              </tr></thead>
              <tbody>
                {categoryRows.map(c=>{
                  const values=(c.type ? categoryHistory.totals.get(operationCategoryKey(c.type,c.key)) : undefined)||[0,0,0,0,0,0];
                  const stats=[values.reduce((a,b)=>a+b,0)/values.length,Math.min(...values),Math.max(...values),...values];
                  return <tr key={c.type ? operationCategoryKey(c.type,c.key) : 'unused:'+c.key} className="border-b border-border">
                    <th scope="row" className="px-3 py-2 text-left">{c.key?<button type="button" className="btn-ghost finance-row-action font-semibold" onClick={()=>openCategory(c)}>{c.name}</button>:c.name}</th>
                    <td className="px-3 py-2 text-left">{c.type ? operationTitle[c.type] : '—'}</td>
                    {stats.map((v,i)=><td key={i} className="px-3 py-2 text-right font-mono">{money(v,2)} ₽</td>)}
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
          {!categoryRows.length&&<p className="text-sm text-ink-muted">Категорий пока нет.</p>}
        </section>
      )}

      {view === 'journal' && (
        <div className="card min-w-0 space-y-2">
          <div className="flex flex-wrap gap-2 justify-between items-center text-xs"><span>Операций: {journalRows.length} из {transactions.length}</span><button className="btn-secondary" onClick={()=>setJournalFilters({})}>Сбросить фильтры</button></div>
          <div className="max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Таблица журнала операций"><table className="finance-compact-table finance-column-lines finance-journal w-full text-xs border-collapse"><thead><tr className="border-b border-ink">{journalColumns.map(c=><th scope="col" key={c.key} className="p-2 text-left"><button className="finance-journal-heading" onClick={()=>setJournalSort({key:c.key,desc:journalSort.key===c.key?!journalSort.desc:false})}>{c.label} {journalSort.key===c.key?(journalSort.desc?'↓':'↑'):'↕'}</button><input className="input min-w-[100px] mt-1" aria-label={'Фильтр '+c.label} placeholder="Фильтр" value={journalFilters[c.key]||''} onChange={e=>setJournalFilters({...journalFilters,[c.key]:e.target.value})}/></th>)}<th scope="col" className="finance-journal-heading text-left">Действия</th></tr></thead>
          <tbody>{journalRows.map(t=><tr key={t.id} className="border-b border-border">{journalColumns.map(c=><td key={c.key} className="p-2">{c.key==='type' && (t.tx_type==='income'||t.tx_type==='expense') ? <span className={'finance-type-chip finance-type-'+t.tx_type}>{c.value(t)}</span> : c.key==='title' ? <strong>{c.value(t)||'—'}</strong> : c.display?c.display(t):c.value(t)||'—'}</td>)}<td className="whitespace-nowrap"><button disabled={saving} className="btn-ghost p-1" title="Редактировать" onClick={()=>{const receipt=receipts.find(r=>r.id===t.receipt_id);if(receipt)setReceiptView(receipt);else openTx(t);}}><Edit2 size={14}/></button><button disabled={saving} className="btn-ghost p-1" title="Удалить" onClick={()=>removeTx(t)}><Trash2 size={14}/></button></td></tr>)}</tbody></table></div>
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
      {view==="budget"&&<BudgetModule localOnly={shell.localOnly}/>}
      {accountEdit!==undefined&&(
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-2 sm:p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="account-title" className="card w-full max-w-6xl max-h-[92dvh] overflow-y-auto space-y-5">
            <div className="flex justify-between items-center gap-2">
              <h2 id="account-title" className="text-xl font-semibold break-words min-w-0">{accountEdit?accountEdit.name:'Новый счёт'}</h2>
              <button type="button" disabled={saving} className="btn-ghost" aria-label="Закрыть счёт" onClick={()=>setAccountEdit(undefined)}>×</button>
            </div>
            <form onSubmit={saveAccount} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="text-xs">Название<input className="input w-full" required maxLength={120} value={accountForm.name} onChange={e=>setAccountForm({...accountForm,name:e.target.value})}/></label>
                <label className="text-xs">Валюта<select className="input w-full" disabled={accountHasHistory||Number(accountEdit?.balance||0)!==0} value={accountForm.currency} onChange={e=>setAccountForm({...accountForm,currency:e.target.value as Account['currency']})}>{['RUB','USD','EUR','KZT'].map(c=><option key={c}>{c}</option>)}</select></label>
                <label className="text-xs">Курс к рублю<input className="input w-full" inputMode="decimal" disabled={accountForm.currency==='RUB'} value={accountForm.currency==='RUB'?'1':accountForm.rate} onChange={e=>setAccountForm({...accountForm,rate:e.target.value})}/></label>
                {!accountEdit&&<label className="text-xs">Начальный баланс<input className="input w-full" inputMode="decimal" value={accountForm.balance} onChange={e=>setAccountForm({...accountForm,balance:e.target.value})}/></label>}
                {accountEdit&&<div className="text-xs">Текущий баланс<p className="font-mono text-lg font-bold">{money(accounts.find(a=>a.id===accountEdit.id)?.balance??accountEdit.balance)} {accountEdit.currency}</p></div>}
              </div>
              {accountEdit&&<label className="inline-flex gap-2 items-center text-sm"><input type="checkbox" checked={accountForm.archived} onChange={e=>setAccountForm({...accountForm,archived:e.target.checked})}/> Архивировать счёт</label>}
              {accountError&&<p role="alert" className="text-red-700">{accountError}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="submit" className="btn-primary" disabled={saving}>Сохранить счёт</button>
                {accountEdit&&<button type="button" className="btn-secondary" onClick={()=>{openTx();setTxForm(f=>({...f,tx_type:'adjustment',from_account_id:accountEdit.id}));}}>Скорректировать баланс операцией</button>}
              </div>
            </form>
            {accountEdit&&<div className="space-y-2 border-t border-border pt-4">
              <h3 className="font-semibold">Операции по счёту ({accountHistory.length})</h3>
              <div className="overflow-x-auto"><table className="w-full text-xs">
                <thead><tr className="border-b border-ink text-left">{['Дата','Операция','Тип','Категория','Изменение баланса'].map(h=><th className="px-2 py-2 whitespace-nowrap" scope="col" key={h}>{h}</th>)}</tr></thead>
                <tbody>{accountHistory.slice(accountOffset,accountOffset+50).map(t=>{
                  const delta=transactionEffect(t,accountEdit.id);
                  return <tr key={t.id} className="border-b border-border">
                    <td className="px-2 py-2 whitespace-nowrap">{new Date(t.occurred_at).toLocaleDateString('ru-RU')}</td>
                    <td className="px-2 py-2">{t.title}</td>
                    <td className="px-2 py-2">{operationTitle[t.tx_type]||t.tx_type}</td>
                    <td className="px-2 py-2">{t.category||'—'}</td>
                    <td className="px-2 py-2 whitespace-nowrap font-mono">{delta>0?'+':''}{money(delta)} {accountEdit.currency}</td>
                  </tr>;
                })}</tbody>
              </table></div>
              {!accountHistory.length&&<p className="text-sm text-ink-muted">По этому счёту пока нет операций.</p>}
              {accountHistory.length>50&&<div className="flex items-center gap-2 text-xs">
                <button type="button" className="btn-secondary" disabled={accountOffset===0} onClick={()=>setAccountOffset(Math.max(0,accountOffset-50))}>Назад</button>
                <span>{accountOffset+1}–{Math.min(accountOffset+50,accountHistory.length)} из {accountHistory.length}</span>
                <button type="button" className="btn-secondary" disabled={accountOffset+50>=accountHistory.length} onClick={()=>setAccountOffset(accountOffset+50)}>Далее</button>
              </div>}
            </div>}
          </section>
        </div>
      )}

      {categoryEdit&&(
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form role="dialog" aria-modal="true" aria-labelledby="category-title" onSubmit={saveCategory} className="card w-full max-w-md space-y-3">
            <h2 id="category-title" className="text-lg font-semibold">{categoryEdit.key?'Редактировать категорию':'Новая категория'}</h2>
            <label className="text-xs">Название<input className="input w-full" required maxLength={120} value={categoryName} onChange={e=>setCategoryName(e.target.value)}/></label>
            {categoryEdit.key&&<p className="text-xs text-ink-muted">Новое название появится во всех прошлых операциях этой категории.</p>}
            {categoryError&&<p role="alert" className="text-red-700">{categoryError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={saving} className="btn-secondary" onClick={()=>setCategoryEdit(undefined)}>Отмена</button>
              <button type="submit" disabled={saving} className="btn-primary">Сохранить категорию</button>
            </div>
          </form>
        </div>
      )}

      {txOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-2 sm:p-4">
          <form role="dialog" aria-modal="true" aria-labelledby="transaction-title" onSubmit={saveSingleTx} className="card w-full max-w-lg max-h-[94dvh] overflow-y-auto space-y-4 text-xs">
            <h2 id="transaction-title" className="text-base font-semibold">{editing?"Редактировать операцию":"Новая операция"}</h2>
            <label className="block">Дата<input required type="date" className="input w-full" value={txForm.date} onChange={e=>setTxForm({...txForm,date:e.target.value})}/></label>
            <label className="block">
              <span className="sr-only">Название операции</span>
              <input className="w-full bg-transparent border-0 p-1 text-xl sm:text-2xl font-semibold uppercase focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" required placeholder="Название операции" value={txForm.title} onChange={e=>setTxForm({...txForm,title:e.target.value})}/>
            </label>
            <div><p className="mb-1">Категория</p><SearchSelect placeholder="Без категории" value={txForm.category} options={[
              ...categories.map(c=>({id:c.name,name:c.name})),
              ...(txForm.category&&!categories.some(c=>c.name===txForm.category)?[{id:txForm.category,name:txForm.category}]:[]),
            ]} onChange={category=>setTxForm({...txForm,category})}/></div>
            <label className="block">Проект<select className="input w-full" value={txForm.project_id} onChange={e=>setTxForm({...txForm,project_id:e.target.value})}>
              <option value="">Без проекта</option>
              {projects.filter(p=>(!p.is_deleted&&p.entity_kind==='project')||p.id===txForm.project_id).map(p=><option key={p.id} value={p.id}>{p.name}{p.is_deleted?' (удалён)':''}</option>)}
              {txForm.project_id&&!projects.some(p=>p.id===txForm.project_id)&&<option value={txForm.project_id}>Текущий проект недоступен</option>}
            </select></label>
            <label className="block">Тип операции<select className="input w-full" value={txForm.tx_type} onChange={e=>setTxForm({...txForm,tx_type:e.target.value as Transaction['tx_type']})}>
              {Object.entries(operationTitle).map(([type,title])=><option key={type} value={type}>{title}</option>)}
            </select></label>
            {txForm.tx_type!=='income'&&(
              <label className="block">{txForm.tx_type==='adjustment'?'Счёт':'Счёт списания'}<select required className="input w-full" value={txForm.from_account_id} onChange={e=>setTxForm({...txForm,from_account_id:e.target.value})}>
                <option value="">Выберите счёт</option>
                {transactionAccounts(txForm.from_account_id).map(a=><option key={a.id} value={a.id}>{a.name} ({a.currency}){a.is_archived?' · Архив':''}</option>)}
              </select></label>
            )}
            {txForm.tx_type!=='expense'&&txForm.tx_type!=='adjustment'&&(
              <label className="block">Счёт зачисления<select required className="input w-full" value={txForm.to_account_id} onChange={e=>setTxForm({...txForm,to_account_id:e.target.value})}>
                <option value="">Выберите счёт</option>
                {transactionAccounts(txForm.to_account_id).map(a=><option key={a.id} value={a.id}>{a.name} ({a.currency}){a.is_archived?' · Архив':''}</option>)}
              </select></label>
            )}
            {txForm.tx_type==='currency_exchange'&&<label className="block">Сумма в валюте зачисления (без знака)<input required inputMode="decimal" className="input w-full" value={txForm.target_amount} onChange={e=>setTxForm({...txForm,target_amount:e.target.value})}/></label>}
            <label className="block">Сумма
              <input required inputMode="decimal" className="w-full bg-transparent border-0 text-4xl sm:text-5xl font-mono font-bold p-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" placeholder="0,00000" value={txForm.amount} onChange={e=>setTxForm({...txForm,amount:e.target.value})}/>
            </label>
            <p className="text-ink-muted">{txForm.tx_type==='adjustment'?'Плюс пополняет счёт, минус уменьшает баланс. Операция не входит в доходы или расходы.':'Отрицательная сумма меняет направление операции. Можно ввести до 5 знаков после запятой.'}</p>
            {txError&&<p role="alert" className="text-red-700">{txError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={saving} className="btn-secondary" onClick={()=>setTxOpen(false)}>Отмена</button>
              <button type="submit" disabled={saving} className="btn-primary">Сохранить</button>
            </div>
          </form>
        </div>
      )}

      {receiptView&&<div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"><section className="card max-w-2xl w-full max-h-[90vh] overflow-y-auto space-y-4" role="dialog" aria-modal="true"><div className="flex justify-between"><h2>{receiptView.store_name}</h2><button className="btn-ghost" onClick={()=>setReceiptView(null)} aria-label="Закрыть">×</button></div><p className="text-xs text-ink-muted">{new Date(receiptView.purchased_at).toLocaleString('ru-RU')} · {accountName(receiptView.account_id)}</p><p className="text-2xl font-bold">{Number(receiptView.total_amount).toLocaleString('ru-RU')} {receiptView.currency}</p>{receiptView.comment&&<p>{receiptView.comment}</p>}<div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr><th>Позиция</th><th>Кол-во</th><th>Цена</th><th>Сумма</th></tr></thead><tbody>{receiptItems.filter(i=>i.receipt_id===receiptView.id).map(i=><tr key={i.id}><td>{i.item_name}</td><td>{i.quantity} {i.unit}{i.stock_quantity&&i.stock_unit?<small className="block text-ink-muted">В запас: {money(i.stock_quantity,3)} {i.stock_unit}</small>:null}</td><td>{money(i.unit_price,8)}</td><td>{money(receiptLineCents(i.quantity,i.unit_price)/100,2)}</td></tr>)}</tbody></table></div>{!receiptItems.some(i=>i.receipt_id===receiptView.id)&&<p className="text-xs text-ink-muted">В чеке нет сохранённых позиций.</p>}<div className="flex justify-center gap-2"><button className="btn-secondary" onClick={()=>setReceiptView(null)}>Закрыть</button><button className="btn-primary" onClick={()=>openReceipt(receiptView)}>Редактировать</button></div></section></div>}
      {receiptOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={saveSmartReceipt} className="card w-full max-w-6xl max-h-[90vh] overflow-y-auto space-y-3 text-xs">
            <h2 className="text-base font-semibold">{receiptEdit?"Редактировать чек":"Умный чек (ручной ввод без QR/OCR)"}</h2>
            <div className="grid grid-cols-2 gap-2">
              <input className="input" required placeholder="Магазин" value={storeName} onChange={(e) => setStoreName(e.target.value)} />
              <select className="input" value={receiptAccId} onChange={(e) => setReceiptAccId(e.target.value)}>
                {accounts.filter(a=>!a.is_archived||a.id===receiptAccId).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <label>Дата покупки<input required type="date" className="input" value={receiptDate} onChange={e=>setReceiptDate(e.target.value)}/></label><label>Комментарий<textarea className="input" value={receiptComment} onChange={e=>setReceiptComment(e.target.value)}/></label>{receiptEdit&&<p className="text-ink-muted">Позиции, распределённые по другим модулям, защищены от изменения. Скидки и округления исходного чека сохраняются.</p>}
            <div className="space-y-2">
              {lines.map((line, idx) => (
                <div key={line.id||idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <input className="input sm:col-span-3" required disabled={lockedLine(line)} placeholder="Позиция" value={line.item_name} onChange={e=>setLines(lines.map((l,i)=>i===idx?{...l,item_name:e.target.value}:l))}/>
                  <input type="number" min=".001" step=".001" className="input sm:col-span-2" required disabled={lockedLine(line)} aria-label="Количество по чеку" value={line.quantity} onChange={e=>setLines(lines.map((l,i)=>i===idx?{...l,quantity:Number(e.target.value)}:l))}/>
                  <input className="input sm:col-span-2" required disabled={lockedLine(line)} aria-label="Единица" value={line.unit} onChange={e=>setLines(lines.map((l,i)=>i===idx?{...l,unit:e.target.value}:l))}/>
                  <input type="number" min="0" step=".00000001" className="input sm:col-span-2" required disabled={lockedLine(line)} aria-label="Цена единицы по чеку" value={line.unit_price} onChange={e=>setLines(lines.map((l,i)=>i===idx?{...l,unit_price:Number(e.target.value)}:l))}/>
                  <button type="button" className="btn-ghost sm:col-span-1" disabled={lockedLine(line)} aria-label="Удалить позицию" onClick={()=>setLines(lines.filter((_,i)=>i!==idx))}>×</button>
                  <select aria-label="Назначение позиции" className="input sm:col-span-2" disabled={Boolean(receiptEdit)} value={line.target_module} onChange={e=>setLines(lines.map((l,i)=>i===idx?{...l,target_module:e.target.value as SmartLine['target_module']}:l))}><option value="none">Только расход</option><option value="inventory">В инвентарь</option><option value="consumable">В расходники</option><option value="food_stock">В продукты</option>{receiptEdit&&<option value="wishlist">Wish-лист</option>}</select>
                  {!receiptEdit&&(line.target_module==='inventory'||line.target_module==='consumable')&&(
                    <div className="sm:col-span-12 grid sm:grid-cols-2 gap-2 rounded-xl bg-surface-muted p-2">
                      <label>Количество в одной упаковке<input className="input w-full" inputMode="decimal" placeholder="Например, 300" value={line.package_size||''} onChange={e=>setLines(old=>old.map((l,i)=>i===idx?{...l,package_size:e.target.value}:l))}/></label>
                      <label>Единица запаса<input className="input w-full" required={Boolean(line.package_size?.trim())} placeholder="Например, мл" value={line.stock_unit||''} onChange={e=>setLines(old=>old.map((l,i)=>i===idx?{...l,stock_unit:e.target.value}:l))}/></label>
                      <p className="sm:col-span-2 text-ink-muted">Если заполнено, запас считается по содержимому упаковок. Сумма чека остаётся по цене упаковки.</p>
                    </div>
                  )}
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
                Итого: {(receiptEdit?roundDecimal(Number(receiptEdit.total_amount)+linesSubtotal(lines)-linesSubtotal(receiptItems.filter(i=>i.receipt_id===receiptEdit.id)),2):receiptTotal).toLocaleString('ru-RU')} {accounts.find(a=>a.id===receiptAccId)?.currency||'RUB'}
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
