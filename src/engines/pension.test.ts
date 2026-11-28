import { describe, expect, it } from 'vitest'
import { estimatePrivatePension } from './pension'
import { projectionUser } from '../test/fixtures'
import { runRetirement } from './analysis'

describe('private pensions and delayed external pension income', () => {
  it('preserves zero-return principal and uses month-end contributions', () => {
    const r = estimatePrivatePension(1200, 100, 12, 0, 24, 0)
    expect(r.accumulated).toBe(2400); expect(r.monthlyPayout).toBe(100)
    expect(estimatePrivatePension(0, 100, 1, 12, 1, 0).accumulated).toBeCloseTo(100)
  })
  it('compounds a lump sum and supports finite negative returns', () => {
    expect(estimatePrivatePension(1000, 0, 12, 10, 12, 0).accumulated).toBeCloseTo(1100)
    expect(estimatePrivatePension(1000, 0, 12, -10, 12, 0).accumulated).toBeCloseTo(900)
    expect(() => estimatePrivatePension(1000, 0, 12, 0, 0, 0)).toThrow()
  })
  it('does not pay external pension before its declared start month', () => {
    const u = projectionUser(); u.wealth.accounts[0].value = 1000; u.wealth.projection.months = 3
    Object.assign(u.simulation.analysis, { retirementMonth: '2026-01', retirementExpenses: 0, monthlyPension: 100, pensionStartMonth: '2026-03', withdrawalPercent: 4, retirementReturnPercent: 0, retirementInflationPercent: 0, liquidationFeePercent: 0 })
    const r = runRetirement(u).projection!
    expect(r.rows.map(r => r.income)).toEqual([0, 0, 100])
    expect(r.rows.at(-1)?.cash).toBe(1100)
  })
})
