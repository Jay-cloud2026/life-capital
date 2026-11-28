import { describe, expect, it } from 'vitest'
import { projectionUser } from '../test/fixtures'
import { captureBase, createSnapshot } from './scenario'
import { attributeMonth } from './attribution'
import { parseSimulation } from '../storage/simulationValidation'

describe('immutable monthly forecasts and honest actual attribution', () => {
  it('freezes monthly results and reconciles initial difference plus change components', () => {
    const u = projectionUser(); u.wealth.accounts[0].value = 1000; u.profile.monthlyTakeHome = 100; u.profile.monthlyExpenses = 20
    const s = createSnapshot('s', 'test', captureBase(u), [])
    u.records = [{ month: '2025-12', assets: 1100, debt: 0 }, { month: '2026-01', assets: 1210, debt: 0 }]
    u.simulation.actualAudits = [{ id: '2026-01', month: '2026-01', income: 120, expenses: 30, interest: 0, investmentGain: 10 }]
    const r = attributeMonth(u, s, '2026-01')!
    expect(r.openingDifference).toBe(100); expect(r.changeDifference).toBe(30)
    expect(r.closingDifference).toBe(130)
    expect(r.components.reduce((sum, c) => sum + c.value, 0)).toBe(30)
    expect(r.actualOther).toBe(10)
    expect(s.monthlyBaseline![0].income).toBe(100)
    u.profile.monthlyTakeHome = 999
    expect(s.monthlyBaseline![0].income).toBe(100)
  })
  it('does not invent missing historic rows, consecutive actuals or expense classifications', () => {
    const u = projectionUser(); const s = createSnapshot('s', 'test', captureBase(u), [])
    expect(attributeMonth(u, s, '2026-01')).toBeNull()
    delete s.monthlyBaseline
    expect(attributeMonth(u, s, '2026-01')).toBeNull()
  })
  it('restores old documents without monthly history and validates new month IDs', () => {
    const u = projectionUser(); const s = createSnapshot('s', 'test', captureBase(u), [])
    u.simulation.snapshots = [s]
    expect(parseSimulation(u.simulation).snapshots[0].monthlyBaseline).toEqual(s.monthlyBaseline)
    s.monthlyBaseline![0].id = 'wrong'
    expect(() => parseSimulation(u.simulation)).toThrow()
  })
})
