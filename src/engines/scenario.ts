import type { UserData } from '../domain/types'
import type { PredictionSnapshot, Scenario, SimulationBase } from '../domain/simulation'
import { emptyAdjustments } from '../domain/simulation'
import { currentOverrides, housingProjectionSettings, runProjection } from './projection'
import { applyStress } from './analysis'

export const ENGINE_VERSION = '0.11.0'
export function captureBase(user: UserData): SimulationBase {
  const options = currentOverrides(user)
  return structuredClone({
    profile: user.profile, finance: { ...user.finance, cashRecords: [] },
    wealth: user.wealth,
    events: user.simulation.applyEvents ? user.simulation.events : [],
    transactions: options.transactions ?? [],
    housingAssumptions: options.housingAssumptions,
    liveSources: true,
  })
}

export function applyCurrentFinances(base: SimulationBase, user: UserData): SimulationBase {
  return {
    ...base, profile: user.profile, finance: { ...user.finance, cashRecords: [] },
    wealth: { ...user.wealth, projection: base.wealth.projection }, liveSources: true,
  }
}
export function projectScenario(base: SimulationBase, scenario: Scenario, months = base.wealth.projection.months, additionalIncome = 0) {
  const working = structuredClone(base)
  const a = scenario.adjustments
  const errors: string[] = []
  const config = working.wealth.projection = housingProjectionSettings(working.wealth.projection, a.housing ? a.housing.assumptions : working.housingAssumptions)
  config.months = months
  if (a.cashReserve !== undefined) config.cashReserve = a.cashReserve
  if (a.economy) config.economy = { ...config.economy, ...a.economy }
  const addInvestmentDelta = (rates: NonNullable<typeof config.economy>) => {
    if (rates.investment === undefined) return rates
    const investment = rates.investment + a.investmentReturnDelta
    if (investment < -100 || investment > 1000) errors.push('조정 후 공통 투자 수익률이 허용 범위를 벗어났습니다.')
    return { ...rates, investment }
  }
  const commonInvestment = config.economy?.investment
  if (config.economy) config.economy = addInvestmentDelta(config.economy)
  if (config.economyYears) config.economyYears = config.economyYears.map(year => ({ ...year, rates: addInvestmentDelta(year.rates) }))
  if (a.allocation && Object.values(a.allocation.bonus).some(rate => rate > 0) && !base.liveSources && config.cashFlowMode !== 'finance') {
    errors.push('성과급을 별도로 배분하려면 미래 현금흐름을 급여·근무·성과급 기준으로 바꾸고 비교 기준을 다시 고정하세요.')
  }
  for (const account of working.wealth.accounts) {
    if (commonInvestment === undefined && (account.kind === 'investment' || account.kind === 'pension')) {
      account.annualReturnPercent += a.investmentReturnDelta
      if (account.annualReturnPercent < -100 || account.annualReturnPercent > 1000) errors.push('조정 후 투자 수익률이 허용 범위를 벗어났습니다.')
    }
  }
  if (a.extraRepayment > 0 && !a.allocation) {
    const loan = working.wealth.loans.find(l => l.id === a.loanId)
    if (!loan) errors.push('추가 상환할 대출을 선택하세요.')
    else loan.extraMonthly += a.extraRepayment
  }
  const events = a.events ?? working.events
  const shock = a.stress ? applyStress(working, a.stress, events) : null
  const result = errors.length ? { rows: [], opening: null, failure: null, errors }
    : runProjection(working, {
      incomeDelta: a.incomeDelta + additionalIncome, expenseDelta: a.expenseDelta, additionalWorkHours: a.additionalWorkHours, workTypeId: a.workTypeId,
      events: shock?.events ?? events, transactions: a.housing?.transactions ?? working.transactions ?? [],
      allocation: a.allocation, rateDelta: shock?.rateDelta,
      liveSources: base.liveSources,
    })
  const warnings: string[] = []
  const limit = working.finance.salary.monthlyWorkLimit
  if (limit !== null && a.additionalWorkHours > limit) warnings.push('추가 근무시간만으로도 사용자 월 한도를 초과합니다.')
  return {
    ...result, warnings,
    extraWorkHours: a.additionalWorkHours * result.rows.length,
  }
}
export function createSnapshot(id: string, name: string, base: SimulationBase, scenarios: Scenario[]): PredictionSnapshot {
  const baseline = { id: 'baseline', name: '기준', adjustments: emptyAdjustments() }
  const baselineResult = projectScenario(base, baseline)
  return {
    id, name, createdAt: new Date().toISOString(), engineVersion: ENGINE_VERSION,
    base: structuredClone(base), scenarios: structuredClone(scenarios),
    monthlyBaseline: baselineResult.rows.map((r, i) => ({
      id: r.month, month: r.month, openingNetWorth: i === 0 ? baselineResult.opening!.netWorth : baselineResult.rows[i - 1].netWorth,
      netWorth: r.netWorth, income: r.income, expenses: r.expenses, interest: r.interest, investmentGain: r.investmentGain,
    })),
    summaries: [baseline, ...scenarios].map(s => {
      const result = projectScenario(base, s)
      return { id: s.id, netWorth: result.rows.at(-1)?.netWorth ?? null, completedMonths: result.rows.length, stopMonth: result.failure?.month ?? null }
    }),
  }
}
