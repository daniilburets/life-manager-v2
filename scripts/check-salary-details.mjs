import assert from 'node:assert/strict';
import { accrued, forecastPay, gross, netEstimate, parseSalaryHistory, premium, validDate, workRatio } from '../src/lib/salaryDetails.ts';

const historical = {
  period_month: '2026-10-01', base_salary: 100, other_adjustments: 20, bonuses: 30,
  vacation_pay: 10, ndfl_tax: 16, advance_payment: 50, net_total: 137, note: 'Импорт',
};
const [old] = parseSalaryHistory([historical]);
assert.deepEqual(old, historical);
assert.equal(premium(old), 30);
assert.equal(gross(old), 160);
assert.equal(old.net_total, 137); // Imported amount is never automatically replaced.
const revised = {...historical, period_month:'2026-11-01', bonuses: 0, calculation_date:'2026-12-10',
  semiannual_bonus:10, annual_bonus:20, fezp_bonus:3, payroll_gross:170,
  salary_paid:87, vacation_paid:4, itbm_cash:2, main_income:100, bonus_income:30,
  total_days:20, worked_days:10, total_hours:160, worked_hours:82, leave_days:2};
assert.deepEqual(parseSalaryHistory([revised])[0], revised);
assert.equal(premium(revised), 33);
assert.equal(accrued(revised), 163);
assert.equal(netEstimate(revised),156);
assert.throws(()=>parseSalaryHistory([historical,historical]), /повторяющийся/);
assert.throws(()=>parseSalaryHistory([{...historical,total_hours: 10_000_000}]), /total_hours/);
assert.equal(validDate('2025-02-29'), false);
assert.equal(validDate('2024-02-29'), true);
assert.deepEqual(workRatio(82,160,10,20), {ratio:.5125,basis:'часам'});
assert.deepEqual(workRatio(null,160,10,20), {ratio:.5,basis:'дням'});
assert.deepEqual(workRatio(0,160,10,20), {ratio:0,basis:'часам'});
assert.equal(workRatio(10,0,null,20), null);
assert.deepEqual(forecastPay(1000,200,100,.5,13,2,100), {
  base:435, fixed:522, withBonus:609, leaveGross:200, leaveNet:174, total:783,
});
assert.equal(forecastPay(1000,200,100,.5,13,2,null).leaveNet,null);
console.log('salary: legacy/new import, totals, prorating and leave scenarios passed');
