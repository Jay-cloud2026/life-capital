import type { UserData } from '../domain/types'
import type { Goal } from '../domain/simulation'
import { currentOverrides, runProjection } from './projection'
import { monthIndex } from './salary'
import { projectScenario } from './scenario'

export interface GoalResult {
  status: 'met' | 'solved' | 'infeasible' | 'invalid'
  monthlyIncome: number | null
  projectedNetWorth: number | null
  projectedMonth?: string | null
  reason: string
}
/** Bounded integer binary search; no unbounded extra work or implicit investment return. */
export function solveGoal(user: UserData, goal: Goal): GoalResult {
  const scenario = user.simulation.scenarios.find(item => item.id === goal.scenarioId)
  const base = goal.scenarioId ? user.simulation.base : null
  if (goal.scenarioId && (!scenario || !base)) return { status: 'invalid', monthlyIncome: null, projectedNetWorth: null, reason: '연결된 재무 전략을 찾을 수 없습니다. 목표 설정에서 계산 기준을 다시 선택하세요.' }
  const months = monthIndex(goal.targetMonth) - monthIndex(base?.wealth.projection.startMonth ?? user.wealth.projection.startMonth) + 1
  if (months < 1 || months > 1200) return { status: 'invalid', monthlyIncome: null, projectedNetWorth: null, reason: '목표 날짜는 시작 월부터 1~1,200개월 안이어야 합니다.' }
  const working = structuredClone(user)
  working.wealth.projection.months = months
  const overrides = currentOverrides(user)
  function evaluate(incomeDelta: number) {
    const r = base && scenario ? projectScenario(base, scenario, months, incomeDelta) : runProjection(working, { ...overrides, incomeDelta })
    const last = r.rows.at(-1)
    return {
      result: r,
      value: last ? goal.basis === 'real' ? last.realNetWorth : last.netWorth : null,
      feasible: r.rows.length === months && !r.failure && !r.errors.length,
    }
  }
  const baseline = evaluate(0)
  const reached = (value: number) => value + 1e-7 >= goal.target
  const targetDate = (result: typeof baseline.result) => result.rows.find(row => reached(goal.basis === 'real' ? row.realNetWorth : row.netWorth))?.month ?? null
  if (baseline.result.errors.length) return { status: 'invalid', monthlyIncome: null, projectedNetWorth: null, reason: baseline.result.errors[0] }
  if (baseline.feasible && reached(baseline.value!)) return { status: 'met', monthlyIncome: 0, projectedNetWorth: baseline.value, projectedMonth: targetDate(baseline.result), reason: '현재 가정으로 목표를 충족합니다.' }
  const maximum = evaluate(goal.maxMonthlyIncome)
  if (!maximum.feasible || !reached(maximum.value!)) return { status: 'infeasible', monthlyIncome: null, projectedNetWorth: maximum.feasible ? maximum.value : null, reason: '입력한 월 추가 수입 한도 내에서는 현금 부족 해소와 목표 달성을 동시에 충족하지 못합니다.' }
  let low = 0
  let high = goal.maxMonthlyIncome
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    const attempt = evaluate(middle)
    if (attempt.feasible && reached(attempt.value!)) high = middle
    else low = middle
  }
  const final = evaluate(high)
  return { status: 'solved', monthlyIncome: high, projectedNetWorth: final.value, projectedMonth: targetDate(final.result), reason: '매월 같은 명목 세후 추가 수입을 얻는 조건의 최소 정수 원 추정입니다.' }
}
