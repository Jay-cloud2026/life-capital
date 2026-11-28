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
  if (settings.ordinaryHourly !== null) return settings.ordinaryHourly
  return settings.ordinaryWage !== null && settings.standardHours !== null && settings.standardHours > 0
    ? settings.ordinaryWage / settings.standardHours : null
}

export function calculateRule(rule: PayRule, settings: SalarySettings, profile: Profile): number | null {
  if (rule.value === null) return null
  if (rule.value === 0) return 0
  if (rule.basis === 'fixed') return rule.value
  if (rule.basis === 'hourly') return rule.hours === null ? null : rule.value * rule.hours
  const base = rule.basis === 'basePercent' ? settings.baseSalary : profile.annualSalary
  return base === null ? null : base * rule.value / 100
}

/** One base hour, then either sum premiums or take the highest premium. */
export function calculateWork(type: WorkType, hours: number, settings: SalarySettings) {
  const rate = type.hourlyBase ?? hourlyRate(settings)
  const premium = type.premiumPercent === null ? null : type.stackPremiums
    ? type.premiumPercent + type.overlapPercent : Math.max(type.premiumPercent, type.overlapPercent)
  const gross = rate === null || premium === null ? null : rate * hours * (1 + premium / 100)
  const net = gross === 0 ? 0 : gross === null || settings.extraDeductionPercent === null
    ? null : gross * (1 - settings.extraDeductionPercent / 100)
  return { rate, gross, net, premium }
}

export function workResult(entry: WorkEntry, settings: SalarySettings) {
  const type = settings.workTypes.find(t => t.id === entry.typeId)
  return type ? calculateWork(type, entry.hours, settings) : { rate: null, gross: null, net: null, premium: null }
}

export function calculateBonus(bonus: Bonus, scenario: BonusScenario, settings: SalarySettings, profile: Profile) {
  const value = bonus.confirmed ? bonus.neutral : bonus[scenario]
  const base = bonus.basis === 'fixed' ? 1 : bonus.basis === 'basePercent' ? settings.baseSalary : profile.annualSalary
  const gross = value === null || base === null ? null : bonus.basis === 'fixed' ? value : base * value / 100
  const net = gross === 0 ? 0 : gross === null || bonus.withholdingPercent === null ? null : gross * (1 - bonus.withholdingPercent / 100)
  return { gross, net }
}

export function calculateSalary(settings: SalarySettings, profile: Profile, month: string) {
  const deductions = settings.deductionMode === 'total' ? settings.monthlyDeductions
    : settings.deductionItems.length ? sumAmounts(settings.deductionItems.map(item => item.amount)) : null
  const entries = settings.workEntries.filter(entry => entry.payMonth === month)
  const work = entries.map(entry => workResult(entry, settings))
  const overtimeGross = sumAmounts(work.map(result => result.gross))
  const overtimeNet = sumAmounts(work.map(result => result.net))
  const bonuses = settings.bonuses.filter(bonus => bonus.payMonth === month)
    .map(bonus => ({ ...calculateBonus(bonus, settings.bonusScenario, settings, profile), confirmed: bonus.confirmed }))
  const bonusGross = sumAmounts(bonuses.map(bonus => bonus.gross))
  const bonusNet = sumAmounts(bonuses.map(bonus => bonus.net))
  const ruleResults = settings.rules.map(rule => ({ ...rule, amount: calculateRule(rule, settings, profile) }))
  let baseGross: number | null = null
  let baseNet: number | null = null
  if (settings.mode === 'direct') baseNet = profile.monthlyTakeHome
  else {
    baseGross = settings.mode === 'gross' ? settings.monthlyGross
      : sumAmounts([settings.baseSalary, ...ruleResults.map(rule => rule.amount)])
    baseNet = baseGross === null || deductions === null
      ? null : baseGross - deductions
  }
  const hoursWorked = settings.workEntries.filter(entry => entry.date.slice(0, 7) === month).reduce((sum, entry) => sum + entry.hours, 0)
  const paidHours = entries.reduce((sum, entry) => sum + entry.hours, 0)
  const extrasIncluded = settings.mode === 'direct' && settings.directIncludesExtras
  const net = extrasIncluded ? baseNet : sumAmounts([baseNet, overtimeNet, bonusNet])
  const gross = baseGross === null ? null : sumAmounts([baseGross, overtimeGross, bonusGross])
  const warnings: string[] = []
  if (extrasIncluded && (entries.length || bonuses.length)) warnings.push('직접 입력액에 수당·성과급이 포함되어 있어 추가로 더하지 않았습니다.')
  if (settings.monthlyWorkLimit !== null && hoursWorked > settings.monthlyWorkLimit) warnings.push('사용자가 정한 월 추가 근무 한도를 초과했습니다.')
  if (baseNet !== null && baseNet < 0) warnings.push('직접 입력한 공제액이 세전 급여보다 큽니다.')
  if (net === null) warnings.push('미입력된 급여·시급·가산율·공제 기준이 있어 세후 합계를 계산할 수 없습니다.')
  return {
    baseGross, baseNet, gross, net, overtimeGross, overtimeNet, bonusGross, bonusNet, deductions,
    paidHours, hoursWorked, ruleResults, warnings,
    effectiveHourly: paidHours > 0 && overtimeNet !== null ? overtimeNet / paidHours : null,
    taxFree: settings.mode === 'detailed' ? sumAmounts(ruleResults.filter(r => r.taxFree).map(r => r.amount)) : null,
  }
}

export function solveExtraHours(target: number, type: WorkType, settings: SalarySettings) {
  if (target === 0) return 0
  const oneHour = calculateWork(type, 1, settings).net
  return oneHour === null || oneHour <= 0 ? null : Math.ceil(target / oneHour * 100) / 100
}
