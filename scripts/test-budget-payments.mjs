// Run with Node.js 22.18+ (native TypeScript stripping).
import assert from 'node:assert/strict';
import { paymentTotals, plannedTotals } from '../src/lib/monthlyBudgets.ts';

const legacy = { id: 'rent', label: 'Аренда', kind: 'expense', amount: '12000' };
const marked = { id: 'phone', label: 'Связь', kind: 'expense', amount: '550.12567',
  paymentDate: '2026-12-19', isPaid: true };
const income = { id: 'salary', label: 'Зарплата', kind: 'income', amount: '40000',
  paymentDate: '2026-12-25', isPaid: true };
const items = [legacy, marked, income];

assert.deepEqual(paymentTotals(items), { paid: 550.12567, remaining: 12000 });
assert.deepEqual(plannedTotals(items), { income: 40000, expense: 12550.12567 });
assert.deepEqual(paymentTotals([{ ...legacy, isPaid: true }]), { paid: 12000, remaining: 0 });
assert.deepEqual(paymentTotals([]), { paid: 0, remaining: 0 });
console.log('PASS budget payments, legacy items, and separate income');
