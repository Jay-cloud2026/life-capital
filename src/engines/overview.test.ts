import { describe, expect, it } from 'vitest'
import { createDemoData, emptyProfile } from '../domain/defaults'
import { calculateOverview, sumKnown } from './overview'

describe('Phase 1 overview aggregation', () => {
  it('never substitutes zero for missing finances', () => {
    const result = calculateOverview(emptyProfile, [])
    expect(result.netWorth).toBeNull()
    expect(result.totalAssets).toBeNull()
    expect(result.surplus).toBeNull()
    expect(result.progress).toBeNull()
    expect(result.emergencyMonths).toBeNull()
  })
  it('sums only complete groups', () => {
    expect(sumKnown([0, 0])).toBe(0)
    expect(sumKnown([100, null])).toBeNull()
  })
  it('produces independently verifiable demo figures', () => {
    const demo = createDemoData(new Date(2026, 10, 25))
    const result = calculateOverview(demo.profile, demo.records)
    expect(result.totalAssets).toBe(204800000)
    expect(result.netWorth).toBe(184800000)
    expect(result.surplus).toBe(2600000)
    expect(result.annualTakeHome).toBe(57600000)
    expect(result.annualSurplus).toBe(31200000)
    expect(result.progress).toBeCloseTo(36.96)
    expect(result.savingRate).toBeCloseTo(54.1666667)
    expect(result.monthChange).toBe(10300000)
  })
  it('retains negative net worth and cashflow', () => {
    const p = {
      ...emptyProfile, cash: 0, investments: 0, pension: 0, realEstate: 0,
      debt: 5000000, monthlyTakeHome: 1000000, monthlyExpenses: 2000000,
      targetAssets: 10000000,
    }
    const result = calculateOverview(p, [])
    expect(result.netWorth).toBe(-5000000)
    expect(result.surplus).toBe(-1000000)
    expect(result.annualSurplus).toBe(-12000000)
    expect(result.progress).toBe(-50)
  })
  it('does not divide by zero income, expenses, or goal', () => {
    const result = calculateOverview({
      ...emptyProfile, monthlyTakeHome: 0, monthlyExpenses: 0, cash: 0, targetAssets: 0,
    }, [])
    expect(result.surplus).toBe(0)
    expect(result.savingRate).toBeNull()
    expect(result.emergencyMonths).toBeNull()
    expect(result.progress).toBeNull()
  })
  it('does not add gross salary to take-home income or treat pension as cash', () => {
    const demo = createDemoData()
    const first = calculateOverview(demo.profile, [])
    const result = calculateOverview({ ...demo.profile, annualSalary: 900000000, pension: 900000000 }, [])
    expect(result.annualTakeHome).toBe(first.annualTakeHome)
    expect(result.emergencyMonths).toBe(first.emergencyMonths)
  })
  it('requires adjacent months and sorts without mutating original data', () => {
    const records = [
      { month: '2026-03', assets: 300, debt: 100 },
      { month: '2026-01', assets: 100, debt: 100 },
    ]
    expect(calculateOverview(emptyProfile, records).monthChange).toBeNull()
    expect(records[0].month).toBe('2026-03')
  })
  it('calculates consecutive months across a year boundary', () => {
    expect(calculateOverview(emptyProfile, [
      { month: '2025-12', assets: 1000, debt: 500 },
      { month: '2026-01', assets: 1100, debt: 400 },
    ]).monthChange).toBe(200)
  })
})
