import type { Bonus, BonusScenario, PayRule, SalarySettings, WorkEntry, WorkType } from '../domain/finance'
import type { Profile } from '../domain/types'

export const monthIndex = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1
export function shiftMonth(month: string, offset: number): string {
  const index = monthIndex(month) + offset
  return `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`
}
export const sumAmounts = (values: (number | null)[]): number | null =>
  values.some(v => v === null) ? null : values.reduce<number>((sum, value) => sum + (value ?? 0), 0)

export function hourlyRate(settings: SalarySettings): number | null {
  if (settings.hourlySource === 'direct') return settings.ordinaryHourly
  if (settings.hourlySource === undefined && settings.ordinaryHourly !== null) return settings.ordinaryHourly
  return settings.ordinaryWage !== null && settings.standardHours !== null && settings.standardHours > 0
    ? settings.ordinaryWage / settings.standardHours : null
}

export function salaryBasis(settings: SalarySettings, profile: Profile) {
  if (settings.mode === 'annual') {
    const annual = settings.annualGross === undefined ? profile.annualSalary : settings.annualGross
    return { annual, monthly: annual === null ? null : annual / 12 }
  }
  if (settings.mode === 'hourly') {
    const rate = hourlyRate(settings)
    const monthly = rate === null || settings.standardHours === null ? null : rate * settings.standardHours
    return { monthly, annual: monthly === null ? null : monthly * 12 }
  }
  if (settings.mode === 'monthly') {
    return { monthly: settings.baseSalary ?? settings.monthlyGross,
      annual: settings.monthlyGross === null ? null : settings.monthlyGross * 12 }
  }
  return { monthly: settings.baseSalary, annual: profile.annualSalary }
}

export function calculateRule(rule: PayRule, settings: SalarySettings, profile: Profile): number | null {
  if (rule.value === null) return null
  if (rule.value === 0) return 0
  if (rule.basis === 'fixed') return rule.value
  if (rule.basis === 'hourly') return rule.hours === null ? null : rule.value * rule.hours
  const basis = salaryBasis(settings, profile)
  const base = rule.basis === 'basePercent' ? basis.monthly : basis.annual
  return base === null ? null : base * rule.value / 100
}

/** One base hour, then either sum premiums or take the highest premium. */
export function calculateWork(type: WorkType, hours: number, settings: SalarySettings) {
  const rate = type.hourlyBase ?? hourlyRate(settings)
  const premium = type.premiumPercent === null ? null : type.stackPremiums
    ? type.premiumPercent + type.overlapPercent : Math.max(type.premiumPercent, type.overlapPercent)
  const multiplier = premium === null ? null : Number(!type.premiumOnly) + premium / 100
  const gross = hours === 0 ? 0 : rate === null || multiplier === null ? null : rate * hours * multiplier
  const net = gross === 0 ? 0 : gross === null || settings.extraDeductionPercent === null
    ? null : gross * (1 - settings.extraDeductionPercent / 100)
  return { rate, gross, net, premium, multiplier }
}

function effectiveEntries(settings: SalarySettings) {
  const records = new Map((settings.monthlyWork ?? []).map(record => [record.month, record.extra]))
  const daily = settings.workEntries.filter(entry => !Object.hasOwn(records.get(entry.date.slice(0, 7)) ?? {}, entry.typeId))
  const monthly = (settings.monthlyWork ?? []).flatMap(({ month, extra }) => Object.entries(extra).map(([typeId, hours]) =>
    ({ id: '', date: `${month}-01`, payMonth: month, typeId, hours })))
  return [...daily, ...monthly].sort((a, b) => a.date.localeCompare(b.date))
}

function calculateMonthlyWork(settings: SalarySettings, month: string, entries: WorkEntry[]) {
  const totals = new Map<string, number>()
  const types = new Map(settings.workTypes.map(type => [type.id, type]))
  return entries.flatMap(entry => {
    const type = types.get(entry.typeId)
    const threshold = type?.thresholdHours ?? 0
    const key = `${entry.date.slice(0, 7)}:${entry.typeId}`
    const prior = totals.get(key) ?? 0
    totals.set(key, prior + entry.hours)
    if (entry.payMonth !== month) return []
    const eligible = Math.max(0, entry.hours - Math.max(0, threshold - prior))
    return [{ ...(type ? calculateWork(type, eligible, settings) : { rate: null, gross: null, net: null, multiplier: null }), entry, eligible }]
  })
}

function remainingThreshold(settings: SalarySettings, type: WorkType, month?: string) {
  const recorded = month && type.thresholdHours ? effectiveEntries(settings).reduce((sum, entry) =>
    entry.typeId === type.id && entry.date.startsWith(month) ? sum + entry.hours : sum, 0) : 0
  return Math.max(0, (type.thresholdHours ?? 0) - recorded)
}

export function additionalWorkHours(settings: SalarySettings, type: WorkType, month: string, hours: number) {
  return Math.max(0, hours - remainingThreshold(settings, type, month))
}

export function calculateBonus(bonus: Bonus, scenario: BonusScenario, settings: SalarySettings, profile: Profile) {
  const value = bonus.confirmed ? bonus.neutral : bonus[scenario]
  const basis = salaryBasis(settings, profile)
  const base = bonus.basis === 'fixed' ? 1 : bonus.basis === 'basePercent' ? basis.monthly : basis.annual
  const gross = value === 0 ? 0 : value === null || base === null ? null : bonus.basis === 'fixed' ? value : base * value / 100
  const net = gross === 0 ? 0 : gross === null || bonus.withholdingPercent === null ? null : gross * (1 - bonus.withholdingPercent / 100)
  return { gross, net }
}

export function calculateSalary(settings: SalarySettings, profile: Profile, month: string) {
  let deductions = settings.deductionMode === 'total' ? settings.monthlyDeductions
    : settings.deductionItems.length ? sumAmounts(settings.deductionItems.map(item => item.amount)) : null
  const entries = effectiveEntries(settings)
  const work = calculateMonthlyWork(settings, month, entries)
  const overtimeGross = sumAmounts(work.map(result => result.gross))
  const overtimeNet = sumAmounts(work.map(result => result.net))
  const bonuses = settings.bonuses.filter(bonus => bonus.payMonth === month)
    .map(bonus => ({ ...bonus, ...calculateBonus(bonus, settings.bonusScenario, settings, profile) }))
  const bonusGross = sumAmounts(bonuses.map(bonus => bonus.gross))
  const bonusNet = sumAmounts(bonuses.map(bonus => bonus.net))
  const applyRules = settings.mode !== 'direct' && (settings.mode === 'detailed' || settings.applyRules)
  const ruleResults = settings.rules.map(rule => ({ ...rule, amount: calculateRule(rule, settings, profile), applied: !!applyRules && !rule.includedInBase }))
  const regularHours = settings.monthlyWork?.find(record => record.month === month)?.regularHours ?? settings.standardHours
  let contractGross: number | null = null
  let baseGross: number | null = null
  let baseNet: number | null = null
  if (settings.mode === 'direct') baseNet = profile.monthlyTakeHome
  else {
    const rate = hourlyRate(settings)
    contractGross = settings.mode === 'gross' || settings.mode === 'monthly' ? settings.monthlyGross
      : settings.mode === 'hourly' ? regularHours === 0 ? 0 : rate === null || regularHours === null ? null : rate * regularHours
      : salaryBasis(settings, profile).monthly
    baseGross = sumAmounts([contractGross, ...ruleResults.filter(rule => rule.applied).map(rule => rule.amount)])
    if (settings.deductionMode === 'percent') deductions = baseGross === null || settings.deductionPercent == null
      ? null : baseGross * settings.deductionPercent / 100
    baseNet = baseGross === null || deductions === null
      ? null : baseGross - deductions
  }
  const hoursWorked = entries.filter(entry => entry.date.slice(0, 7) === month).reduce((sum, entry) => sum + entry.hours, 0)
  const paidHours = work.reduce((sum, item) => sum + item.eligible, 0)
  const extrasIncluded = settings.mode === 'direct' && settings.directIncludesExtras
  const workIncluded = extrasIncluded || !!settings.includesWork
  const unpaidBonuses = bonuses.filter(bonus => !extrasIncluded && !bonus.includedInBase)
  const regularGross = sumAmounts([baseGross, workIncluded ? 0 : overtimeGross])
  const regularNet = sumAmounts([baseNet, workIncluded ? 0 : overtimeNet])
  const net = sumAmounts([regularNet, ...unpaidBonuses.map(bonus => bonus.net)])
  const gross = sumAmounts([regularGross, ...unpaidBonuses.map(bonus => bonus.gross)])
  const warnings: string[] = []
  if (extrasIncluded && (work.length || bonuses.length)) warnings.push('직접 입력액에 수당·성과급이 포함되어 있어 추가로 더하지 않았습니다.')
  if (settings.monthlyWorkLimit !== null && hoursWorked > settings.monthlyWorkLimit) warnings.push('사용자가 정한 월 추가 근무 한도를 초과했습니다.')
  if (baseNet !== null && baseNet < 0) warnings.push('직접 입력한 공제액이 세전 급여보다 큽니다.')
  if (net === null) warnings.push('미입력된 급여·시급·가산율·공제 기준이 있어 세후 합계를 계산할 수 없습니다.')
  return {
    contractGross, baseGross, baseNet, regularGross, regularNet, gross, net, overtimeGross, overtimeNet, bonusGross, bonusNet, deductions,
    paidHours, hoursWorked, regularHours, ruleResults, warnings, work, bonuses, workIncluded, extrasIncluded,
    addedBonusNet: sumAmounts(unpaidBonuses.map(bonus => bonus.net)),
    effectiveHourly: paidHours > 0 && overtimeNet !== null ? overtimeNet / paidHours : null,
    taxFree: applyRules ? sumAmounts(ruleResults.filter(r => r.taxFree && r.applied).map(r => r.amount)) : null,
  }
}

export function solveExtraHours(target: number, type: WorkType, settings: SalarySettings, month?: string) {
  if (target === 0) return 0
  const oneHour = calculateWork(type, 1, settings).net
  return oneHour === null || oneHour <= 0 ? null : Math.ceil((target / oneHour + remainingThreshold(settings, type, month)) * 100 - 1e-9) / 100
}
