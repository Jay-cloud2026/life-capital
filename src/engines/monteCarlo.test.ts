import { describe, expect, it } from 'vitest'
import { account, projectionUser } from '../test/fixtures'
import { percentile, runMonteCarlo, seededRandom } from './monteCarlo'

function user() {
  const u = projectionUser()
  u.wealth.accounts.push(account({ id: 'etf', kind: 'investment', value: 1000 }))
  u.profile.targetAssets = 1000
  u.simulation.analysis.monteCarlo = { paths: 30, seed: 42, investmentVolatility: 0, propertyVolatility: 0, correlation: 0, rateVolatility: 0, ratePersistence: 0, sampleBonuses: false }
  return u
}
describe('reproducible Monte Carlo with disclosed conditional distributions', () => {
  it('does not invent missing volatility, correlation or bonus probabilities', () => {
    expect(runMonteCarlo(projectionUser()).errors).not.toHaveLength(0)
  })
  it('collapses to the deterministic result when volatility is explicitly zero', () => {
    const r = runMonteCarlo(user())
    expect(r.completed).toBe(30); expect(r.p10).toBe(1000); expect(r.median).toBe(1000); expect(r.p90).toBe(1000)
    expect(r.targetHits).toBe(30); expect(r.cashFailures).toBe(0)
  })
  it('is seed-reproducible and does not mutate actual data', () => {
    const u = user(); u.simulation.analysis.monteCarlo.investmentVolatility = 30
    const original = JSON.stringify(u)
    expect(runMonteCarlo(u)).toEqual(runMonteCarlo(u))
    expect(JSON.stringify(u)).toBe(original)
    const a = seededRandom(42); const b = seededRandom(42)
    expect(Array.from({ length: 100 }, a)).toEqual(Array.from({ length: 100 }, b))
  })
  it('does not include failed paths as invented zero-wealth observations', () => {
    const u = user(); u.profile.monthlyExpenses = 100
    const r = runMonteCarlo(u)
    expect(r.cashFailures).toBe(30); expect(r.completed).toBe(0)
    expect(r.median).toBeNull(); expect(r.targetHits).toBe(0)
  })
  it('respects perfect correlation between equal-volatility price groups', () => {
    const u = user(); u.wealth.accounts.push(account({ id: 'property', kind: 'property', value: 1000 }))
    u.simulation.analysis.monteCarlo = { ...u.simulation.analysis.monteCarlo, investmentVolatility: 30, propertyVolatility: 30, correlation: 1 }
    const a = runMonteCarlo(u)
    u.wealth.accounts.find(a => a.id === 'etf')!.value = 2000
    u.wealth.accounts.find(a => a.id === 'property')!.value = 0
    const b = runMonteCarlo(u)
    expect(a.median).toBeCloseTo(b.median!, 6)
  })
  it('uses entered Bernoulli payout chance and deterministic triangular payout in degenerate cases', () => {
    const u = user(); u.wealth.projection.cashFlowMode = 'finance'
    u.finance.salary.directIncludesExtras = false
    u.finance.salary.bonuses = [{ id: 'bonus', name: '테스트', payMonth: '2026-01', basis: 'fixed', conservative: 100, neutral: 100, optimistic: 100, withholdingPercent: 0, probabilityPercent: 100, confirmed: false }]
    u.simulation.analysis.monteCarlo.sampleBonuses = true
    expect(runMonteCarlo(u).median).toBe(1100)
    u.finance.salary.bonuses[0].probabilityPercent = 0
    expect(runMonteCarlo(u).median).toBe(1000)
    u.finance.salary.bonuses[0].probabilityPercent = null
    expect(runMonteCarlo(u).errors.join()).toContain('지급 확률')
  })
  it('computes interpolated percentiles without sorting the original array', () => {
    const values = [30, 10, 20]
    expect(percentile(values, 0.5)).toBe(20)
    expect(percentile([], 0.5)).toBeNull()
    expect(values).toEqual([30, 10, 20])
  })
  it('preserves selected deterministic bonus scenarios when bonus sampling is disabled', () => {
    const u = user(); u.wealth.projection.cashFlowMode = 'finance'
    u.finance.salary.directIncludesExtras = false
    u.finance.salary.bonusScenario = 'conservative'
    u.finance.salary.bonuses = [{ id: 'bonus', name: '테스트', payMonth: '2026-01', basis: 'fixed', conservative: 10, neutral: 100, optimistic: 1000, withholdingPercent: 0, probabilityPercent: 100, confirmed: false }]
    expect(runMonteCarlo(u).median).toBe(1010)
    u.finance.salary.bonusScenario = 'optimistic'
    expect(runMonteCarlo(u).median).toBe(2000)
  })
  it('uses explicit policy probabilities, counts distribution tax once and rejects invented probabilities', () => {
    const u = user(); u.wealth.projection.months = 1
    const investment = u.wealth.accounts.find(a => a.id === 'etf')!
    investment.annualDistributionPercent = 12
    u.simulation.analysis.monteCarlo.regimes = [{ id: 'r', name: 'test only', probability: 100, distributionTax: 100, annualFee: 0, monthlyIncomeDelta: 50, monthlyExpenseDelta: 10, variableRateDelta: 0 }]
    expect(runMonteCarlo(u).median).toBe(1040)
    u.simulation.analysis.monteCarlo.regimes[0].probability = null
    expect(runMonteCarlo(u).errors.join()).toContain('확률')
  })
  it('reduces optional shocks to deterministic outcomes when explicitly zero and reproduces nonzero draws', () => {
    const u = user()
    u.simulation.analysis.monteCarlo.distributionVolatility = 0
    u.simulation.analysis.monteCarlo.expenseVolatility = 0
    expect(runMonteCarlo(u).median).toBe(1000)
    u.simulation.analysis.monteCarlo.distributionVolatility = 30
    u.wealth.accounts.find(a => a.id === 'etf')!.annualDistributionPercent = 12
    expect(runMonteCarlo(u)).toEqual(runMonteCarlo(u))
  })
})
