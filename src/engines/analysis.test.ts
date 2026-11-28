import { describe, expect, it } from 'vitest'
import { account, loan, projectionUser } from '../test/fixtures'
import { financialHealth, runRetirement, runStress } from './analysis'

function retirementUser() {
  const u = projectionUser()
  u.simulation.analysis = {
    ...u.simulation.analysis, retirementMonth: '2026-01', retirementExpenses: 100,
    monthlyPension: 0, withdrawalPercent: 4, retirementReturnPercent: 0,
    retirementInflationPercent: 0, liquidationFeePercent: 0,
  }
  return u
}
describe('explicit retirement liquidation in the central accounting engine', () => {
  it('requires all retirement assumptions rather than silently choosing a safe withdrawal rate', () => {
    expect(runRetirement(projectionUser()).error).toContain('가정을 입력')
  })
  it('uses annual expense gap / withdrawal rate only as a labelled capital heuristic', () => {
    expect(runRetirement(retirementUser()).requiredCapital).toBe(30000)
  })
  it('handles zero withdrawal rates and pension covering expenses without Infinity', () => {
    const u = retirementUser(); u.simulation.analysis.withdrawalPercent = 0
    expect(runRetirement(u).requiredCapital).toBeNull()
    u.simulation.analysis.monthlyPension = 100
    expect(runRetirement(u).requiredCapital).toBe(0)
  })
  it('liquidates unlocked financial capital only when needed, with no duplicate sale income', () => {
    const u = retirementUser()
    u.wealth.accounts.push(account({ id: 'etf', kind: 'investment', value: 500, principal: 400, monthlyContribution: 1000 }))
    const r = runRetirement(u).projection!
    expect(r.rows).toHaveLength(5)
    expect(r.rows[0].income).toBe(0)
    expect(r.rows[0].netWorth).toBe(400)
    expect(r.rows[0].contributions).toBe(0)
    expect(r.failure?.month).toBe('2026-06')
    expect(u.wealth.accounts[1].value).toBe(500)
  })
  it('deducts liquidation fees once and does not make locked pension assets spendable', () => {
    const u = retirementUser(); u.simulation.analysis.liquidationFeePercent = 10
    u.wealth.accounts.push(account({ id: 'etf', kind: 'investment', value: 1000 }))
    const row = runRetirement(u).projection!.rows[0]
    expect(row.netWorth).toBeCloseTo(1000 - 100 - 100 / 0.9 * 0.1)
    expect(row.investmentGain).toBeCloseTo(-100 / 0.9 * 0.1)
    const locked = retirementUser()
    locked.wealth.accounts.push(account({ id: 'pension', kind: 'pension', value: 1000000, availableFrom: null }))
    expect(runRetirement(locked).projection!.rows).toHaveLength(0)
  })
  it('retains separately modelled side-income while stopping base salary', () => {
    const u = retirementUser(); u.profile.monthlyTakeHome = 1000
    u.wealth.projection.cashFlowMode = 'finance'
    u.finance.flows = [{ id: 'side', name: '부업', kind: 'income', category: '기타', amount: 100, costs: 0, tax: 0, hours: 1, inKind: false, replacementCost: 0, frequency: 'monthly', startMonth: '2026-01', endMonth: null, annualGrowthPercent: 0 }]
    expect(runRetirement(u).projection!.rows[0].income).toBe(100)
    expect(u.profile.monthlyTakeHome).toBe(1000)
  })
})
describe('combined stress tests and transparent health metrics', () => {
  it('applies concurrent shocks without modifying actual data', () => {
    const u = projectionUser(); u.profile.monthlyTakeHome = 100; u.profile.monthlyExpenses = 50
    u.wealth.accounts[0].value = 1000
    u.wealth.accounts.push(account({ id: 'etf', kind: 'investment', value: 1000 }))
    u.simulation.analysis.stress = { ...u.simulation.analysis.stress, incomePauseMonths: 6, investmentShockPercent: -50, oneOffExpense: 100 }
    const original = JSON.stringify(u)
    const r = runStress(u)
    expect(r.immediateLoss).toBe(500)
    expect(r.stressed.rows[0].income).toBe(0)
    expect(r.stressed.rows[0].expenses).toBe(150)
    expect(r.stressed.rows[6].income).toBe(100)
    expect(JSON.stringify(u)).toBe(original)
  })
  it('shows a balloon-payment cash shortfall rather than reporting fictitious repayment', () => {
    const u = projectionUser()
    u.wealth.accounts[0].value = 100
    u.wealth.loans = [loan({ balance: 1000, annualRate: 0, method: 'interestOnly' })]
    expect(runStress(u).stressed.failure?.month).toBe('2026-12')
  })
  it('does not divide health ratios by zero income or zero assets', () => {
    const r = financialHealth(projectionUser())
    expect(r.savingRate).toBeNull()
    expect(r.debtRatio).toBeNull()
    expect(r.debtServiceRatio).toBeNull()
    expect(r.emergencyMonths).toBeNull()
  })
})
