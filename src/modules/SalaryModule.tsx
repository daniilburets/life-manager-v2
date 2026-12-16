import './financeTables.css';
import React, {useState} from 'react';
import {useLiveQuery} from 'dexie-react-hooks';
import {db, softDeleteLocal, upsertLocal} from '../lib/db';
import {
  accrued, accruedFields, amountFields, cents, forecastPay, gross, legacyFields, n as num, netEstimate, optionalFields,
  paidFields, parseSalaryHistory, premium, timeFields, validDate, validPeriod, workRatio,
} from '../lib/salaryDetails';
import type {AmountKey, SalaryDraft, SalaryRow} from '../lib/salaryDetails';

const rub = (n: number) => n.toLocaleString('ru-RU', {maximumFractionDigits: 2}) + ' ₽';
const precision = (n: number) => n.toLocaleString('ru-RU', {maximumFractionDigits: 2});
const monthOf = (d: Date) => String(d.getFullYear()).padStart(4, '0') + '-' + String(d.getMonth() + 1).padStart(2, '0');
const nextMonth = (previous?: string) => {
  if (!previous) return monthOf(new Date());
  const [year, month] = previous.split('-').map(Number);
  return monthOf(new Date(year, month, 1));
};
const mean = (x: number[]) => x.length ? x.reduce((a,b) => a+b, 0)/x.length : 0;
const quantile = (x: number[], p: number) => {
  const a = [...x].sort((a,b) => a-b), i = (a.length-1)*p;
  return a.length ? a[Math.floor(i)] + (a[Math.ceil(i)]-a[Math.floor(i)])*(i-Math.floor(i)) : 0;
};
const colors = ['#527b69','#7895a0','#b58b55','#8b78a4'];
type Form = Record<AmountKey, string> & {period_month: string; calculation_date: string; note: string};
const asInput = (v: unknown) => v == null ? '' : String(v);
function formFor(r?: SalaryRow): Form {
  return {
    ...Object.fromEntries(amountFields.map(([k]) => [k, asInput(r?.[k])])),
    period_month: r?.period_month.slice(0,7) ?? monthOf(new Date()),
    net_total: r?.net_total_is_calculated ? '' : asInput(r?.net_total),
    calculation_date: r?.calculation_date ?? '', note: r?.note ?? '', bonuses: asInput(r?.bonuses),
  } as Form;
}
const parseAmount = (value: string) => value.trim() === '' ? null : Number(value);
function formValues(f: Form): SalaryDraft {
  const r: SalaryDraft = {
    period_month: f.period_month + '-01', calculation_date: f.calculation_date || null,
    base_salary: 0, other_adjustments: 0, bonuses: 0, vacation_pay: 0, ndfl_tax: 0, advance_payment: 0, net_total: 0, note: f.note,
  };
  for (const k of legacyFields) r[k] = parseAmount(f[k]) ?? 0;
  for (const k of optionalFields) r[k] = parseAmount(f[k]);
  r.net_total_is_calculated = parseAmount(f.net_total) == null;
  r.net_total = parseAmount(f.net_total) ?? netEstimate(r);
  return r;
}

const forecastFields = [
  ['base','Оклад за полный месяц'], ['adjustment','ОЦО за полный месяц'], ['bonus','Ожидаемая премия за месяц'],
  ['totalHours','Норма часов'], ['workedHours','План / факт часов'], ['totalDays','Норма дней'], ['workedDays','План / факт дней'],
  ['leaveDays','Дни отпуска к оплате'], ['leaveRate','Сумма отпускных за день до НДФЛ'],
] as const;
type ForecastKey = typeof forecastFields[number][0];
const noForecast = '—';

export function SalaryModule() {
  const logs: SalaryRow[] = useLiveQuery(() => db.salary_logs.filter(r => !r.is_deleted).sortBy('period_month'), [], []);
  const [tab, setTab] = useState('Реестр'), [draft,setDraft] = useState<Form|null>(null), [edit,setEdit] = useState<SalaryRow|null>(null);
  const [error,setError] = useState(''), [status,setStatus] = useState(''), [busy,setBusy] = useState(false), [year,setYear] = useState('');
  const [tax,setTax] = useState('13'), [projectedMonth,setProjectedMonth] = useState(''), [projection,setProjection] = useState<Record<string, Partial<Record<ForecastKey,string>>>>({});
  const [pending,setPending] = useState<SalaryDraft[]>([]);
  const rows = logs.filter(r => !year || r.period_month.startsWith(year));
  const nets = rows.map(r => num(r.net_total)), avg = mean(nets), sd = Math.sqrt(mean(nets.map(v => (v-avg)**2)));
  const totalGross = rows.reduce((s,r) => s+gross(r),0), totalBonus = rows.reduce((s,r) => s+premium(r),0);
  const last = logs[logs.length-1];
  const predictionMonth = projectedMonth || nextMonth(last?.period_month);
  const current = logs.find(r => r.period_month === predictionMonth + '-01');
  const baselineRows = logs.filter(r => r.period_month < predictionMonth + '-01');
  const baseline = baselineRows[baselineRows.length-1];
  const norm = baseline && workRatio(baseline.worked_hours, baseline.total_hours, baseline.worked_days, baseline.total_days);
  const normalize = (v: number) => norm && norm.ratio > 0 ? cents(v/norm.ratio) : v;
  const knownRegular = logs.filter(r => r.period_month < predictionMonth + '-01').flatMap(r => r.fezp_bonus == null ? [] : [r.fezp_bonus]);
  const defaults: Partial<Record<ForecastKey,number|null>> = {
    base: baseline ? normalize(num(baseline.base_salary)) : null,
    adjustment: baseline ? normalize(num(baseline.other_adjustments)) : null,
    bonus: knownRegular.length ? quantile(knownRegular, .5) : null,
    totalHours: current?.total_hours, workedHours: current?.worked_hours,
    totalDays: current?.total_days, workedDays: current?.worked_days,
    leaveDays: current?.leave_days,
  };
  const projectedValue = (k: ForecastKey) => projection[predictionMonth]?.[k] ?? asInput(defaults[k]);
  const projectedAmount = (k: ForecastKey) => parseAmount(projectedValue(k));
  const ratio = workRatio(projectedAmount('workedHours'),projectedAmount('totalHours'),projectedAmount('workedDays'),projectedAmount('totalDays'));
  const taxValue = parseAmount(tax);
  const projectionValid = forecastFields.every(([k]) => {
    const v = projectedAmount(k);
    return v == null || (Number.isFinite(v) && (k === 'adjustment' || v >= 0));
  }) && taxValue != null && Number.isFinite(taxValue) && taxValue >= 0 && taxValue <= 100;
  const forecast = ratio && projectedAmount('base') != null && projectionValid
    ? forecastPay(num(projectedAmount('base')),num(projectedAmount('adjustment')),num(projectedAmount('bonus')),ratio.ratio,num(taxValue),projectedAmount('leaveDays'),projectedAmount('leaveRate'))
    : null;

  function open(r?: SalaryRow) {setEdit(r ?? null); setDraft(formFor(r)); setError(''); setStatus('');}
  async function save(ev: React.FormEvent) {
    ev.preventDefault();
    if (!draft || busy) return;
    setBusy(true); setError('');
    try {
      const data = formValues(draft);
      if (!validPeriod(data.period_month) || (data.calculation_date != null && !validDate(data.calculation_date))) throw Error('Проверьте расчётный месяц и дату расчёта.');
      parseSalaryHistory([data]);
      await db.transaction('rw', db.salary_logs, db.sync_queue, async () => {
        const existing = await db.salary_logs.where('period_month').equals(data.period_month).first();
        if (existing && existing.id !== edit?.id && (!existing.is_deleted || edit)) throw Error('Листок за этот месяц уже существует.');
        await upsertLocal('salary_logs', {...(edit ?? existing ?? {}), ...data, is_deleted:false});
      });
      setDraft(null);
      setStatus('Расчётный листок сохранён.');
    } catch(err) {setError(err instanceof Error ? err.message : String(err));}
    finally {setBusy(false);}
  }
  async function remove(r: SalaryRow) {
    if (!confirm('Удалить расчётный листок за '+r.period_month.slice(0,7)+'?')) return;
    try {await db.transaction('rw',db.salary_logs,db.sync_queue,()=>softDeleteLocal('salary_logs',r.id));}
    catch(err) {setError(String(err));}
  }
  async function load(file: File) {
    setError(''); setStatus(''); setPending([]);
    try {const rows = parseSalaryHistory(JSON.parse(await file.text())); setPending(rows); if (!rows.length) setStatus('Файл не содержит записей.');}
    catch(err) {setError(err instanceof Error ? err.message : String(err));}
  }
  async function importRows() {
    if (busy) return;
    setBusy(true); setError(''); setStatus('');
    try {
      let added = 0;
      await db.transaction('rw',db.salary_logs,db.sync_queue,async () => {
        for (const r of pending) {
          const old = await db.salary_logs.where('period_month').equals(r.period_month).first();
          if (old && !old.is_deleted) continue;
          const emptyDetails = Object.fromEntries(optionalFields.map(k => [k, null]));
          await upsertLocal('salary_logs', {...(old ?? {}), ...emptyDetails, calculation_date:null, net_total_is_calculated:false, ...r, is_deleted:false}); added++;
        }
      });
      setPending([]); setStatus('Импортировано: '+added+'; существующие месяцы пропущены.');
    } catch(err) {setError(String(err));}
    finally {setBusy(false);}
  }
  const stats = (items: [string,string][]) => <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">{items.map(([k,v])=><div className="card" key={k}><p className="text-xs text-ink-muted">{k}</p><p className="font-mono font-semibold">{v}</p></div>)}</div>;
  const max = Math.max(1, ...rows.map(r => Math.max(gross(r), num(r.net_total))));
  const legacyDisplayed = rows.some(r=>num(r.bonuses)!==0);
  const draftValues = draft && formValues(draft);
  const draftGross = draftValues && accrued(draftValues);
  const draftNet = draftValues && netEstimate(draftValues);
  const draftPaid = draftValues && cents(num(draftValues.advance_payment) + num(draftValues.salary_paid) + num(draftValues.vacation_paid) + num(draftValues.itbm_cash));
  const renderField = ([k,label]: readonly [AmountKey,string]) => draft && <label key={k}>{label}
    <input className="input mt-1" type="number" inputMode="decimal" step=".01" min={k==='other_adjustments'?undefined:0}
      value={draft[k]} placeholder={k==='payroll_gross' && draftGross!=null ? String(draftGross) : k==='net_total' && draftNet!=null ? String(draftNet) : 'Не указано'}
      onChange={ev=>setDraft({...draft,[k]:ev.target.value})}/>
  </label>;
  const columns = [...amountFields, ...(legacyDisplayed ? [['bonuses', 'Премии без разбивки (архив)'] as const] : [])];

  return <div className="space-y-3 text-sm">
    <div className="card space-y-2">
      <div className="flex flex-wrap gap-2">{['Реестр','Аналитика','Прогноз'].map(t=><button key={t} className={tab===t?'btn-primary':'btn-secondary'} onClick={()=>setTab(t)}>{t}</button>)}<button className="btn-primary" onClick={()=>open()}>+ Листок</button></div>
      {tab!=='Прогноз' && <label className="block text-xs max-w-xs">Год<select className="input" value={year} onChange={ev=>setYear(ev.target.value)}><option value="">Все годы</option>{Array.from(new Set(logs.map(r=>r.period_month.slice(0,4)))).reverse().map(y=><option key={y}>{y}</option>)}</select></label>}
      <p className="text-xs text-ink-muted">Учёт по расчётному месяцу. Записи не создают финансовых операций и не меняют остатки счетов.</p>
    </div>
    {error&&!draft&&<p className="card text-xs" role="alert">{error}</p>}
    {status&&!draft&&<p className="card text-xs" role="status">{status}</p>}
    {tab==='Реестр'&&<>
      <div className="card overflow-x-auto"><table className="finance-compact-table min-w-full text-xs">
        <thead><tr className="border-b border-border">{['Месяц и год','Дата расчёта',...columns.map(([,label])=>label),'Действия'].map(s=><th key={s} scope="col" className="p-2 text-left min-w-[105px]">{s}</th>)}</tr></thead>
        <tbody>{[...rows].reverse().map(r=><tr className="border-b border-border" key={r.id}>
          <th scope="row" className="p-2 text-left whitespace-nowrap"><button className="finance-row-action underline" aria-label={'Редактировать '+r.period_month.slice(0,7)} onClick={()=>open(r)}>{r.period_month.slice(0,7)}</button></th>
          <td className="p-2 whitespace-nowrap">{r.calculation_date ? r.calculation_date.split('-').reverse().join('.') : '—'}</td>
          {columns.map(([k])=>{
            const v = k==='payroll_gross' ? gross(r) : r[k];
            return <td key={k} className="p-2 whitespace-nowrap">{v==null?'—':timeFields.some(([tk])=>tk===k)?precision(v):rub(v)}</td>;
          })}
          <td><button className="btn-ghost finance-row-action" onClick={()=>remove(r)}>Удалить</button></td>
        </tr>)}</tbody>
      </table>{!rows.length&&<p className="p-2 text-ink-muted">Нет расчётных листков.</p>}</div>
      <div className="card space-y-2"><h3 className="font-semibold">Импорт истории</h3><p className="text-xs text-ink-muted">JSON старого и нового формата. Существующие месяцы не перезаписываются.</p><input type="file" accept=".json,application/json" onChange={ev=>{const f=ev.target.files?.[0];if(f)void load(f);ev.target.value='';}}/>{pending.length>0&&<><p>Подготовлено записей: {pending.length}</p><div className="flex gap-2"><button className="btn-primary" disabled={busy} onClick={importRows}>Импортировать</button><button className="btn-secondary" disabled={busy} onClick={()=>setPending([])}>Отмена</button></div></>}</div>
    </>}
 {tab==='Аналитика'&&<>{stats([['Месяцев',String(rows.length)],['Средняя чистая',rows.length?rub(avg):'—'],['Медиана',rows.length?rub(quantile(nets,.5)):'—'],['25-й процентиль',rows.length?rub(quantile(nets,.25)):'—'],['Минимум / максимум',rows.length?rub(Math.min(...nets))+' / '+rub(Math.max(...nets)):'—'],['Вариативность',avg>0?(sd/avg*100).toFixed(1)+'%':'—'],['Доля премий',totalGross>0?(totalBonus/totalGross*100).toFixed(1)+'%':'—'],['Чистый доход за период',rub(nets.reduce((a,b)=>a+b,0))]])}<div className="card space-y-2"><h3 className="font-semibold">Структура начислений и чистая зарплата</h3><div className="flex flex-wrap gap-3 text-xs">{['Оклад','ОЦО / прочее','Премии','Отпускные'].map((s,i)=><span key={s} style={{color:colors[i]}}>● {s}</span>)}<span>│ Чистая зарплата</span></div>{rows.map(r=><div key={r.id} className="grid grid-cols-[55px_1fr_85px] items-center gap-2 text-xs"><span>{r.period_month.slice(0,7)}</span><div className="relative h-5 bg-surface-muted flex rounded">{[r.base_salary,r.other_adjustments,premium(r),r.vacation_pay].map((v,i)=><div key={i} title={rub(num(v))} style={{width:Math.max(0,num(v))/max*100+'%',background:colors[i]}}/>)}<div className="absolute inset-y-0 border-l-2 border-black" style={{left:Math.max(0,num(r.net_total))/max*100+'%'}}/></div><span className="text-right">{rub(num(r.net_total))}</span></div>)}</div><div className="card space-y-2"><h3 className="font-semibold">Скользящая средняя (по последовательным месяцам)</h3>{rows.map(r=>{const d=new Date(r.period_month+'T00:00:00Z');const keys=(n:number)=>Array.from({length:n},(_,i)=>new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-i,1)).toISOString().slice(0,10));const calc=(n:number)=>{const k=keys(n),v=logs.filter(x=>k.includes(x.period_month));return v.length===n?rub(mean(v.map(x=>num(x.net_total)))):'—';};return <div key={r.id} className="grid grid-cols-4 text-xs gap-2 border-b border-border py-1"><span>{r.period_month.slice(0,7)}</span><span>3: {calc(3)}</span><span>6: {calc(6)}</span><span>12: {calc(12)}</span></div>})}</div></>}
    {tab==='Прогноз'&&<>
      <div className="card space-y-3">
        <h3 className="font-semibold">Прогноз по отработанному времени</h3>
        <label className="block max-w-xs text-xs">Месяц прогноза<input className="input mt-1" type="month" value={predictionMonth} onChange={ev=>setProjectedMonth(ev.target.value)}/></label>
        <p className="text-xs text-ink-muted">Оклад и ОЦО умножаются на долю часов; при неполных данных по часам используются дни. Премия прибавляется отдельно. Ставка нужна только для условного расчёта, не для определения налога.</p>
        {baseline && <p className="text-xs text-ink-muted">Оклад и ОЦО предложены по листку {baseline.period_month.slice(0,7)}{norm && norm.ratio>0?' с пересчётом на полный месяц':' без пересчёта: проверьте, что это суммы за полный месяц'}. Для премии используется медиана отдельно указанных премий ФЭЗП; годовые и полугодовые не включаются автоматически.</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
          {forecastFields.map(([k,label])=><label key={k}>{label}<input className="input mt-1" type="number" step=".01" min={k==='adjustment'?undefined:0} value={projectedValue(k)} onChange={ev=>setProjection({...projection,[predictionMonth]:{...projection[predictionMonth],[k]:ev.target.value}})}/></label>)}
          <label>Условный НДФЛ, %<input className="input mt-1" type="number" step=".01" min="0" max="100" value={tax} onChange={ev=>setTax(ev.target.value)}/></label>
        </div>
        <p className="text-xs text-ink-muted">{ratio ? 'Расчёт по '+ratio.basis+': '+precision(ratio.ratio*100)+'% нормы.' : 'Укажите норму и план / факт часов либо дней, чтобы посчитать прогноз.'} {ratio && ratio.ratio>1 ? 'Доля выше 100%. Модель не учитывает особые правила оплаты сверхурочных.' : ''}</p>
        <p className="text-xs text-ink-muted">Отпускные считаются только по введённой сумме за день. Это набросок сценария, а не расчёт среднего заработка или выплаты работодателя.</p>
        {!projectionValid && <p role="alert" className="text-red-700 text-xs">Проверьте отрицательные значения и условную ставку НДФЛ.</p>}
      </div>
      {stats([['Только оклад',forecast?rub(forecast.base):noForecast],['Оклад и ОЦО',forecast?rub(forecast.fixed):noForecast],['С указанной премией',forecast?rub(forecast.withBonus):noForecast],['Отпускные до НДФЛ',forecast?.leaveGross!=null?rub(forecast.leaveGross):noForecast],['Отпускные после условного НДФЛ',forecast?.leaveNet!=null?rub(forecast.leaveNet):noForecast],['Итого с рассчитанными отпускными',forecast?.leaveNet!=null?rub(forecast.total):noForecast]])}
    </>}
    {draft&&draftValues&&<div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-labelledby="salary-title" onKeyDown={ev=>{if(ev.key==='Escape'&&!busy)setDraft(null)}}>
      <form onSubmit={save} className="card w-full max-w-3xl max-h-[90dvh] overflow-y-auto space-y-4 text-xs">
        <div className="flex justify-between items-center gap-3"><h2 id="salary-title" className="font-semibold text-base">{edit?'Редактировать расчётный листок':'Новый расчётный листок'}</h2><button type="button" className="btn-secondary" aria-label="Закрыть расчётный листок" disabled={busy} onClick={()=>setDraft(null)}>×</button></div>
        <div className="grid sm:grid-cols-2 gap-2">
          <label>Месяц и год<input type="month" required autoFocus className="input mt-1" value={draft.period_month} onChange={ev=>setDraft({...draft,period_month:ev.target.value})}/></label>
          <label>Дата расчёта<input type="date" className="input mt-1" value={draft.calculation_date} onChange={ev=>setDraft({...draft,calculation_date:ev.target.value})}/></label>
        </div>
        <fieldset className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 border-t border-border pt-2"><legend className="font-semibold">Начисления и налог</legend>
          {accruedFields.map(renderField)}
          {num(edit?.bonuses)!==0 && renderField(['bonuses','Премии без разбивки (архив)'])}
        </fieldset>
        <p className="text-ink-muted">Сумма начислений по полям: <b>{rub(draftGross ?? 0)}</b>. Поле «Всего начислено» можно оставить пустым для автоматического расчёта.</p>
        {draft.payroll_gross && Math.abs(gross(draftValues)-num(draftGross))>=.01 && <p className="text-amber-700" role="status">Введённое «Всего начислено» отличается от суммы перечисленных начислений.</p>}
        <fieldset className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 border-t border-border pt-2"><legend className="font-semibold">Фактические выплаты и чистый доход</legend>{paidFields.map(renderField)}</fieldset>
        <p className="text-ink-muted">Если «Общий чистый доход» не заполнен, берутся начисления минус введённый НДФЛ плюс доплата ИТБМ. Сумма отмеченных выплат: <b>{rub(draftPaid ?? 0)}</b>. Это отдельная сверка: выплаты могут быть ещё не все внесены.</p>
        {draft.net_total && Math.abs(draftValues.net_total-num(draftNet))>=.01 && <p className="text-amber-700" role="status">Фактический чистый доход отличается от расчётного ({rub(num(draftNet))}). Введённое значение будет сохранено.</p>}
        <fieldset className="grid grid-cols-2 sm:grid-cols-3 gap-2 border-t border-border pt-2"><legend className="font-semibold">Рабочее время</legend>{timeFields.map(renderField)}</fieldset>
        <label className="block">Примечание<textarea className="input mt-1" value={draft.note} onChange={ev=>setDraft({...draft,note:ev.target.value})}/></label>
        {error&&<p role="alert" className="text-red-700">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" disabled={busy} onClick={()=>setDraft(null)}>Отмена</button><button className="btn-primary" type="submit" disabled={busy}>Сохранить</button></div>
      </form>
    </div>}
  </div>;
}
