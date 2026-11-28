import { describe, expect, it } from 'vitest'
import { createFinance } from '../domain/finance'
import { optimizeWork } from './workOptimizer'

function settings() {
  const s = createFinance().salary
  s.extraDeductionPercent = 0
  s.workTypes = [
    { ...s.workTypes[0], id: 'a', hourlyBase: 10000, premiumPercent: 0 },
    { ...s.workTypes[1], id: 'b', hourlyBase: 20000, premiumPercent: 0 },
  ]
  return s
}
describe('explicit-capacity constant-rate work allocation', () => {
  it('uses higher net rates first for minimum hours', () => {
    const r = optimizeWork(settings(), [{ typeId: 'a', hours: 10 }, { typeId: 'b', hours: 2 }], 10, 60000)
    expect(r.hours).toBe(4); expect(r.net).toBe(60000)
    expect(r.allocations.map(a => a.typeId)).toEqual(['b', 'a'])
    expect(r.reached).toBe(true)
  })
  it('maximizes income without exceeding any time cap', () => {
    const r = optimizeWork(settings(), [{ typeId: 'a', hours: 10 }, { typeId: 'b', hours: 2 }], 3, null)
    expect(r.net).toBe(50000); expect(r.hours).toBe(3)
  })
  it('reports infeasibility, supports zero targets and excludes unavailable types', () => {
    expect(optimizeWork(settings(), [{ typeId: 'a', hours: 1 }], 2, 20000).shortfall).toBe(10000)
    expect(optimizeWork(settings(), [], 0, 0).reached).toBe(true)
    expect(optimizeWork(settings(), [{ typeId: 'a', hours: 0 }], 10, null).hours).toBe(0)
  })
  it('rejects missing pay assumptions and invalid capacities', () => {
    const s = settings(); s.extraDeductionPercent = null
    expect(optimizeWork(s, [{ typeId: 'a', hours: 1 }], 1, null).errors.length).toBeGreaterThan(0)
    expect(optimizeWork(settings(), [{ typeId: 'missing', hours: 1 }], 1, null).errors.length).toBeGreaterThan(0)
    expect(optimizeWork(settings(), [{ typeId: 'a', hours: -1 }], 1, null).errors.length).toBeGreaterThan(0)
  })
  it('rounds target time upward to cents of an hour but never rounds a cap upward', () => {
    const r = optimizeWork(settings(), [{ typeId: 'a', hours: 1 }], 1, 101)
    expect(r.hours).toBe(0.02)
    expect(optimizeWork(settings(), [{ typeId: 'a', hours: 0.019 }], 1, null).hours).toBe(0.01)
  })
})
