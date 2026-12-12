import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, X } from 'lucide-react';
import { db, newId, upsertLocal } from '../lib/db';
import { supabase } from '../lib/supabase';
import type { MonthlyBudget } from '../types/models';
import { actualTotals, budgetIdForMonth, isBudgetMonth, monthOf, parseBudgetAmount, plannedTotals } from '../lib/monthlyBudgets';
import type { BudgetItem } from '../lib/monthlyBudgets';

const fmt = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 5 });
const monthFmt = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' });
const money = (value?: number) => value === undefined ? '—' : fmt.format(Math.abs(value) < 0.000005 ? 0 : value);
const emptyItem = (): BudgetItem => ({ id: newId(), label: '', kind: 'expense', amount: '', category: '' });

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
    const candidates = draft.items.filter(item => item.label.trim() || item.amount.trim() || item.category?.trim());
    if (candidates.some(item => !item.label.trim() || parseBudgetAmount(item.amount) === null)) {
      setError('Укажи название и неотрицательную сумму каждой позиции (до 5 знаков после запятой).');
      return;
    }
    const items = candidates.map(item => ({ ...item, label: item.label.trim(),
      amount: parseBudgetAmount(item.amount)!, category: item.category?.trim() || null }));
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
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-xl font-bold" id="monthly-budget-editor">{draft.previous ? 'Редактировать бюджет' : 'Спланировать бюджет'}</h2>
          <button className="btn-ghost" aria-label="Закрыть" type="button" onClick={close} disabled={saving}><X size={18} /></button>
        </div>
        <fieldset className="space-y-3" disabled={saving}>
          <label className="block max-w-xs text-sm">Месяц и год<input className="input" type="month" required
            readOnly={Boolean(draft.previous)} value={draft.month} onChange={e => setDraft({ ...draft, month: e.target.value })} /></label>
          <div className="space-y-2">
            <h3 className="font-semibold">Позиции</h3>
            <datalist id="budget-category-suggestions">{categories.map(category => <option key={category} value={category} />)}</datalist>
            {draft.items.map((item, i) => <div key={item.id} className="rounded-lg border border-border p-2 grid grid-cols-2 md:grid-cols-[minmax(0,2fr)_1fr_minmax(0,1.4fr)_1fr_auto] gap-2 items-end">
              <label className="text-xs">Название<input className="input" value={item.label}
                placeholder="Например, аренда" aria-label={`Название позиции ${i + 1}`} onChange={e => changeItem(item.id, { label: e.target.value })} /></label>
              <label className="text-xs">Тип<select className="input" aria-label={`Тип позиции ${i + 1}`} value={item.kind}
                onChange={e => changeItem(item.id, { kind: e.target.value as BudgetItem['kind'] })}>
                <option value="expense">Расход</option><option value="income">Доход</option>
              </select></label>
              <label className="text-xs">Категория<input className="input" list="budget-category-suggestions"
                aria-label={`Категория позиции ${i + 1}`} value={item.category ?? ''} onChange={e => changeItem(item.id, { category: e.target.value })} /></label>
              <label className="text-xs">Сумма, ₽<input className="input" inputMode="decimal"
                aria-label={`Сумма позиции ${i + 1}`} value={item.amount} onChange={e => changeItem(item.id, { amount: e.target.value })} /></label>
              <button className="btn-ghost self-end" type="button" aria-label={`Удалить позицию ${i + 1}`}
                onClick={() => setDraft(d => d && { ...d, items: d.items.filter(v => v.id !== item.id) })}><X size={16} /></button>
            </div>)}
            <button className="btn-secondary" type="button"
              onClick={() => setDraft(d => d && { ...d, items: [...d.items, emptyItem()] })}><Plus size={16} /> Добавить позицию</button>
          </div>
          <label className="block text-sm">Комментарий<textarea className="input" rows={2} value={draft.notes}
            onChange={e => setDraft({ ...draft, notes: e.target.value })} /></label>
        </fieldset>
        {draftTotals && <p className="text-sm tabular-nums">Доходы: {money(draftTotals.income)} · Расходы: {money(draftTotals.expense)} · Остаток: {money(draftTotals.income - draftTotals.expense)}</p>}
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        <footer className="flex flex-wrap justify-end gap-2">
          <button className="btn-secondary" type="button" onClick={close} disabled={saving}>Отмена</button>
          <button className="btn-primary" type="submit" disabled={saving}>{saving ? 'Сохранение…' : 'Сохранить бюджет'}</button>
        </footer>
      </form>}
    </dialog>
  </section>;
}
