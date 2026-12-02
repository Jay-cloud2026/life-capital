import type { FinanceData } from '../domain/finance'
import { annualPayroll, payrollFields, payrollKey, payrollKinds, type PayrollField, type PayrollRecord, type PayrollValues } from '../domain/payroll'

function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('금융 설정 구조가 올바르지 않습니다.')
  return value as Record<string, unknown>
}
function text(value: unknown, max = 100): string {
  if (typeof value !== 'string' || value.length > max) throw new Error('금융 설정의 텍스트를 확인하세요.')
  return value
}
function num(value: unknown, max = 1e14, min = 0, integer = true): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isSafeInteger(value))) {
    throw new Error('금융 설정의 숫자 범위를 확인하세요.')
  }
  return value
}
function nullable(value: unknown, max = 1e14, integer = true) { return value === null ? null : num(value, max, 0, integer) }
function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('금융 설정의 선택값을 확인하세요.')
  return value
}
function option<T extends string>(value: unknown, options: readonly T[]): T {
  if (!options.includes(value as T)) throw new Error('지원하지 않는 금융 계산 방식입니다.')
  return value as T
}
export function validMonth(value: string): boolean { return /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && Number(value.slice(0, 4)) >= 1900 }
export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !validMonth(value.slice(0, 7))) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}
function month(value: unknown): string {
  const result = text(value, 7)
  if (!validMonth(result)) throw new Error('금융 설정의 월이 올바르지 않습니다.')
  return result
}
function date(value: unknown): string {
  const result = text(value, 10)
  if (!validDate(result)) throw new Error('금융 설정의 날짜가 올바르지 않습니다.')
  return result
}
function list<T>(value: unknown, max: number, parse: (raw: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(value) || value.length > max) throw new Error('금융 항목 개수 제한을 초과했습니다.')
  const ids = new Set<string>()
  return value.map(item => {
    const raw = obj(item)
    const id = text(raw.id)
    if (!id || ids.has(id)) throw new Error('금융 항목 ID가 비어 있거나 중복되었습니다.')
    ids.add(id)
    return parse(raw)
  })
}

export function parseFinance(value: unknown): FinanceData {
  const f = obj(value)
  const s = obj(f.salary)
  const result: FinanceData = {
    enabled: bool(f.enabled),
    expenseMode: option(f.expenseMode, ['profile', 'items']),
    salary: {
      mode: option(s.mode, ['direct', 'gross', 'detailed', 'annual', 'monthly', 'hourly']),
      ...(s.annualGross === undefined ? {} : { annualGross: nullable(s.annualGross) }),
      ...(s.hourlySource === undefined ? {} : { hourlySource: option(s.hourlySource, ['direct', 'derived'] as const) }),
      ...(s.includesWork === undefined ? {} : { includesWork: bool(s.includesWork) }),
      ...(s.applyRules === undefined ? {} : { applyRules: bool(s.applyRules) }),
      monthlyGross: nullable(s.monthlyGross), baseSalary: nullable(s.baseSalary),
      ordinaryWage: nullable(s.ordinaryWage), ordinaryHourly: nullable(s.ordinaryHourly),
      standardHours: nullable(s.standardHours, 744, false),
      monthlyDeductions: nullable(s.monthlyDeductions),
      deductionMode: option(s.deductionMode, ['total', 'items', 'percent']),
      ...(s.deductionPercent === undefined ? {} : { deductionPercent: nullable(s.deductionPercent, 100, false) }),
      deductionItems: list(s.deductionItems, 100, d => ({ id: text(d.id), name: text(d.name), amount: nullable(d.amount) })),
      extraDeductionPercent: nullable(s.extraDeductionPercent, 100, false),
      directIncludesExtras: bool(s.directIncludesExtras),
      monthlyWorkLimit: nullable(s.monthlyWorkLimit, 744, false),
      bonusScenario: option(s.bonusScenario, ['conservative', 'neutral', 'optimistic']),
      rules: list(s.rules, 100, r => ({
        id: text(r.id), name: text(r.name), basis: option(r.basis, ['fixed', 'hourly', 'basePercent', 'annualPercent']),
        value: nullable(r.value, r.basis === 'basePercent' || r.basis === 'annualPercent' ? 10000 : 1e14, r.basis === 'fixed' || r.basis === 'hourly'),
        hours: nullable(r.hours, 744, false), taxFree: bool(r.taxFree),
        ...(r.includedInBase === undefined ? {} : { includedInBase: bool(r.includedInBase) }),
        ...(r.growsWithSalary === undefined ? {} : { growsWithSalary: bool(r.growsWithSalary) }),
      })),
      workTypes: list(s.workTypes, 50, t => ({
        id: text(t.id), name: text(t.name), hourlyBase: nullable(t.hourlyBase),
        premiumPercent: nullable(t.premiumPercent, 1000, false),
        overlapPercent: num(t.overlapPercent, 1000, 0, false), stackPremiums: bool(t.stackPremiums),
        legalPremiumPercent: nullable(t.legalPremiumPercent, 1000, false),
        ...(t.thresholdHours === undefined ? {} : { thresholdHours: num(t.thresholdHours, 744, 0, false) }),
        ...(t.premiumOnly === undefined ? {} : { premiumOnly: bool(t.premiumOnly) }),
      })),
      workEntries: list(s.workEntries, 5000, e => ({
        id: text(e.id), date: date(e.date), typeId: text(e.typeId), hours: num(e.hours, 24, 0.01, false), payMonth: month(e.payMonth),
      })),
      bonuses: list(s.bonuses, 500, b => ({
        id: text(b.id), name: text(b.name), payMonth: month(b.payMonth),
        basis: option(b.basis, ['fixed', 'basePercent', 'annualPercent']),
        conservative: nullable(b.conservative, b.basis === 'fixed' ? 1e14 : 10000, b.basis === 'fixed'),
        neutral: nullable(b.neutral, b.basis === 'fixed' ? 1e14 : 10000, b.basis === 'fixed'),
        optimistic: nullable(b.optimistic, b.basis === 'fixed' ? 1e14 : 10000, b.basis === 'fixed'),
        withholdingPercent: nullable(b.withholdingPercent, 100, false),
        probabilityPercent: nullable(b.probabilityPercent, 100, false), confirmed: bool(b.confirmed),
        ...(b.includedInBase === undefined ? {} : { includedInBase: bool(b.includedInBase) }),
      })),
    },
    flows: list(f.flows, 2000, i => ({
      id: text(i.id), name: text(i.name), kind: option(i.kind, ['income', 'expense']), category: text(i.category),
      amount: num(i.amount), costs: num(i.costs), tax: num(i.tax), hours: num(i.hours, 744, 0, false),
      inKind: bool(i.inKind), replacementCost: num(i.replacementCost),
      frequency: option(i.frequency, ['monthly', 'yearly', 'once']),
      startMonth: month(i.startMonth), endMonth: i.endMonth === null ? null : month(i.endMonth),
      annualGrowthPercent: num(i.annualGrowthPercent, 1000, -99, false),
      ...(i.growthSource === undefined ? {} : { growthSource: option(i.growthSource, ['custom', 'inflation', 'rent'] as const) }),
      ...(i.startDate === undefined ? {} : { startDate: date(i.startDate) }),
      ...(i.endDate === undefined ? {} : { endDate: i.endDate === null ? null : date(i.endDate) }),
      ...(i.linkedLoanId === undefined ? {} : { linkedLoanId: i.linkedLoanId === null ? null : text(i.linkedLoanId) }),
      ...(i.linkedPropertyId === undefined ? {} : { linkedPropertyId: i.linkedPropertyId === null ? null : text(i.linkedPropertyId) }),
    })),
    cashRecords: list(f.cashRecords, 5000, r => ({
      id: text(r.id), date: date(r.date), kind: option(r.kind, ['income', 'expense']), category: text(r.category),
      amount: num(r.amount), note: text(r.note, 300),
      ...(r.transfer === undefined ? {} : { transfer: option(r.transfer, ['principal', 'deposit', 'saving', 'investment'] as const) }),
    })),
  }
  const types = new Set(result.salary.workTypes.map(t => t.id))
  if (f.payroll !== undefined) {
    if (!Array.isArray(f.payroll) || f.payroll.length > 1200) throw new Error('급여 서류 기록 개수를 확인하세요.')
    const seen = new Set<string>(), hashes = new Set<string>()
    result.payroll = f.payroll.map(item => {
      const raw = obj(item)
      const kind = option(raw.kind, Object.keys(payrollKinds) as PayrollRecord['kind'][])
      const period = text(raw.period, 7)
      const fingerprint = text(raw.fingerprint, 64)
      const key = payrollKey({ kind, period })
      if (!(annualPayroll(kind) ? /^(19|20)\d{2}$/.test(period) : validMonth(period)) || !/^[0-9a-f]{64}$/.test(fingerprint) || seen.has(key) || hashes.has(fingerprint)) {
        throw new Error('급여 서류의 기간 또는 중복 기록을 확인하세요.')
      }
      seen.add(key); hashes.add(fingerprint)
      const values: PayrollValues = {}
      const input = obj(raw.values)
      for (const field of Object.keys(payrollFields) as PayrollField[]) {
        if (!Object.hasOwn(input, field)) continue
        const signed = ['deductions', 'incomeTax', 'localTax', 'pension', 'health', 'care', 'employment', 'industrial'].includes(field)
        if (field === 'contractAnnual' && kind !== 'contract' || field === 'annualGross' && kind !== 'withholding') throw new Error('계약 연봉과 연간 총급여는 서류 종류를 구분해 등록하세요.')
        values[field] = num(input[field], 1e14, signed ? -1e14 : 0)
      }
      if (!Object.keys(values).length) throw new Error('저장할 급여 항목을 하나 이상 확인하세요.')
      return { kind, period, fingerprint, values }
    })
  }
  if (s.monthlyWork !== undefined) {
    if (!Array.isArray(s.monthlyWork) || s.monthlyWork.length > 1200) throw new Error('월별 근무 기록 개수 제한을 초과했습니다.')
    const months = new Set<string>()
    result.salary.monthlyWork = s.monthlyWork.map(value => {
      const raw = obj(value)
      const key = month(raw.month)
      if (months.has(key)) throw new Error('같은 월의 근무 합계를 중복 등록할 수 없습니다.')
      months.add(key)
      const extra = Object.fromEntries(Object.entries(obj(raw.extra)).map(([id, value]) => {
        if (!types.has(id)) throw new Error('근무 유형을 찾을 수 없습니다.')
        return [id, num(value, 744, 0, false)]
      }))
      const regularHours = nullable(raw.regularHours, 744, false)
      const total = Object.values(extra).reduce((sum, value) => sum + value, regularHours ?? 0)
      if (total > 744 + 1e-8) throw new Error('월 근무시간 합계는 744시간을 넘을 수 없습니다.')
      return { month: key, regularHours, extra }
    })
  }
  const hours = new Map<string, number>()
  for (const e of result.salary.workEntries) {
    if (!types.has(e.typeId)) throw new Error('근무 유형을 찾을 수 없습니다.')
    const total = (hours.get(e.date) ?? 0) + e.hours
    if (total > 24) throw new Error('하루 근무시간 합계는 24시간을 넘을 수 없습니다. 중복 시간을 확인하세요.')
    hours.set(e.date, total)
  }
  for (const item of result.flows) {
    if (item.endMonth && item.endMonth < item.startMonth) throw new Error('종료 월이 시작 월보다 빠릅니다.')
    if (item.startDate && item.startDate.slice(0, 7) !== item.startMonth ||
      item.endDate && (item.endDate.slice(0, 7) !== item.endMonth || item.startDate && item.endDate < item.startDate)) {
      throw new Error('지급 시작일과 종료일을 확인하세요.')
    }
  }
  return result
}
