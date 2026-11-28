import { describe, expect, it } from 'vitest'
import { estimateNationalPension, normalPensionAge, parseSubscriptionHistory } from './nationalPension'

describe('official historical NPS estimator', () => {
  it('revalues historical income and applies the pre-1999 B coefficient', () => {
    const result = estimateNationalPension([{ year: 1988, months: 12, monthlyIncome: 100000 }], 100000)
    expect(result.revaluedAverage).toBeCloseTo(852800)
    expect(result.uncappedMonthly).toBeCloseTo(2.4 * (3193511 + 0.75 * 852800) * 0.05 / 12)
    expect(result.monthlyPension).toBeNull()
  })
  it('applies excess accrual exactly once and requires ten years', () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ year: 1996 + i, months: 12, monthlyIncome: 2000000 }))
    const r = estimateNationalPension(rows, 2000000)
    const b = r.revaluedAverage
    const base = rows.reduce((s, x) => s + (x.year <= 1998 ? 2.4 * (3193511 + 0.75 * b) : (x.year <= 2007 ? 1.8 : 1.5 - 0.015 * (x.year - 2008)) * (3193511 + b)) / 30, 0)
    expect(r.uncappedMonthly).toBeCloseTo(base * 1.5 / 12)
    expect(estimateNationalPension(rows.slice(0, 9), 0).eligible).toBe(false)
    expect(estimateNationalPension(rows.slice(0, 10), 0).eligible).toBe(true)
  })
  it('rejects future factors, duplicates, unknown and malformed values', () => {
    for (const raw of [[], [null], [{ year: 2026, months: 12, monthlyIncome: 1 }], [{ year: 2025, months: 13, monthlyIncome: 1 }], [{ year: 2025, months: 1, monthlyIncome: null }]]) expect(() => parseSubscriptionHistory(raw)).toThrow()
    const row = { year: 2025, months: 1, monthlyIncome: 1 }
    expect(() => parseSubscriptionHistory([row, row])).toThrow()
    expect(() => estimateNationalPension([row], NaN)).toThrow()
  })
  it('returns statutory normal ages across birth cohorts', () => {
    expect([1952, 1953, 1957, 1961, 1965, 1969].map(normalPensionAge)).toEqual([60, 61, 62, 63, 64, 65])
  })
})
