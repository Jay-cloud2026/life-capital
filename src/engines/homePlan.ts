import type { UserData } from '../domain/types'
import type { HousingAssumptions, HousingStrategy } from '../domain/transactions'
import { annualProjection, currentOverrides, runProjection, type ProjectionResult } from './projection'
import { monthIndex, shiftMonth } from './salary'

export function planWithoutPurchase(user: UserData, assumptions: HousingAssumptions) {
  return runProjection(user, { ...currentOverrides(user), transactions: [], housingAssumptions: assumptions })
}

export function purchaseTiming(baseline: ProjectionResult, today: string, target: string, cash: number | null, required: number | null) {
  if (cash === null || required === null) return { first: null, additionalMonthly: null, targetCash: null }
  const months = monthIndex(target) - monthIndex(today)
  // Use today's balance for this month's estimate; use projected month-end savings for later months.
  const targetCash = target === today ? cash : baseline.rows.find(row => row.month === target)?.cash ?? null
  const first = cash >= required ? today : baseline.rows.find(row => row.month > today && row.cash >= required)?.month ?? null
  return { first, targetCash, additionalMonthly: months > 0 && targetCash !== null ? Math.max(0, Math.ceil((required - targetCash) / months)) : null }
}

export function projectHomePlan(user: UserData, plan: HousingStrategy, baseline: ProjectionResult) {
  const options = { ...currentOverrides(user), transactions: plan.transactions, housingAssumptions: plan.assumptions }
  const result = runProjection(user, options)
  const buy = plan.transactions.find(item => item.kind === 'buy')
  if (!buy) return { result, alternatives: [], points: [] }
  const months = user.wealth.projection.months
  const start = user.wealth.projection.startMonth
  const incomes = new Map(baseline.rows.map(row => [row.month, row.income]))
  const shocks = ['집값 10% 하락', '소득 10% 감소'].map((name, index) => ({
    name, result: runProjection(user, { ...options, paths: Array.from({ length: months }, (_, i) => {
      const month = shiftMonth(start, i)
      return { bonusValues: {}, investmentMultiplier: 1, rateDelta: 0,
        propertyMultiplier: index === 0 && month === shiftMonth(buy.month, 1) ? 0.9 : 1,
        incomeDelta: index === 1 && month >= buy.month ? -(incomes.get(month) ?? 0) * 0.1 : 0 }
    }) }),
  }))
  const alternatives = [{ name: '집을 사지 않고 유지', result: baseline }]
  if (buy.newLoan) {
    const higherRate = { ...buy, newLoan: { ...buy.newLoan, annualRate: buy.newLoan.annualRate + 1.5 } }
    alternatives.push({ name: '계약 전 금리 +1.5%p', result: runProjection(user, {
      ...options, transactions: plan.transactions.map(item => item.id === buy.id ? higherRate : item),
    }) })
  }
  alternatives.push(...shocks)
  let cumulativeInterest = 0
  const points = annualProjection(result.rows).map(year => {
    cumulativeInterest += year.interest
    return { month: year.closing.month, netWorth: year.closing.netWorth, realNetWorth: year.closing.realNetWorth,
      debt: year.closing.debt - year.closing.tenantDeposits, cumulativeInterest }
  })
  return { result, alternatives, points }
}
