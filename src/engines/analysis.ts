import type { UserData } from '../domain/types'
import type { AnalysisSettings } from '../domain/analysis'
import type { LifeEvent } from '../domain/simulation'
import type { EconomyRates } from '../domain/wealth'
import { financialOverview, liveProjectionInputs } from './financialLedger'
import { currentOverrides, projectCurrent, runProjection } from './projection'
import { monthIndex, shiftMonth } from './salary'

export function runRetirement(user: UserData) {
  const a = user.simulation.analysis
  const { retirementMonth: month, retirementExpenses: expenses, monthlyPension: pension, withdrawalPercent: rate, retirementReturnPercent: returnRate, retirementInflationPercent: inflation, liquidationFeePercent: fee } = a
  if (month === null || expenses === null || pension === null || rate === null || returnRate === null || inflation === null || fee === null) {
    return { requiredCapital: null, projection: null, error: '은퇴 월·생활비·연금·인출률·수익률·물가·현금화 비용 가정을 입력하세요.' }
  }
  const elapsed = monthIndex(month) - monthIndex(user.wealth.projection.startMonth)
  if (elapsed < 0 || elapsed >= user.wealth.projection.months) return { requiredCapital: null, projection: null, error: '은퇴 월은 미래 자산의 설정 기간 안이어야 합니다.' }
  const gap = Math.max(0, expenses - pension)
  const requiredCapital = gap === 0 ? 0 : rate <= 0 ? null : gap * 12 / (rate / 100)
  const projection = runProjection(user, {
    ...currentOverrides(user),
    retirement: { fromMonth: month, monthlyExpenses: expenses, monthlyPension: pension, pensionFromMonth: a.pensionStartMonth ?? month, annualExpenseGrowth: inflation, annualReturn: returnRate, liquidationFeePercent: fee },
  })
  return { requiredCapital, projection, error: null }
}

export function runStress(user: UserData) {
  const working = structuredClone(liveProjectionInputs(user))
  const { events, transactions } = currentOverrides(user)
  const shock = applyStress(working, user.simulation.analysis.stress, events ?? [])
  return { immediateLoss: shock.immediateLoss, baseline: projectCurrent(user), stressed: runProjection(working, { transactions, events: shock.events, rateDelta: shock.rateDelta }) }
}

export function applyStress(working: Pick<UserData, 'finance' | 'wealth'>, s: AnalysisSettings['stress'], existingEvents: LifeEvent[]) {
  let immediateLoss = 0
  for (const asset of working.wealth.accounts) {
    const shock = asset.kind === 'investment' ? s.investmentShockPercent : asset.kind === 'property' ? s.propertyShockPercent : 0
    const loss = -asset.value * shock / 100
    immediateLoss += loss; asset.value -= loss
  }
  if (s.bonusCancelled) working.finance.salary.bonuses = []
  working.finance.flows = working.finance.flows.map(f => f.kind === 'income' && !f.inKind
    ? { ...f, amount: f.amount * (1 - s.sideIncomeCutPercent / 100) }
    : f.kind === 'expense' ? { ...f, annualGrowthPercent: f.annualGrowthPercent + s.inflationDelta } : f)
  if (working.wealth.projection.inflationPercent !== null) working.wealth.projection.inflationPercent += s.inflationDelta
  if (working.wealth.projection.expenseGrowthPercent !== null) working.wealth.projection.expenseGrowthPercent += s.inflationDelta
  const config = working.wealth.projection
  const inflate = (rates: EconomyRates): EconomyRates => ({
    ...rates, ...(rates.inflation === undefined ? {} : { inflation: rates.inflation + s.inflationDelta }),
  })
  if (config.economy) config.economy = inflate(config.economy)
  if (config.economyYears) config.economyYears = config.economyYears.map(year => ({ ...year, rates: inflate(year.rates) }))
  const events = [...existingEvents]
  const start = config.startMonth
  if (s.incomePauseMonths > 0) events.push({ id: 'stress-pause', name: '소득 중단 가정', category: '스트레스', startMonth: start, endMonth: shiftMonth(start, s.incomePauseMonths - 1), kind: 'pauseSalary', frequency: 'monthly', amount: 0, direction: 'increase' })
  if (s.oneOffExpense > 0) events.push({ id: 'stress-cost', name: '목돈 지출 가정', category: '스트레스', startMonth: start, endMonth: null, kind: 'expense', frequency: 'once', amount: s.oneOffExpense, direction: 'increase' })
  return { immediateLoss, events, rateDelta: s.loanRateDelta }
}

export function financialHealth(user: UserData) {
  const month = user.wealth.projection.startMonth
  const { budget, balance, totalAssets, savingRate, emergencyMonths, loanBalance } = financialOverview(user, month)
  const service = user.wealth.loans.length || loanBalance === 0 ? budget.interest + budget.principal + budget.costs : null
  return {
    savingRate,
    debtRatio: balance.debt !== null && totalAssets !== null && totalAssets > 0 ? balance.debt / totalAssets * 100 : null,
    debtServiceRatio: service !== null && budget.income !== null && budget.income > 0 ? service / budget.income * 100 : null,
    emergencyMonths,
  }
}
