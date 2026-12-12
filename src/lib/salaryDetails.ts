import type { SalaryLog } from '../types/models';

export type SalaryDetails = {
  calculation_date?: string | null;
  semiannual_bonus?: number | null;
  annual_bonus?: number | null;
  fezp_bonus?: number | null;
  payroll_gross?: number | null;
  salary_paid?: number | null;
  vacation_paid?: number | null;
  itbm_cash?: number | null;
  main_income?: number | null;
  bonus_income?: number | null;
  total_days?: number | null;
  total_hours?: number | null;
  worked_days?: number | null;
  worked_hours?: number | null;
  leave_days?: number | null;
  net_total_is_calculated?: boolean | null;
};

export type SalaryRow = SalaryLog & SalaryDetails;
export type SalaryDraft = Pick<SalaryLog,
  'period_month' | 'base_salary' | 'other_adjustments' | 'bonuses' | 'vacation_pay' |
  'ndfl_tax' | 'advance_payment' | 'net_total' | 'note'> & SalaryDetails;

export const accruedFields = [
  ['base_salary', 'Оклад (с учётом перс. коэфф.)'],
  ['other_adjustments', 'ОЦО (надбавка)'],
  ['semiannual_bonus', 'Полугодовая премия'],
  ['annual_bonus', 'Годовая премия'],
  ['fezp_bonus', 'Премия (ФЭЗП)'],
  ['vacation_pay', 'Отпускные'],
  ['payroll_gross', 'Всего начислено'],
  ['ndfl_tax', 'Налог НДФЛ (13%)'],
] as const;

export const paidFields = [
  ['advance_payment', 'Аванс (выплаченный 25-го)'],
  ['salary_paid', 'Зарплата (выплаченная 10-го)'],
  ['vacation_paid', 'Отпускные (выплаченные)'],
  ['itbm_cash', 'Доплата от ИТБМ (наличка)'],
  ['net_total', 'Общий чистый доход за месяц'],
  ['main_income', 'Основной доход'],
  ['bonus_income', 'Премиальная часть дохода'],
] as const;

export const timeFields = [
  ['total_days', 'Дней всего'],
  ['total_hours', 'Часов всего'],
  ['worked_days', 'Дней факт'],
  ['worked_hours', 'Час. факт'],
  ['leave_days', 'Отпуск, дни'],
] as const;

export const amountFields = [...accruedFields, ...paidFields, ...timeFields] as const;
export const legacyFields = ['base_salary','other_adjustments','bonuses','vacation_pay','ndfl_tax','advance_payment'] as const;
export const optionalFields = ['semiannual_bonus','annual_bonus','fezp_bonus','payroll_gross','salary_paid','vacation_paid','itbm_cash','main_income','bonus_income','total_days','total_hours','worked_days','worked_hours','leave_days'] as const;
export type AmountKey = typeof amountFields[number][0] | 'bonuses';

export const n = (v: unknown) => Number(v ?? 0);
export const cents = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
export const premium = (r: SalaryDraft) => n(r.bonuses) + n(r.semiannual_bonus) + n(r.annual_bonus) + n(r.fezp_bonus);
export const accrued = (r: SalaryDraft) => cents(n(r.base_salary) + n(r.other_adjustments) + premium(r) + n(r.vacation_pay));
export const gross = (r: SalaryDraft) => r.payroll_gross ?? accrued(r);
export const netEstimate = (r: SalaryDraft) => cents(gross(r) - n(r.ndfl_tax) + n(r.itbm_cash));
export function workRatio(workedHours?: number | null, totalHours?: number | null, workedDays?: number | null, totalDays?: number | null) {
  if (workedHours != null && Number.isFinite(workedHours) && workedHours >= 0 && totalHours != null && Number.isFinite(totalHours) && totalHours > 0) {
    return { ratio: workedHours / totalHours, basis: 'часам' };
  }
  if (workedDays != null && Number.isFinite(workedDays) && workedDays >= 0 && totalDays != null && Number.isFinite(totalDays) && totalDays > 0) {
    return { ratio: workedDays / totalDays, basis: 'дням' };
  }
  return null;
}

export function forecastPay(base: number, adjustment: number, bonus: number, ratio: number, taxRate: number, leaveDays: number | null, leaveRate: number | null) {
  const retain = 1 - Math.min(100, Math.max(0, taxRate)) / 100;
  const baseGross = cents(base * ratio);
  const fixedGross = cents((base + adjustment) * ratio);
  const withBonus = cents(fixedGross + bonus);
  const leaveGross = leaveDays != null && leaveRate != null ? cents(leaveDays * leaveRate) : null;
  return {
    base: cents(baseGross * retain), fixed: cents(fixedGross * retain), withBonus: cents(withBonus * retain),
    leaveGross, leaveNet: leaveGross == null ? null : cents(leaveGross * retain),
    total: cents((withBonus + (leaveGross ?? 0)) * retain),
  };
}

export function validPeriod(value: string) {
  return /^\d{4}-(0[1-9]|1[0-2])-01$/.test(value) && !value.startsWith('0000');
}
export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const d = new Date(value + 'T00:00:00Z');
  return Number.isFinite(d.valueOf()) && d.toISOString().slice(0,10) === value;
}

export function parseSalaryHistory(raw: unknown): SalaryDraft[] {
  if (!Array.isArray(raw)) throw Error('Ожидается JSON-массив.');
  const seen = new Set<string>();
  return raw.map((item: unknown) => {
    if (!item || typeof item !== 'object') throw Error('Ожидается запись расчётного листка.');
    const r = item as Record<string, unknown>;
    if (typeof r.period_month !== 'string' || !validPeriod(r.period_month) || seen.has(r.period_month)) throw Error('Некорректный или повторяющийся месяц.');
    seen.add(r.period_month);
    const amount = (k: string, max = 9_999_999_999.99) => {
      const v = r[k];
      if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > max || (k !== 'other_adjustments' && v < 0) || Math.abs(v - cents(v)) > 1e-7) throw Error('Некорректное поле: ' + k);
      return v;
    };
    const d: SalaryDraft = {
      period_month: r.period_month, base_salary: amount('base_salary'), other_adjustments: amount('other_adjustments'),
      bonuses: r.bonuses == null ? 0 : amount('bonuses'), vacation_pay: amount('vacation_pay'),
      ndfl_tax: amount('ndfl_tax'), advance_payment: amount('advance_payment'), net_total: amount('net_total'),
      note: typeof r.note === 'string' ? r.note : '',
    };
    if (r.calculation_date != null) {
      if (typeof r.calculation_date !== 'string' || !validDate(r.calculation_date)) throw Error('Некорректная дата расчёта.');
      d.calculation_date = r.calculation_date;
    }
    if ('net_total_is_calculated' in r && r.net_total_is_calculated != null) {
      if (typeof r.net_total_is_calculated !== 'boolean') throw Error('Некорректный режим расчёта чистого дохода.');
      d.net_total_is_calculated = r.net_total_is_calculated;
    }
    for (const k of optionalFields) {
      if (k in r) d[k] = r[k] == null ? null : amount(k, timeFields.some(([f]) => f === k) ? 999_999.99 : undefined);
    }
    return d;
  });
}
