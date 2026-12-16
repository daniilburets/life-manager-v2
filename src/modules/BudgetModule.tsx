import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeftRight, Plus, X } from 'lucide-react';
import { db, newId, upsertLocal } from '../lib/db';
import { supabase } from '../lib/supabase';
import type { MonthlyBudget } from '../types/models';
import { actualTotals, budgetIdForMonth, isBudgetMonth, monthOf, parseBudgetAmount, paymentTotals, plannedTotals } from '../lib/monthlyBudgets';
import type { BudgetItem } from '../lib/monthlyBudgets';

const fmt = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 5 });
const monthFmt = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' });
const money = (value?: number) => value === undefined ? '—' : fmt.format(Math.abs(value) < 0.000005 ? 0 : value);
const emptyItem = (kind: BudgetItem['kind'] = 'expense'): BudgetItem => ({ id: newId(), label: '', kind, amount: '', category: '', paymentDate: null, isPaid: false });

type BudgetDraft = { previous?: MonthlyBudget; month: string; notes: string; items: BudgetItem[] };

export default function BudgetModule({ localOnly = !supabase }: { localOnly?: boolean } = {}) {
  const budgets = useLiveQuery(() => db.monthly_budgets.toArray(), [], []);
  const transactions = useLiveQuery(() => db.transactions.toArray(), [], []);
  const accounts = useLiveQuery(() => db.accounts.toArray(), [], []);
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [draft, setDraft] = useState<BudgetDraft | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const exists = Boolean(draft);
  useEffect(() => {
    if (exists && dialog.current && !dialog.current.open) dialog.current.showModal();
    if (!exists && dialog.current?.open) dialog.current.close();
  }, [exists]);

  const budgetByMonth = useMemo(() => new Map(
    [...budgets].sort((a,b) => a.updated_at.localeCompare(b.updated_at))
      .map(b => [b.period_month.slice(0, 7), b]),
  ), [budgets]);
  const actuals = useMemo(() => actualTotals(transactions, accounts), [transactions, accounts]);
  const categories = useMemo(() => [...new Set(transactions.filter(t => !t.is_deleted && t.category)
    .map(t => t.category!))].sort((a,b) => a.localeCompare(b, 'ru')), [transactions]);
  const years = [...new Set([
    now.getFullYear() - 2, now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1, year,
    ...Array.from(budgetByMonth.keys(), m => Number(m.slice(0, 4))),
    ...Array.from(actuals.keys(), m => Number(m.slice(0, 4))),
  ])].sort((a,b) => b - a);

  function open(month: string) {
    const stored = budgetByMonth.get(month);
    const previous = stored && !stored.is_deleted ? stored : undefined;
    setDraft({ previous, month, notes: previous?.notes ?? '', items: previous?.items?.length
      ? previous.items.map(item => ({ ...item })) : [emptyItem()] });
    setError('');
  }
  function close() {
    if (!saving) setDraft(null);
  }
  function changeItem(id: string, patch: Partial<BudgetItem>) {
    setDraft(d => d && { ...d, items: d.items.map(item => item.id === id ? { ...item, ...patch } : item) });
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || saving) return;
    setError('');
    if (!isBudgetMonth(draft.month)) { setError('Укажи месяц и год.'); return; }
    const candidates = draft.items.filter(item => item.label.trim() || item.amount.trim() || item.category?.trim() || item.paymentDate || item.isPaid);
    if (candidates.some(item => !item.label.trim() || parseBudgetAmount(item.amount) === null)) {
      setError('Укажи название и неотрицательную сумму каждой позиции (до 5 знаков после запятой).');
      return;
    }
    const items = candidates.map(item => ({ ...item, label: item.label.trim(),
      amount: parseBudgetAmount(item.amount)!, category: item.category?.trim() || null, paymentDate: item.paymentDate || null, isPaid: item.isPaid === true }));
    setSaving(true);
    try {
      const period_month = draft.month + '-01';
      const user = supabase && !localOnly ? (await supabase.auth.getSession()).data.session?.user : undefined;
      if (supabase && !localOnly && !user) throw new Error('Сеанс завершён. Войди снова, чтобы сохранить бюджет.');
      // Resolve the current month within the same read/write transaction, so
      // a double submission from different tabs cannot create a duplicate.
      const cloudId = user ? await budgetIdForMonth(user.id, draft.month) : undefined;
      await db.transaction('rw', db.monthly_budgets, db.sync_queue, async () => {
        const existing = (await db.monthly_budgets.where('period_month').equals(period_month).toArray())
          .sort((a,b) => b.updated_at.localeCompare(a.updated_at))[0];
        if (existing && !existing.is_deleted && draft.previous?.id !== existing.id) {
          throw new Error('На этот месяц уже есть план. Открой его из таблицы, чтобы отредактировать.');
        }
        await upsertLocal('monthly_budgets', { ...existing, id: existing?.id ?? cloudId,
          period_month, currency: 'RUB', items, notes: draft.notes.trim() || null, is_deleted: false });
      });
      setYear(Number(draft.month.slice(0, 4)));
      setDraft(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось сохранить бюджет.');
    } finally {
      setSaving(false);
    }
  }

  const payments = draft ? paymentTotals(draft.items.map(i => ({...i, amount: parseBudgetAmount(i.amount) ?? '0'}))) : undefined;
  const draftTotals = draft ? plannedTotals(draft.items.map(i => ({...i, amount: parseBudgetAmount(i.amount) ?? '0'}))) : undefined;
  const months = Array.from({ length: 12 }, (_, i) => year + '-' + String(i + 1).padStart(2, '0'));
  return <section className="space-y-3" aria-labelledby="monthly-budget-title">
    <header className="card flex flex-wrap items-end justify-between gap-3">
      <div><h2 id="monthly-budget-title" className="font-bold">Планер бюджета</h2>
        <p className="text-xs text-ink-muted">Помесячный план и факт по операциям в рублях.</p>
      </div>
      <div className="flex items-end gap-2 flex-wrap">
        <label className="text-xs">Год<select className="input" aria-label="Год" value={year} onChange={e => setYear(+e.target.value)}>
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </select></label>
        <button className="btn-primary" type="button" onClick={() => open(year === now.getFullYear() ? monthOf(now) : year + '-01')}>
          <Plus size={16} /> Бюджет месяца
        </button>
      </div>
    </header>
    <div className="card">
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse tabular-nums">
          <caption className="sr-only">Хронология бюджета за {year} год</caption>
          <thead><tr className="border-b border-border text-left">
            {['Месяц','Доходы · план','Доходы · факт','Расходы · план','Расходы · факт','Остаток · план','Остаток · факт'].map(label =>
              <th key={label} scope="col" className="p-2 whitespace-nowrap">{label}</th>)}
          </tr></thead>
          <tbody>{months.map(month => {
            const budget = budgetByMonth.get(month);
            const plan = budget && !budget.is_deleted ? plannedTotals(budget.items) : undefined;
            const actual = actuals.get(month);
            const date = new Date(month + '-01T12:00:00');
            const label = monthFmt.format(date);
            const showActual = Boolean(actual?.included);
            const fields = [plan?.income, showActual ? actual?.income : undefined, plan?.expense,
              showActual ? actual?.expense : undefined, plan ? plan.income - plan.expense : undefined,
              showActual && actual ? actual.income - actual.expense : undefined];
            return <tr key={month} className="border-b border-border">
              <th scope="row" className="p-2 text-left whitespace-nowrap">
                <button type="button" className="btn-ghost capitalize" onClick={() => open(month)}
                  aria-label={(plan ? 'Редактировать бюджет: ' : 'Запланировать бюджет: ') + label}>{label}</button>
              </th>
              {fields.map((amount, i) => <td key={i} className="p-2 whitespace-nowrap">{money(amount)}
                {i === 5 && actual?.missingRate ? <span title={`Не учтено операций без курса: ${actual.missingRate}`}> *</span> : null}
              </td>)}
            </tr>;
          })}</tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-ink-muted">Нажми месяц, чтобы добавить или изменить позиции. Факт включает только доходы и расходы. Валютные операции пересчитаны по текущему курсу счёта; * часть операций не учтена из-за отсутствия курса.</p>
    </div>
    <dialog ref={dialog} className="card m-auto w-[calc(100%_-_2rem)] max-w-4xl max-h-[90dvh] overflow-auto backdrop:bg-black/55"
      aria-labelledby="monthly-budget-editor" onCancel={event => { event.preventDefault(); close(); }}>
      {draft && <form className="space-y-4" onSubmit={save}>
        <div className="relative px-7">
          <div className="flex flex-wrap items-center justify-center gap-x-2 text-xl sm:text-2xl font-bold">
            <h2 id="monthly-budget-editor">Бюджет на</h2>
            <input className="min-w-0 max-w-full border-0 bg-transparent p-0 text-center font-bold text-inherit"
              aria-label="Месяц и год" type="month" required disabled={saving}
              readOnly={Boolean(draft.previous)} value={draft.month} onChange={e => setDraft({ ...draft, month: e.target.value })} />
          </div>
          <button className="btn-ghost absolute right-0 top-0" aria-label="Закрыть" type="button" onClick={close} disabled={saving}><X size={18} /></button>
        </div>
        <fieldset className="space-y-4" disabled={saving}>
          <datalist id="budget-category-suggestions">{categories.map(category => <option key={category} value={category} />)}</datalist>
          {(['income', 'expense'] as const).map(kind => {
            const heading = kind === 'income' ? 'Доходы' : 'Расходы';
            return <section className="space-y-2" key={kind} aria-label={heading}>
              <h3 className="font-semibold">{heading}</h3>
              <div className="space-y-1">
              {draft.items.filter(item => item.kind === kind).map((item, i) => {
                const field = (name: string) => `${heading}: ${name}, позиция ${i + 1}`;
                const header = (name: string) => i === 0 && <span className="block text-xs text-ink-muted">{name}</span>;
                return <div key={item.id} className="grid grid-cols-6 gap-x-2 gap-y-1 items-end md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.85fr)_minmax(0,1.15fr)_auto_auto]">
                  <label className="col-span-2 md:col-span-1 min-w-0">{header('Название')}<input className="input min-w-0" aria-label={field('Название')}
                    value={item.label} onChange={e => changeItem(item.id, {label:e.target.value})} /></label>
                  <label className="col-span-2 md:col-span-1 min-w-0">{header('Категория')}<input className="input min-w-0" list="budget-category-suggestions"
                    aria-label={field('Категория')} value={item.category ?? ''} onChange={e => changeItem(item.id, {category:e.target.value})} /></label>
                  <label className="col-span-2 md:col-span-1 min-w-0">{header('Сумма, ₽')}<input className="input min-w-0" inputMode="decimal"
                    aria-label={field('Сумма')} value={item.amount} onChange={e => changeItem(item.id, {amount:e.target.value})} /></label>
                  <label className="col-span-3 md:col-span-1 min-w-0">{header('Дата платежа')}<input className="input min-w-0" type="date"
                    aria-label={field('Дата платежа')} value={item.paymentDate ?? ''} onChange={e => changeItem(item.id, {paymentDate:e.target.value || null})} /></label>
                  <label className="flex flex-col items-center">{header('Оплачено')}<span className="grid h-10 place-items-center relative">
                    <input className="peer appearance-none h-5 w-5 border border-black rounded-md bg-transparent checked:bg-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                      type="checkbox" aria-label={field('Оплачено')} checked={item.isPaid === true} onChange={e => changeItem(item.id, {isPaid:e.target.checked})} />
                    <span className="pointer-events-none absolute hidden peer-checked:block text-xs font-bold text-white" aria-hidden="true">✓</span></span></label>
                  <div className="col-span-2 md:col-span-1 flex justify-end gap-1 self-end">
                    <button className="btn-ghost !p-1.5" type="button" aria-label={field(kind === 'income' ? 'Перенести в расходы' : 'Перенести в доходы')}
                      onClick={() => changeItem(item.id, {kind: kind === 'income' ? 'expense' : 'income'})}><ArrowLeftRight size={16} /></button>
                    <button className="btn-ghost !p-1.5" type="button" aria-label={field('Удалить')}
                      onClick={() => setDraft(d => d && { ...d, items: d.items.filter(v => v.id !== item.id) })}><X size={16} /></button>
                  </div>
                </div>;
              })}
              </div>
              <button className="btn-secondary" type="button"
                onClick={() => setDraft(d => d && { ...d, items: [...d.items, emptyItem(kind)] })}><Plus size={16} /> {kind === 'income' ? 'Добавить доход' : 'Добавить расход'}</button>
            </section>;
          })}
          <label className="block text-sm">Комментарий<textarea className="input" rows={2} value={draft.notes}
            onChange={e => setDraft({ ...draft, notes: e.target.value })} /></label>
        </fieldset>
        {draftTotals && payments && <dl className="grid grid-cols-2 gap-x-3 gap-y-5 py-2 text-center tabular-nums">
          {([['Доходы', draftTotals.income], ['Расходы', draftTotals.expense], ['Оплачено', payments.paid], ['Осталось заплатить', payments.remaining]] as const).map(([label, value]) =>
            <div key={label} className="flex min-w-0 flex-col-reverse gap-1">
              <dt className="text-sm text-ink-muted">{label}</dt>
              <dd className="text-xl sm:text-3xl font-bold break-words">{money(value)}</dd>
            </div>)}
        </dl>}
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        <footer className="flex flex-wrap justify-end gap-2">
          <button className="btn-secondary" type="button" onClick={close} disabled={saving}>Отмена</button>
          <button className="btn-primary" type="submit" disabled={saving}>{saving ? 'Сохранение…' : 'Сохранить бюджет'}</button>
        </footer>
      </form>}
    </dialog>
  </section>;
}
