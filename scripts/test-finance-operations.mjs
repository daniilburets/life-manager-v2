// Run with Node.js 22.18+ (native TypeScript stripping).
import assert from 'node:assert/strict';
import { transactionEffect, expenseHistory, parseDecimal, receiptLineCents } from '../src/lib/financeOperations.ts';

assert.equal(parseDecimal('-1,23456', 5), -1.23456);
assert.ok(Number.isNaN(parseDecimal('0.123456', 5)));
assert.ok(Number.isNaN(parseDecimal('1e3', 5)));
assert.equal(receiptLineCents(1, 567), 56700);
assert.equal(receiptLineCents(300, 1.89), 56700);
assert.equal(receiptLineCents(300, 1.92333333), 57700);
assert.equal(receiptLineCents(1, 10.075), 1008);

const tx = { tx_type: 'adjustment', amount: -1.23456, from_account_id: 'a' };
assert.equal(transactionEffect(tx, 'a'), -1.23456);
assert.equal(transactionEffect({ ...tx, tx_type: 'expense' }, 'a'), 1.23456);
assert.equal(transactionEffect({ ...tx, tx_type: 'income', to_account_id: 'b' }, 'b'), -1.23456);
const exchange = { ...tx, tx_type: 'currency_exchange', to_account_id: 'b', target_amount: -0.12345 };
assert.equal(transactionEffect(exchange, 'a'), 1.23456);
assert.equal(transactionEffect(exchange, 'b'), -0.12345);

const expenses = [
  { tx_type:'expense', occurred_at:'2026-08-08T12:00:00Z', amount:5.2, currency:'USD', from_account_id:'a', category:'Расходники' },
  { tx_type:'expense', occurred_at:'2026-08-08T12:00:00Z', amount:-1, currency:'USD', from_account_id:'a', category:'РАСХОДНИКИ' },
  { tx_type:'expense', occurred_at:'2026-12-08T12:00:00Z', amount:567, currency:'RUB', category:'Чек', receipt_id:'r' },
  { tx_type:'adjustment', occurred_at:'2026-12-08T12:00:00Z', amount:99, currency:'RUB', category:'чек' },
];
const h = expenseHistory(expenses, [{id:'a',currency:'USD',fx_rate_to_rub:100}], new Date('2026-12-08T12:00:00Z'));
assert.deepEqual(h.months.map(m => m.key), ['2026-07','2026-08','2026-09','2026-10','2026-11','2026-12']);
assert.deepEqual(h.totals.get('расходники'), [0,420,0,0,0,0]);
assert.deepEqual(h.totals.get('чек'), [0,0,0,0,0,567]);
console.log('PASS signed operations, receipt precision, and expense history');

// All operation types can contribute categories, without mixing their totals.
const { operationCategories, operationCategoryHistory, operationCategoryKey } = await import('../src/lib/financeOperations.ts');
const now = new Date('2026-12-08T12:00:00Z');
const operations = [...expenses,
  { tx_type:'income', occurred_at:'2026-12-08T12:00:00Z', amount:12, currency:'USD', to_account_id:'b', category:'Зарплата' },
  { tx_type:'income', occurred_at:'2026-12-08T12:00:00Z', amount:10, currency:'RUB', category:'ЧЕК' },
  { tx_type:'income', occurred_at:'2025-01-08T12:00:00Z', amount:7, currency:'RUB', category:'Старый доход' },
  { tx_type:'transfer', occurred_at:'2026-12-08T12:00:00Z', amount:20, currency:'RUB', category:'Переводы' },
  { tx_type:'currency_exchange', occurred_at:'2026-12-08T12:00:00Z', amount:200, target_amount:2, currency:'RUB', category:'Обмен' },
  { tx_type:'adjustment', occurred_at:'2026-12-08T12:00:00Z', amount:-5, currency:'RUB', category:'Коррекция' },
  { tx_type:'income', occurred_at:'2026-12-08T12:00:00Z', amount:999, currency:'RUB', category:'Удалённая', is_deleted:true },
  { tx_type:'income', occurred_at:'2026-12-08T12:00:00Z', amount:13, currency:'RUB', category:null },
];
const registry = [{id:'saved',name:'Расходники'}, {id:'unused',name:'Новая категория'}, {name:'Удалённая из справочника',is_deleted:true}];
const categoryList = operationCategories(operations, registry);
const byKey = new Map(categoryList.map(c => [c.key,c]));
assert.equal(byKey.get('зарплата').name, 'Зарплата');
assert.deepEqual(byKey.get('чек').types.sort(), ['adjustment','expense','income']);
assert.equal(byKey.get('расходники').record.id,'saved');
assert.ok(byKey.has('старый доход'));
assert.deepEqual(byKey.get('новая категория').types, []);
assert.ok(!byKey.has('удалённая') && !byKey.has('удалённая из справочника') && !byKey.has(''));
const all = operationCategoryHistory(operations, [
  {id:'a',currency:'USD',fx_rate_to_rub:100},
  {id:'b',currency:'USD',fx_rate_to_rub:90},
], now);
const monthly = (type, name) => all.totals.get(operationCategoryKey(type,name))?.at(-1);
assert.equal(monthly('income','Зарплата'),1080); // destination account rate
assert.equal(monthly('expense','чек'),567);
assert.equal(monthly('income','чек'),10);
assert.equal(monthly('adjustment','чек'),99);
assert.equal(monthly('transfer','переводы'),20);
assert.equal(monthly('currency_exchange','обмен'),200); // source side only
assert.equal(monthly('adjustment','коррекция'),-5);
assert.equal(monthly('income',null),13);
assert.equal(monthly('income','старый доход'),undefined);
assert.equal(monthly('income','удалённая'),undefined);
console.log('PASS all operation categories, separate type totals and income FX conversion');
