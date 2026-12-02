import { describe, expect, it } from 'vitest'
import { createEmptyState } from '../domain/defaults'
import { emptyAdjustments } from '../domain/simulation'
import { parseBackup, serializeBackup } from '../storage/store'
import { account, projectionUser } from '../test/fixtures'
import { planWithoutPurchase, purchaseTiming } from './homePlan'
import { captureBase, projectScenario } from './scenario'

describe('guided purchase planning', () => {
  it('uses the opening cash this month and projected savings for later target months', () => {
    const user = projectionUser()
    user.profile.monthlyTakeHome = 2_000_000
    user.profile.monthlyExpenses = 1_000_000
    user.wealth.accounts[0].value = 10_000_000
    const baseline = planWithoutPurchase(user, {})

    expect(purchaseTiming(baseline, '2026-01', '2026-01', 10_000_000, 15_000_000)).toEqual({
      first: '2026-05', targetCash: 10_000_000, additionalMonthly: null,
    })
    expect(purchaseTiming(baseline, '2026-01', '2026-03', 10_000_000, 15_000_001)).toEqual({
      first: '2026-06', targetCash: 13_000_000, additionalMonthly: 1_000_001,
    })
    expect(purchaseTiming(baseline, '2026-01', '2026-03', null, 15_000_000).first).toBeNull()
  })

  it('round-trips offers and scoped rates without applying them to unrelated scenarios', () => {
    const state = createEmptyState()
    const user = state.user = projectionUser()
    user.wealth.accounts.push(account({ id: 'investment', kind: 'investment', value: 100_000 }))
    user.wealth.projection.economyYears = [{ id: '2026', year: 2026, rates: { investment: 10 } }]
    const housing = user.simulation.housing
    housing.loanOffers = [{ id: 'offer', name: 'My offer', rate: 0, cap: 20_000_000, ltv: null, years: 20 }]
    housing.strategies = [{ id: 'active', name: 'Active', transactions: [], assumptions: { investment: 20 } }]
    housing.activeStrategyId = 'active'
    user.simulation.base = captureBase(user)
    user.simulation.scenarios = [{ id: 'alternate', name: 'Alternate', adjustments: {
      ...emptyAdjustments(), housing: { name: 'Different housing assumptions', transactions: [], assumptions: { investment: 30 } },
    } }]

    const restored = parseBackup(serializeBackup(state)).user
    const base = restored.simulation.base!
    const common = { id: 'base', name: 'Base', adjustments: emptyAdjustments() }
    const none = { ...common, adjustments: { ...common.adjustments, housing: { name: 'No purchase', transactions: [] } } }
    expect(restored.simulation.housing.loanOffers).toEqual(housing.loanOffers)
    expect(restored.simulation.housing.strategies).toEqual(housing.strategies)
    expect(base.wealth.projection.economyYears).toEqual(user.wealth.projection.economyYears)
    expect(projectScenario(base, common).rows.at(-1)?.netWorth).toBeCloseTo(120_000)
    expect(projectScenario(base, none).rows.at(-1)?.netWorth).toBeCloseTo(110_000)
    expect(projectScenario(base, restored.simulation.scenarios[0]).rows.at(-1)?.netWorth).toBeCloseTo(130_000)
    expect(restored.wealth.accounts).toEqual(user.wealth.accounts)
  })
})
