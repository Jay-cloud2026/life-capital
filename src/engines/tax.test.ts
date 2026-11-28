import { describe, expect, it } from 'vitest'
import { earnedIncomeDeduction, earnedTaxCredit, estimateAnnualTax, estimateEmployeeInsurance, progressiveTax } from './tax'

describe('dated official-table planning estimates', () => {
  it('matches the NTS published earned deduction example and cap', () => {
    expect(earnedIncomeDeduction(33_800_000)).toBe(10_320_000)
    expect(earnedIncomeDeduction(1_000_000_000)).toBe(20_000_000)
    for (const boundary of [5_000_000, 15_000_000, 45_000_000, 100_000_000]) {
      expect(earnedIncomeDeduction(boundary + 1) - earnedIncomeDeduction(boundary)).toBeLessThan(1)
    }
  })
  it('matches the NTS tax example and all band thresholds', () => {
    expect(progressiveTax(20_000_000)).toBe(1_740_000)
    const bases = [14_000_000, 50_000_000, 88_000_000, 150_000_000, 300_000_000, 500_000_000, 1_000_000_000]
    const taxes = [840_000, 6_240_000, 15_360_000, 37_060_000, 94_060_000, 174_060_000, 384_060_000]
    bases.forEach((base, i) => expect(progressiveTax(base)).toBe(taxes[i]))
  })
  it('limits earned credits by gross salary and floors final tax at zero', () => {
    expect(earnedTaxCredit(30_000_000, 10_000_000)).toBe(740_000)
    expect(earnedTaxCredit(70_000_000, 10_000_000)).toBe(660_000)
    expect(earnedTaxCredit(120_000_000, 10_000_000)).toBe(500_000)
    expect(earnedTaxCredit(130_000_000, 10_000_000)).toBe(200_000)
    expect(estimateAnnualTax(2026, 10_000_000, 10_000_000, 0).incomeTax).toBe(0)
    expect(estimateAnnualTax(2026, 50_000_000, 0, 100_000_000).incomeTax).toBe(0)
  })
  it('changes pension limits in July and uses separately declared health remuneration', () => {
    expect(estimateEmployeeInsurance('2026-06', 10_000_000, 3_000_000).pensionIncome).toBe(6_370_000)
    const july = estimateEmployeeInsurance('2026-07', 10_000_000, 3_000_000)
    expect(july.pensionIncome).toBe(6_590_000)
    expect(july.pension).toBe(313025)
    expect(july.health).toBe(107850)
    expect(july.care).toBe(14172)
    expect(estimateEmployeeInsurance('2026-07', 1_234_567, 0).pensionIncome).toBe(1_234_000)
    expect(estimateEmployeeInsurance('2026-01', 0, 0).pensionIncome).toBe(400_000)
  })
  it('rejects unsupported years, invalid months and non-finite/negative inputs', () => {
    expect(() => estimateAnnualTax(2027, 1, 0, 0)).toThrow()
    expect(() => estimateEmployeeInsurance('2026-13', 1, 1)).toThrow()
    expect(() => progressiveTax(-1)).toThrow()
    expect(() => earnedIncomeDeduction(Infinity)).toThrow()
  })
})
