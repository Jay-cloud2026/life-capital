import type { FinanceData } from '../domain/finance'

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
      mode: option(s.mode, ['direct', 'gross', 'detailed']),
      monthlyGross: nullable(s.monthlyGross), baseSalary: nullable(s.baseSalary),
      ordinaryWage: nullable(s.ordinaryWage), ordinaryHourly: nullable(s.ordinaryHourly),
      standardHours: nullable(s.standardHours, 744, false),
      monthlyDeductions: nullable(s.monthlyDeductions),
      deductionMode: option(s.deductionMode, ['total', 'items']),
      deductionItems: list(s.deductionItems, 100, d => ({ id: text(d.id), name: text(d.name), amount: nullable(d.amount) })),
      extraDeductionPercent: nullable(s.extraDeductionPercent, 100, false),
      directIncludesExtras: bool(s.directIncludesExtras),
      monthlyWorkLimit: nullable(s.monthlyWorkLimit, 744, false),
      bonusScenario: option(s.bonusScenario, ['conservative', 'neutral', 'optimistic']),
      rules: list(s.rules, 100, r => ({
        id: text(r.id), name: text(r.name), basis: option(r.basis, ['fixed', 'hourly', 'basePercent', 'annualPercent']),
        value: nullable(r.value, r.basis === 'basePercent' || r.basis === 'annualPercent' ? 10000 : 1e14, r.basis === 'fixed' || r.basis === 'hourly'),
        hours: nullable(r.hours, 744, false), taxFree: bool(r.taxFree),
      })),
      workTypes: list(s.workTypes, 50, t => ({
        id: text(t.id), name: text(t.name), hourlyBase: nullable(t.hourlyBase),
        premiumPercent: nullable(t.premiumPercent, 1000, false),
        overlapPercent: num(t.overlapPercent, 1000, 0, false), stackPremiums: bool(t.stackPremiums),
        legalPremiumPercent: nullable(t.legalPremiumPercent, 1000, false),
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
      })),
    },
    flows: list(f.flows, 2000, i => ({
      id: text(i.id), name: text(i.name), kind: option(i.kind, ['income', 'expense']), category: text(i.category),
      amount: num(i.amount), costs: num(i.costs), tax: num(i.tax), hours: num(i.hours, 744, 0, false),
      inKind: bool(i.inKind), replacementCost: num(i.replacementCost),
      frequency: option(i.frequency, ['monthly', 'yearly', 'once']),
      startMonth: month(i.startMonth), endMonth: i.endMonth === null ? null : month(i.endMonth),
      annualGrowthPercent: num(i.annualGrowthPercent, 1000, -99, false),
    })),
    cashRecords: list(f.cashRecords, 5000, r => ({
      id: text(r.id), date: date(r.date), kind: option(r.kind, ['income', 'expense']), category: text(r.category),
      amount: num(r.amount), note: text(r.note, 300),
    })),
  }
  const types = new Set(result.salary.workTypes.map(t => t.id))
  const hours = new Map<string, number>()
  for (const e of result.salary.workEntries) {
    if (!types.has(e.typeId)) throw new Error('근무 유형을 찾을 수 없습니다.')
    const total = (hours.get(e.date) ?? 0) + e.hours
    if (total > 24) throw new Error('하루 근무시간 합계는 24시간을 넘을 수 없습니다. 중복 시간을 확인하세요.')
    hours.set(e.date, total)
  }
  for (const item of result.flows) {
    if (item.endMonth && item.endMonth < item.startMonth) throw new Error('종료 월이 시작 월보다 빠릅니다.')
  }
  return result
}
