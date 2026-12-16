import type { Account, MonthlyBudget, Transaction } from '../types/models';

export type BudgetItem = MonthlyBudget['items'][number];
export type BudgetTotals = { income: number; expense: number };

export const monthOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

export const isBudgetMonth = (month: string) => /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month);

export function parseBudgetAmount(input: string) {
  const value = input.trim().replace(/[,]/g, '.');
  if (!/^\d{1,10}(\.\d{1,5})?$/.test(value)) return null;
  return value;
}

export function plannedTotals(items: readonly BudgetItem[]): BudgetTotals {
  return items.reduce((total, item) => {
    const amount = Number(item.amount);
    if (Number.isFinite(amount)) total[item.kind] += amount;
    return total;
  }, { income: 0, expense: 0 });
}

export function actualTotals(transactions: readonly Transaction[], accounts: readonly Account[]) {
  const rates = new Map(accounts.map(account => [account.id, account]));
  const periods = new Map<string, BudgetTotals & { included: number; missingRate: number }>();
  for (const transaction of transactions) {
    const kind = transaction.tx_type;
    if (transaction.is_deleted || (kind !== 'income' && kind !== 'expense')) continue;
    const date = new Date(transaction.occurred_at);
    const amount = Number(transaction.amount);
    if (!Number.isFinite(date.getTime()) || !Number.isFinite(amount)) continue;
    const period = monthOf(date);
    const values = periods.get(period) ?? { income: 0, expense: 0, included: 0, missingRate: 0 };
    const account = rates.get((kind === 'income' ? transaction.to_account_id : transaction.from_account_id) ?? '');
    if (transaction.currency === 'RUB') { values[kind] += amount; values.included++; }
    else if (account && account.currency === transaction.currency && Number(account.fx_rate_to_rub) > 0 && Number.isFinite(Number(account.fx_rate_to_rub))) {
      values[kind] += amount * Number(account.fx_rate_to_rub);
      values.included++;
    } else values.missingRate++;
    periods.set(period, values);
  }
  return periods;
}

// Two devices creating the same month choose the same cloud primary key.
export async function budgetIdForMonth(userId: string, month: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest(
    'SHA-256', new TextEncoder().encode('life-os:budget:' + userId + ':' + month),
  ));
  bytes[6] = (bytes[6] & 0x0f) | 0x80; // UUIDv8 (application-defined UUID)
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** An income receipt is not an expense payment. Legacy rows are unpaid. */
export function paymentTotals(items: readonly BudgetItem[]) {
  return items.reduce((total, item) => {
    const amount = Number(item.amount);
    if (item.kind === 'expense' && Number.isFinite(amount)) {
      if (item.isPaid === true) total.paid += amount;
      else total.remaining += amount;
    }
    return total;
  }, { paid: 0, remaining: 0 });
}
