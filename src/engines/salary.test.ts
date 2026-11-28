import { describe, expect, it } from 'vitest'
import { createFinance, type Bonus, type PayRule } from '../domain/finance'
import { emptyProfile } from '../domain/defaults'
import { calculateBonus, calculateRule, calculateSalary, calculateWork, hourlyRate, shiftMonth, solveExtraHours } from './salary'

const profile = { ...emptyProfile, monthlyTakeHome: 4000000, annualSalary: 60000000 }
function settings() {
  const s = createFinance().salary
  s.ordinaryHourly = 20000
  s.extraDeductionPercent = 20
  s.workTypes[0].premiumPercent = 50
  return s
}
const bonus: Bonus = {
  id: 'bonus', name: 'OPI', payMonth: '2026-12', basis: 'annualPercent',
  conservative: 0, neutral: 10, optimistic: 20,
  withholdingPercent: 25, probabilityPercent: 50, confirmed: false,
}

describe('independent salary rules', () => {
  it('has no implicit tax, wage or statutory premium defaults', () => {
    const s = createFinance().salary
    expect(s.monthlyDeductions).toBeNull()
    expect(s.extraDeductionPercent).toBeNull()
    expect(s.workTypes[0].premiumPercent).toBeNull()
    expect(s.workTypes[0].legalPremiumPercent).toBeNull()
    expect(hourlyRate(s)).toBeNull()
  })
  it('prioritizes explicit hourly rate, handles zero standard hours', () => {
    const s = settings()
    s.ordinaryWage = 4000000; s.standardHours = 200
    expect(hourlyRate(s)).toBe(20000)
    s.ordinaryHourly = 0
    expect(hourlyRate(s)).toBe(0)
    s.ordinaryHourly = null
    expect(hourlyRate(s)).toBe(20000)
    s.standardHours = 0
    expect(hourlyRate(s)).toBeNull()
  })
  it('calculates fixed, hourly and percentage rules without adding gross and net twice', () => {
    const s = settings(); s.baseSalary = 3000000
    const rule: PayRule = { id: 'rule', name: '수당', basis: 'fixed', value: 100000, hours: null, taxFree: false }
    expect(calculateRule(rule, s, profile)).toBe(100000)
    expect(calculateRule({ ...rule, basis: 'hourly', value: 20000, hours: 3 }, s, profile)).toBe(60000)
    expect(calculateRule({ ...rule, basis: 'basePercent', value: 10 }, s, profile)).toBe(300000)
    expect(calculateRule({ ...rule, basis: 'annualPercent', value: 1 }, s, profile)).toBe(600000)
    expect(calculateRule({ ...rule, basis: 'hourly' }, s, profile)).toBeNull()
  })
  it('keeps detailed gross unknown when base salary is missing', () => {
    const s = settings(); s.mode = 'detailed'; s.monthlyDeductions = 0
    expect(calculateSalary(s, profile, '2026-11').net).toBeNull()
  })
  it('uses explicit zero deductions and classifies tax-free amounts without inventing tax', () => {
    const s = settings(); s.mode = 'detailed'; s.baseSalary = 3000000; s.monthlyDeductions = 0
    s.rules = [{ id: '1', name: '식대', basis: 'fixed', value: 200000, hours: null, taxFree: true }]
    const r = calculateSalary(s, profile, '2026-11')
    expect(r.gross).toBe(3200000)
    expect(r.net).toBe(3200000)
    expect(r.taxFree).toBe(200000)
  })
  it('sums individual deductions only when every amount is supplied', () => {
    const s = settings(); s.mode = 'gross'; s.monthlyGross = 5000000; s.deductionMode = 'items'
    expect(calculateSalary(s, profile, '2026-11').net).toBeNull()
    s.deductionItems = [{ id: '1', name: '세금', amount: 100000 }, { id: '2', name: '보험', amount: null }]
    expect(calculateSalary(s, profile, '2026-11').net).toBeNull()
    s.deductionItems[1].amount = 200000
    expect(calculateSalary(s, profile, '2026-11').net).toBe(4700000)
  })
  it('does not clamp negative net salary into a fictitious zero cashflow', () => {
    const s = settings(); s.mode = 'gross'; s.monthlyGross = 100; s.monthlyDeductions = 200
    const r = calculateSalary(s, profile, '2026-11')
    expect(r.net).toBe(-100)
    expect(r.warnings.join()).toContain('공제액')
  })
})

describe('overtime payment and calendar rules', () => {
  it('pays the base once and stacks only premiums', () => {
    const s = settings()
    const type = { ...s.workTypes[0], overlapPercent: 50 }
    expect(calculateWork(type, 10, s).gross).toBe(400000)
    expect(calculateWork(type, 10, s).net).toBe(320000)
    expect(calculateWork({ ...type, stackPremiums: false }, 10, s).gross).toBe(300000)
  })
  it('does not add the statutory reference premium to company payments', () => {
    const s = settings()
    expect(calculateWork({ ...s.workTypes[0], legalPremiumPercent: 100 }, 10, s).gross).toBe(300000)
  })
  it('applies per-type rate overrides and fractional hours', () => {
    const s = settings()
    expect(calculateWork({ ...s.workTypes[0], hourlyBase: 10000 }, 2.5, s).gross).toBe(37500)
  })
  it('does not infer a net amount without an incremental deduction rate', () => {
    const s = settings(); s.extraDeductionPercent = null
    expect(calculateWork(s.workTypes[0], 10, s).net).toBeNull()
  })
  it('separates the worked month and the paid month and avoids direct-income double counting', () => {
    const s = settings()
    s.workEntries = [{ id: '1', date: '2026-11-20', payMonth: '2026-12', typeId: s.workTypes[0].id, hours: 10 }]
    const november = calculateSalary(s, profile, '2026-11')
    expect(november.hoursWorked).toBe(10); expect(november.overtimeNet).toBe(0)
    const december = calculateSalary(s, profile, '2026-12')
    expect(december.hoursWorked).toBe(0); expect(december.overtimeNet).toBe(240000)
    expect(december.net).toBe(4000000)
    s.directIncludesExtras = false
    expect(calculateSalary(s, profile, '2026-12').net).toBe(4240000)
  })
  it('warns about the user limit rather than claiming a legal-hours assessment', () => {
    const s = settings(); s.monthlyWorkLimit = 5
    s.workEntries = [{ id: '1', date: '2026-11-20', payMonth: '2026-11', typeId: s.workTypes[0].id, hours: 10 }]
    expect(calculateSalary(s, profile, '2026-11').warnings.join()).toContain('월 추가 근무 한도')
  })
  it('solves required hours by rounding UP to hundredths and handles impossible rates', () => {
    const s = settings()
    expect(solveExtraHours(500000, s.workTypes[0], s)).toBe(20.84)
    expect(solveExtraHours(0, s.workTypes[0], s)).toBe(0)
    s.extraDeductionPercent = 100
    expect(solveExtraHours(500000, s.workTypes[0], s)).toBeNull()
  })
  it('shifts months correctly across years', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
  })
})

describe('bonuses and scenario boundaries', () => {
  it('calculates payout scenarios without undocumented probability weighting', () => {
    const s = settings()
    expect(calculateBonus(bonus, 'neutral', s, profile)).toEqual({ gross: 6000000, net: 4500000 })
    expect(calculateBonus(bonus, 'conservative', s, profile)).toEqual({ gross: 0, net: 0 })
    expect(calculateBonus(bonus, 'optimistic', s, profile)).toEqual({ gross: 12000000, net: 9000000 })
  })
  it('uses confirmed neutral amount in all scenarios', () => {
    expect(calculateBonus({ ...bonus, confirmed: true }, 'conservative', settings(), profile).net).toBe(4500000)
  })
  it('treats an explicitly zero scenario as non-payment, and pays only in the registered month', () => {
    const s = settings(); s.bonuses = [bonus]; s.bonusScenario = 'conservative'; s.directIncludesExtras = false
    expect(calculateSalary(s, profile, '2026-12').net).toBe(4000000)
    s.bonusScenario = 'neutral'
    expect(calculateSalary(s, profile, '2026-12').net).toBe(8500000)
    expect(calculateSalary(s, profile, '2026-11').net).toBe(4000000)
  })
  it('never treats a missing bonus or tax estimate as a confirmed cash amount', () => {
    expect(calculateBonus({ ...bonus, neutral: null }, 'neutral', settings(), profile).net).toBeNull()
    expect(calculateBonus({ ...bonus, withholdingPercent: null }, 'neutral', settings(), profile).net).toBeNull()
  })
  it('can infer zero payment without a tax rate, and zero extra target without a wage', () => {
    expect(calculateBonus({ ...bonus, withholdingPercent: null }, 'conservative', settings(), profile).net).toBe(0)
    const s = createFinance().salary
    expect(solveExtraHours(0, s.workTypes[0], s)).toBe(0)
  })
})
