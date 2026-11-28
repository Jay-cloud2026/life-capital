import { describe, expect, it } from 'vitest'
import { createHousing } from '../domain/housing'
import { housingBudget, latestPrice, priceAt } from './housing'
import { CSV_HEADER, importPropertyCsv } from '../storage/propertyCsv'

function settings() {
  return {
    ...createHousing().settings, annualIncome: 60000000, ltv: 70, dsr: 40, dti: 40,
    annualExistingService: 0, annualExistingMortgageService: 0, annualOtherDebtInterest: 0,
    annualRate: 0, stressRateAdd: 0, months: 120, acquisitionPercent: 0, brokerPercent: 0,
    fixedCosts: 0, reserve: 0, liquidationCostPercent: 0, ruleAsOf: '2026-01-01', ruleSource: '테스트 사용자 가정',
  }
}
describe('housing affordability uses more than a line crossover', () => {
  it('requires all economic assumptions and dated rule metadata', () => {
    expect(housingBudget(createHousing().settings, 100000000, 5000000, 2000000, 400000000)).toBeNull()
    expect(housingBudget({ ...settings(), ruleSource: '' }, 100, 100, 0, 100)).toBeNull()
  })
  it('combines LTV, annual income capacity and cashflow capacity with zero-rate handling', () => {
    const r = housingBudget(settings(), 200000000, 4000000, 2000000, 400000000)!
    expect(r.budget).toBeCloseTo(440000000)
    expect(r.loanNeeded).toBe(200000000)
    expect(r.monthlyPayment).toBeCloseTo(200000000 / 120)
    expect(r.feasible).toBe(true)
  })
  it('includes transaction costs, cash reserve and existing debt rather than borrowing the entire price', () => {
    const plain = housingBudget(settings(), 200000000, 4000000, 2000000, 400000000)!
    const adjusted = housingBudget({ ...settings(), reserve: 20000000, acquisitionPercent: 5, fixedCosts: 10000000, annualExistingService: 12000000 }, 200000000, 4000000, 2000000, 400000000)!
    expect(adjusted.budget).toBeLessThan(plain.budget)
    expect(adjusted.transactionCosts).toBe(30000000)
    expect(adjusted.feasible).toBe(false)
  })
  it('does not approve a seemingly crossing budget with negative ongoing cashflow', () => {
    expect(housingBudget(settings(), 1000000000, 1000000, 2000000, 500000000)!.feasible).toBe(false)
  })
  it('reduces stressed loan capacity when the stress-rate assumption rises', () => {
    const low = housingBudget(settings(), 100000000, 4000000, 2000000, 400000000)!
    const high = housingBudget({ ...settings(), stressRateAdd: 5 }, 100000000, 4000000, 2000000, 400000000)!
    expect(high.loanLimit).toBeLessThan(low.loanLimit)
  })
})
describe('manual real estate data is source-labelled, area-separated and cancellation-aware', () => {
  it('imports quoted CSV without mixing areas, and re-import does not duplicate observations', () => {
    const text = CSV_HEADER + '"테스트, 단지","서울, 주소",84,500000000,2026-01-01,사용자,false\n"테스트, 단지","서울, 주소",59,300000000,2026-01-01,사용자,false\n'
    const a = importPropertyCsv(text, [])
    expect(a).toHaveLength(2)
    expect(a[0].area).toBe(84)
    expect(importPropertyCsv(text, a)[0].prices).toHaveLength(1)
  })
  it('updates cancellation flags and never uses cancelled prices as the current price', () => {
    const text = CSV_HEADER + '단지,주소,84,500000000,2026-01-01,사용자,false\n'
    const a = importPropertyCsv(text, [])
    const cancelled = importPropertyCsv(text.replace('false', 'true'), a)
    expect(cancelled[0].prices).toHaveLength(1)
    expect(latestPrice(cancelled[0])).toBeNull()
  })
  it('models growth only from an entered price and keeps historical points unchanged', () => {
    const a = importPropertyCsv(CSV_HEADER + '단지,주소,84,500000000,2026-01-01,사용자,false', [])[0]
    expect(priceAt(a, '2027-01', 10)).toBeCloseTo(550000000)
    expect(priceAt(a, '2027-01', null)).toBeNull()
    expect(priceAt(a, '2025-01', 10)).toBeNull()
    expect(a.prices[0].price).toBe(500000000)
  })
  it('rejects invalid headers, future data, negative prices and unclosed quotes', () => {
    expect(() => importPropertyCsv('wrong,header', [])).toThrow()
    expect(() => importPropertyCsv(CSV_HEADER + '단지,주소,84,1,2099-01-01,사용자,false', [])).toThrow()
    expect(() => importPropertyCsv(CSV_HEADER + '단지,주소,84,-1,2026-01-01,사용자,false', [])).toThrow()
    expect(() => importPropertyCsv(CSV_HEADER + '"unclosed', [])).toThrow()
  })
})
