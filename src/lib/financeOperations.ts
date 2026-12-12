import type { Account, Transaction } from '../types/models';

export const operationTitle: Record<Transaction['tx_type'], string> = {
  expense: 'Расход',
  income: 'Доход',
  transfer: 'Между счетами',
  currency_exchange: 'Обмен валют',
  adjustment: 'Финансовая операция',
};

export function roundDecimal(value: number, places: number): number {
  const factor = 10 ** places;
  return Math.sign(value) * Math.round((Math.abs(value) + Number.EPSILON) * factor) / factor;
}

// Accept an ordinary decimal, including a Russian comma; reject silently rounded input.
export function parseDecimal(input: string, places: number): number {
  const clean = input.trim().replace(',', '.');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(clean) ||
      (clean.split('.')[1]?.length ?? 0) > places) return NaN;
  const number = Number(clean);
  return Number.isSafeInteger(Math.round(number * 10 ** places)) ? number : NaN;
}

// Quantity is stored in thousandths and receipt unit prices in 10^-8 currency
// units. Multiply those exact integers before rounding the line once to cents.
export function receiptLineCents(quantity: number, unitPrice: number): number {
  const q = Math.round(Number(quantity) * 1e3);
  const p = Math.round(Number(unitPrice) * 1e8);
  if (!Number.isSafeInteger(q) || !Number.isSafeInteger(p)) return NaN;
  const product = BigInt(q) * BigInt(p);
  const minorDivisor = 1_000_000_000n;
  return Math.sign(Number(product)) * Number(((product < 0n ? -product : product) + minorDivisor / 2n) / minorDivisor);
}

export const money = (value: number, maximumFractionDigits = 5) =>
  Number(value).toLocaleString('ru-RU', { maximumFractionDigits });
export const categoryKey = (name?: string | null) => name?.trim().toLocaleLowerCase('ru-RU') || '';

export function transactionEffect(
  tx: Pick<Transaction, 'tx_type'|'amount'|'target_amount'|'from_account_id'|'to_account_id'>, id: string,
) {
  const amount = Number(tx.amount);
  let delta = 0;
  if (tx.from_account_id === id && tx.tx_type !== 'income') {
    // A neutral adjustment applies the signed amount directly to its only account.
    delta += tx.tx_type === 'adjustment' ? amount : -amount;
  }
  if (tx.to_account_id === id && tx.tx_type !== 'expense' && tx.tx_type !== 'adjustment') {
    delta += Number(tx.tx_type === 'currency_exchange' ? tx.target_amount ?? tx.amount : tx.amount);
  }
  return delta;
}

export function expenseHistory(transactions: Transaction[], accounts: Account[], now = new Date()) {
  const months = Array.from({length: 6}, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
    return {
      key: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'),
      label: new Intl.DateTimeFormat('ru-RU', { month: 'short', year: 'numeric' }).format(d),
    };
  });
  const rates = new Map(accounts.map(a => [a.id, Number(a.fx_rate_to_rub)]));
  const conversions = new Map<string, number>();
  accounts.forEach(a => {
    const rate = Number(a.fx_rate_to_rub);
    if (rate > 0 && !conversions.has(a.currency)) conversions.set(a.currency, rate);
  });
  const totals = new Map<string, number[]>();
  let unavailableRate = 0;
  for (const t of transactions) {
    if (t.is_deleted || t.tx_type !== 'expense') continue;
    const d = new Date(t.occurred_at);
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    const i = months.findIndex(m => m.key === key);
    if (i < 0) continue;
    const rate = t.currency === 'RUB' ? 1 : rates.get(t.from_account_id || '') || conversions.get(t.currency);
    if (!rate || rate <= 0) { unavailableRate++; continue; }
    const name = categoryKey(t.category);
    const row = totals.get(name) ?? [0, 0, 0, 0, 0, 0];
    row[i] += Number(t.amount) * rate;
    totals.set(name, row);
  }
  return {months, totals, unavailableRate};
}
