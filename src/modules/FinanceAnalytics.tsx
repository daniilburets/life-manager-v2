import React, { useState } from 'react';
import type { Account, Transaction } from '../types/models';

const money=(n:number)=>n.toLocaleString('ru-RU',{maximumFractionDigits:0})+' ₽';
const pct=(n:number)=>n.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%';
const day=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const month=(d:Date)=>day(d).slice(0,7);
const sum=(a:number[])=>a.reduce((x,y)=>x+y,0);
type Row={date:string;category:string;amount:number;type:'income'|'expense';title:string};
type Point={label:string;values:number[]};
const colors=['#527b69','#b56d60','#6284ab','#a48a55','#8b78a4','#7895a0'];
function Graph({title,points,labels,line=false}:{title:string;points:Point[];labels:string[];line?:boolean}){
 const w=720,h=240,left=75,right=15,top=15,bottom=40;
 const values=points.flatMap(p=>p.values),lo=Math.min(0,...values),hi=Math.max(1,...values),span=hi-lo;
 const y=(v:number)=>top+(hi-v)/span*(h-top-bottom);
 const step=(w-left-right)/Math.max(1,points.length);
 const x=(i:number)=>left+(i+.5)*step;
 return <section className="card space-y-2"><h3 className="font-semibold">{title}</h3><div className="overflow-x-auto"><svg viewBox={'0 0 '+w+' '+h} className="w-full min-w-[420px]" role="img" aria-label={title}>
 {Array.from({length:5},(_,i)=>lo+span*i/4).map((v,i)=><g key={i}><line x1={left} x2={w-right} y1={y(v)} y2={y(v)} stroke="currentColor" opacity=".13"/><text x={left-8} y={y(v)+4} textAnchor="end" fontSize="10" fill="currentColor">{Math.round(v).toLocaleString('ru-RU')}</text></g>)}
 {line?labels.map((label,j)=><g key={label}><polyline fill="none" stroke={colors[j%colors.length]} strokeWidth="2.5" points={points.map((p,i)=>x(i)+','+y(p.values[j]||0)).join(' ')}/>{points.map((p,i)=><circle key={i} cx={x(i)} cy={y(p.values[j]||0)} r="3" fill={colors[j%colors.length]}><title>{p.label}: {money(p.values[j]||0)}</title></circle>)}</g>):points.map((p,i)=>p.values.map((v,j)=><rect key={i+'-'+j} x={x(i)-step*.36+j*step*.72/labels.length} y={Math.min(y(v),y(0))} width={Math.max(1,step*.66/labels.length)} height={Math.abs(y(v)-y(0))} rx="2" fill={colors[j%colors.length]}><title>{p.label} · {labels[j]}: {money(v)}</title></rect>))}
 {points.map((p,i)=>i%Math.max(1,Math.ceil(points.length/10))===0&&<text key={i} x={x(i)} y={h-16} textAnchor="middle" fontSize="10" fill="currentColor">{p.label}</text>)}
 </svg></div><div className="flex flex-wrap gap-3 text-xs">{labels.map((l,i)=><span key={l}><span style={{color:colors[i%colors.length]}}>● </span>{l}</span>)}</div>{!points.length&&<p className="text-ink-muted">Нет данных.</p>}</section>
}
function Table({headers,rows}:{headers:string[];rows:(string|number)[][]}){
 return <div className="overflow-x-auto"><table className="w-full text-xs border-collapse"><thead><tr className="border-b border-border">{headers.map((h,i)=><th key={i} className="p-2 text-left whitespace-nowrap">{h}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i} className="border-b border-border">{r.map((v,j)=><td key={j} className="p-2 whitespace-nowrap">{v}</td>)}</tr>)}</tbody></table>{!rows.length&&<p className="p-2 text-ink-muted">Нет данных за период.</p>}</div>
}
function Stats({items}:{items:[string,string][]}){return <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">{items.map(([label,value])=><div className="card" key={label}><p className="text-xs text-ink-muted">{label}</p><p className="font-mono font-semibold text-base">{value}</p></div>)}</div>}
export function FinanceAnalytics({transactions,accounts}:{transactions:Transaction[];accounts:Account[]}){
 const now=new Date(),today=day(now);
 const [start,setStart]=useState(day(new Date(now.getFullYear(),now.getMonth(),1)));
 const [end,setEnd]=useState(today);
 const [section,setSection]=useState('Обзор');
 const [account,setAccount]=useState('');
 const [category,setCategory]=useState('');
 const [group,setGroup]=useState('month');
 const [budget,setBudget]=useState('');
 const [reserve,setReserve]=useState('');
 const [minimum,setMinimum]=useState('');
 const [plans,setPlans]=useState<Record<string,string>>({});
 const rates=new Map(accounts.map(a=>[a.id,a]));
 const categories=Array.from(new Set(transactions.filter(t=>t.tx_type==='expense'||t.tx_type==='income').map(t=>t.category||'Без категории'))).sort();
 let skipped=0,converted=0;
 const all:Row[]=transactions.flatMap(t=>{
  if(t.is_deleted||!(t.tx_type==='income'||t.tx_type==='expense'))return [];
  const id=t.tx_type==='income'?t.to_account_id:t.from_account_id;
  if(account&&id!==account)return [];
  const c=t.category||'Без категории'; if(category&&c!==category)return [];
  const dateObj=new Date(t.occurred_at);if(!Number.isFinite(dateObj.getTime()))return [];
  const date=day(dateObj),a=id?rates.get(id):undefined;
  const rate=t.currency==='RUB'?1:a?.currency===t.currency?Number(a.fx_rate_to_rub):NaN;
  const value=Number(t.amount)*rate;
  if(!Number.isFinite(value)||rate<=0){if(date>=start&&date<=end)skipped++;return [];}
  if(t.currency!=='RUB'&&date>=start&&date<=end)converted++;
  return [{date,category:c,amount:value,type:t.tx_type,title:t.title}];
 });
 const valid=start<=end&&Boolean(start&&end);
 const rows=valid?all.filter(r=>r.date>=start&&r.date<=end):[];
 const expenses=rows.filter(r=>r.type==='expense'),incomes=rows.filter(r=>r.type==='income');
 const income=sum(incomes.map(r=>r.amount)),expense=sum(expenses.map(r=>r.amount));
 const days=valid?Math.round((Date.parse(end)-Date.parse(start))/86400000)+1:0;
 const net=income-expense;
 const aggregate=(items:Row[])=>Array.from(new Set(items.map(r=>r.category))).map(c=>{const a=items.filter(r=>r.category===c);return {category:c,amount:sum(a.map(r=>r.amount)),count:a.length};}).sort((a,b)=>b.amount-a.amount);
 const out=aggregate(expenses),inc=aggregate(incomes);
 const key=(r:Row)=>group==='day'?r.date:r.date.slice(0,7);
 const periods=Array.from(new Set(rows.map(key))).sort();
 const totals=periods.map(p=>({label:group==='day'?p.slice(5):p,values:[sum(incomes.filter(r=>key(r)===p).map(r=>r.amount)),sum(expenses.filter(r=>key(r)===p).map(r=>r.amount))]}));
 const months=Array.from(new Set(rows.map(r=>r.date.slice(0,7)))).sort();
 const active=accounts.filter(a=>!a.is_deleted&&!a.is_archived);
 const balances=active.flatMap(a=>{const rate=a.currency==='RUB'?1:Number(a.fx_rate_to_rub);return rate>0&&Number.isFinite(Number(a.balance)*rate)?[{name:a.name,value:Number(a.balance)*rate}]:[];});
 const total=sum(balances.map(a=>a.value));
 const average=days?expense/days*30.4375:0;
 const med=expenses.map(r=>r.amount).sort((a,b)=>a-b),median=med.length?(med[Math.floor((med.length-1)/2)]+med[Math.floor(med.length/2)])/2:0;
 const breakdown=(items:ReturnType<typeof aggregate>,amount:number)=><Table headers={['Категория','Сумма','Доля','Операций','Средняя сумма']} rows={items.map(r=>[r.category,money(r.amount),amount?pct(r.amount/amount*100):'—',r.count,money(r.amount/r.count)])}/>;
 const bars=(items:ReturnType<typeof aggregate>,amount:number)=><div className="space-y-2">{items.map((r,i)=><div key={r.category}><div className="flex justify-between text-xs gap-2"><span>{r.category}</span><span>{money(r.amount)} · {amount?pct(r.amount/amount*100):'—'}</span></div><div className="h-2 bg-surface-muted rounded overflow-hidden"><div className="h-full rounded" style={{width:Math.max(0,Math.min(100,amount?r.amount/amount*100:0))+'%',background:colors[i%colors.length]}}/></div></div>)}</div>;
 const tabs=['Обзор','Расходы','Доходы','Капитал','Бюджет','Устойчивость','Поведение','Отчёт'];
 const changePeriod=(n:number)=>{setEnd(today);setStart(day(new Date(now.getFullYear(),now.getMonth()-n+1,1)));};
 return <div className="space-y-3 text-sm">
 <div className="card space-y-2"><div className="flex flex-wrap gap-1">{tabs.map(t=><button key={t} className={section===t?'btn-primary':'btn-secondary'} onClick={()=>setSection(t)}>{t}</button>)}</div><div className="flex flex-wrap gap-1">{[1,3,6,12].map(n=><button className="btn-secondary" key={n} onClick={()=>changePeriod(n)}>{n===1?'Этот месяц':n+' мес.'}</button>)}<button className="btn-secondary" onClick={()=>{const dates=transactions.map(t=>new Date(t.occurred_at)).filter(d=>Number.isFinite(d.getTime())).map(day).sort();setStart(dates[0]||today);setEnd(today);}}>Всё время</button></div>
 <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 text-xs"><label>С<input className="input" type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>По<input className="input" type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label><label>Счёт<select className="input" value={account} onChange={e=>setAccount(e.target.value)}><option value="">Все счета</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>Категория<select className="input" value={category} onChange={e=>setCategory(e.target.value)}><option value="">Все категории</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label><label>Группировка<select className="input" value={group} onChange={e=>setGroup(e.target.value)}><option value="month">Месяцы</option><option value="day">Дни</option></select></label></div>
 <p className="text-xs text-ink-muted">Только доходы и расходы; переводы и обмен валют исключены. Суммы в рублях.{converted>0?' Валютные операции пересчитаны по текущему курсу счёта, не историческому.':''}{skipped>0?' Не учтено операций без курса: '+skipped+'.':''}</p>{!valid&&<p role="alert">Укажите корректный период.</p>}</div>
 {section==='Обзор'&&<><Stats items={[[ 'Доходы',money(income)],['Расходы',money(expense)],['Денежный поток',money(net)],['Норма сбережений',income?pct(net/income*100):'—'],['Расходы в день',days?money(expense/days):'—'],['Операции',String(rows.length)],['Средний чек',expenses.length?money(expense/expenses.length):'—'],['Текущий баланс всех счетов',money(total)]]}/><Graph title="Доходы и расходы" points={totals} labels={['Доходы','Расходы']}/><Graph title="Накопленный денежный поток за период" line points={totals.map((p,i)=>({label:p.label,values:[sum(totals.slice(0,i+1).map(v=>v.values[0]-v.values[1]))]}))} labels={['Денежный поток']}/><div className="card"><h3 className="font-semibold mb-2">Структура расходов</h3>{bars(out,expense)}</div></>}
 {section==='Расходы'&&<><Stats items={[[ 'Расходы',money(expense)],['Средний чек',expenses.length?money(expense/expenses.length):'—'],['Медианный чек',expenses.length?money(median):'—'],['Максимальный расход',expenses.length?money(Math.max(...med)):'—']]}/><div className="card space-y-3"><h3 className="font-semibold">Структура расходов</h3>{bars(out,expense)}{breakdown(out,expense)}</div><Graph title="Расходы по основным категориям" line points={periods.map(p=>({label:p,values:out.slice(0,5).map(c=>sum(expenses.filter(r=>key(r)===p&&r.category===c.category).map(r=>r.amount)))}))} labels={out.slice(0,5).map(c=>c.category)}/><div className="card"><h3 className="font-semibold">Крупнейшие расходы</h3><Table headers={['Дата','Операция','Категория','Сумма']} rows={[...expenses].sort((a,b)=>b.amount-a.amount).slice(0,15).map(r=>[r.date,r.title,r.category,money(r.amount)])}/></div></>}
 {section==='Доходы'&&<><Stats items={[[ 'Доходы',money(income)],['Средний доход за 30,4 дня',days?money(income/days*30.4375):'—'],['Источники (категории)',String(inc.length)],['Доля крупнейшей категории',income?pct((inc[0]?.amount||0)/income*100):'—']]}/><div className="card space-y-3">{bars(inc,income)}{breakdown(inc,income)}</div><Graph title="Доходы по категориям" line points={periods.map(p=>({label:p,values:inc.slice(0,5).map(c=>sum(incomes.filter(r=>key(r)===p&&r.category===c.category).map(r=>r.amount)))}))} labels={inc.slice(0,5).map(c=>c.category)}/></>}
 {section==='Капитал'&&<><Stats items={[[ 'Текущий баланс',money(total)],['Положительные балансы',money(sum(balances.filter(a=>a.value>0).map(a=>a.value)))],['Отрицательные балансы',money(sum(balances.filter(a=>a.value<0).map(a=>a.value)))],['Активные счета',String(active.length)]]}/><div className="card"><h3 className="font-semibold">Текущие остатки по счетам</h3><Table headers={['Счёт','Баланс в рублях']} rows={balances.sort((a,b)=>b.value-a.value).map(a=>[a.name,money(a.value)])}/><p className="text-xs text-ink-muted">Снимок всех активных счетов, независимо от фильтра периода. Это не чистый капитал: типы активов и долгов не классифицированы. История балансов отсутствует.</p></div></>}
 {section==='Бюджет'&&<div className="card space-y-3"><h3 className="font-semibold">План-факт за выбранный период</h3><p className="text-xs text-ink-muted">Пробный расчёт: планы вводятся вручную и не сохраняются.</p><label>Общий лимит<input className="input" type="number" min="0" value={budget} onChange={e=>setBudget(e.target.value)}/></label><Stats items={[[ 'План',budget?money(Number(budget)):'—'],['Факт',money(expense)],['Остаток',budget?money(Number(budget)-expense):'—'],['Исполнение',Number(budget)>0?pct(expense/Number(budget)*100):'—']]}/><div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr><th>Категория</th><th>План</th><th>Факт</th><th>Остаток</th></tr></thead><tbody>{out.map(r=><tr key={r.category} className="border-b border-border"><td className="p-2">{r.category}</td><td><input aria-label={'План '+r.category} className="input" type="number" min="0" value={plans[r.category]||''} onChange={e=>setPlans({...plans,[r.category]:e.target.value})}/></td><td>{money(r.amount)}</td><td>{plans[r.category]?money(Number(plans[r.category])-r.amount):'—'}</td></tr>)}</tbody></table></div><Graph title="План и факт" points={out.filter(r=>plans[r.category]).slice(0,10).map(r=>({label:r.category,values:[Number(plans[r.category]),r.amount]}))} labels={['План','Факт']}/></div>}
 {section==='Устойчивость'&&<><div className="card space-y-2"><p className="text-xs text-ink-muted">Укажите доступный резерв отдельно от общего баланса. Прогноз без новых доходов, процентов и инфляции.</p><div className="grid grid-cols-2 gap-2"><label>Доступный резерв, ₽<input className="input" type="number" min="0" value={reserve} onChange={e=>setReserve(e.target.value)}/></label><label>Минимальные расходы в месяц, ₽<input className="input" type="number" min="0" value={minimum} onChange={e=>setMinimum(e.target.value)}/></label></div></div><Stats items={[[ 'Расходы за 30,4 дня',days?money(average):'—'],['Резерв',reserve?money(Number(reserve)):'—'],['Автономность обычная',reserve&&average>0?(Number(reserve)/average).toFixed(1)+' мес.':'—'],['Автономность минимальная',reserve&&Number(minimum)>0?(Number(reserve)/Number(minimum)).toFixed(1)+' мес.':'—']]}/>{reserve&&average>0&&<Graph title="Прогноз резерва на 12 месяцев" line points={Array.from({length:13},(_,i)=>({label:String(i),values:[Math.max(0,Number(reserve)-i*average),Math.max(0,Number(reserve)-i*average*1.25),...(Number(minimum)>0?[Math.max(0,Number(reserve)-i*Number(minimum))]:[])]}))} labels={['Обычные расходы','Расходы +25%',...(Number(minimum)>0?['Минимальные']:[])]}/>}</>}
 {section==='Поведение'&&<><Stats items={[[ 'Дней без расходов',days?String(days-new Set(expenses.map(r=>r.date)).size):'—'],['Покупок',String(expenses.length)],['Покупок в день',days?(expenses.length/days).toFixed(2):'—'],['Медианный расход',expenses.length?money(median):'—']]}/><Graph title="Суммарные расходы по дням недели" points={['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((label,i)=>({label,values:[sum(expenses.filter(r=>(new Date(r.date+'T12:00:00').getDay()+6)%7===i).map(r=>r.amount))]}))} labels={['Расходы']}/><Graph title="Распределение размера расходов (сумма по диапазонам)" points={[0,100,500,1000,5000].map((v,i,a)=>({label:i===4?'5000+':v+'–'+a[i+1],values:[sum(expenses.filter(r=>r.amount>=v&&(i===4||r.amount<a[i+1])).map(r=>r.amount))]}))} labels={['Сумма расходов']}/></>}
 {section==='Отчёт'&&<div className="card space-y-2"><h3 className="font-semibold">Помесячная сводка</h3><Table headers={['Показатель',...months]} rows={['Доходы','Расходы','Денежный поток',...out.map(r=>'Расходы: '+r.category)].map((label,i)=>[label,...months.map(m=>{const a=sum(incomes.filter(r=>r.date.startsWith(m)).map(r=>r.amount)),b=sum(expenses.filter(r=>r.date.startsWith(m)).map(r=>r.amount));return money(i===0?a:i===1?b:i===2?a-b:sum(expenses.filter(r=>r.date.startsWith(m)&&r.category===out[i-3].category).map(r=>r.amount)));})])}/></div>}
 </div>;
}
