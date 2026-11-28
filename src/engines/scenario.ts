import type { UserData } from '../domain/types'
import type { PredictionSnapshot, Scenario, SimulationBase } from '../domain/simulation'
import { emptyAdjustments } from '../domain/simulation'
import { currentOverrides, runProjection } from './projection'

export const ENGINE_VERSION = '0.8.0'
export function captureBase(user: UserData): SimulationBase {
  return structuredClone({
    profile: user.profile, finance: { ...user.finance, cashRecords: [] }, wealth: user.wealth,
    events: user.simulation.applyEvents ? user.simulation.events : [],
    transactions: currentOverrides(user).transactions ?? [],
  })
}
export function projectScenario(base: SimulationBase, scenario: Scenario) {
  const working = structuredClone(base)
  const a = scenario.adjustments
  const errors: string[] = []
  for (const account of working.wealth.accounts) {
    if (account.kind === 'investment' || account.kind === 'pension') {
      account.annualReturnPercent += a.investmentReturnDelta
      if (account.annualReturnPercent < -100 || account.annualReturnPercent > 1000) errors.push('조정 후 투자 수익률이 허용 범위를 벗어났습니다.')
    }
  }
  if (a.extraRepayment > 0) {
    const loan = working.wealth.loans.find(l => l.id === a.loanId)
    if (!loan) errors.push('추가 상환할 대출을 선택하세요.')
    else loan.extraMonthly += a.extraRepayment
  }
  const result = errors.length ? { rows: [], opening: null, failure: null, errors }
    : runProjection(working, { incomeDelta: a.incomeDelta, expenseDelta: a.expenseDelta, additionalWorkHours: a.additionalWorkHours, workTypeId: a.workTypeId, events: base.events, transactions: base.transactions ?? [] })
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
