import type { UserData } from '../domain/types'
import { currentOverrides, runProjection } from './projection'
import { monthIndex } from './salary'

export interface MultiGoalResult {
  status: 'met' | 'solved' | 'infeasible' | 'invalid'
  monthlyIncome: number | null
  totalWithdrawals: number
  completedMonths: number
  stopMonth: string | null
  reason: string
}
/** Opt-in spending interpretation, not a reinterpretation of net-worth milestone goals. */
export function solveSharedGoals(user: UserData, maxMonthlyIncome: number, options: { fixedBudget?: boolean; endMonth?: string } = {}): MultiGoalResult {
  const goals = [...user.simulation.goals].sort((a, b) => a.targetMonth.localeCompare(b.targetMonth) || a.priority - b.priority || a.id.localeCompare(b.id))
  const base: MultiGoalResult = { status: 'invalid', monthlyIncome: null, totalWithdrawals: 0, completedMonths: 0, stopMonth: null, reason: '' }
  if (!goals.length || goals.length > 50 || !Number.isSafeInteger(maxMonthlyIncome) || maxMonthlyIncome < 0 || maxMonthlyIncome > 1e9) return { ...base, reason: '1~50개 목표와 월 추가 수입 한도(0~10억원)가 필요합니다.' }
  const start = monthIndex(user.wealth.projection.startMonth)
  const offsets = goals.map(g => monthIndex(g.targetMonth) - start)
  if (offsets.some(n => n < 0 || n >= 1200)) return { ...base, reason: '모든 목표 월은 시작 월부터 1~1,200개월 안이어야 합니다.' }
  if (goals.some(g => g.basis === 'real') && user.wealth.projection.inflationPercent === null) return { ...base, reason: '실질 목표를 환산할 물가상승률이 필요합니다.' }
  const working = structuredClone(user)
  const end = options.endMonth ? monthIndex(options.endMonth) - start : Math.max(...offsets)
  if (!Number.isSafeInteger(end) || end < Math.max(...offsets) || end >= 1200) return { ...base, reason: '공통 비교 종료 월을 확인하세요.' }
  working.wealth.projection.months = end + 1
  const overrides = currentOverrides(user)
  const withdrawals = goals.map((g, i) => {
    const amount = Math.round(g.target * (g.basis === 'real' ? (1 + user.wealth.projection.inflationPercent! / 100) ** (offsets[i] / 12) : 1))
    return { id: `shared-goal-${g.id}`, name: `${g.name} 목적 출금`, category: '목표 목적 출금', startMonth: g.targetMonth, endMonth: null, frequency: 'once' as const, kind: 'expense' as const, direction: 'increase' as const, amount }
  })
  base.totalWithdrawals = withdrawals.reduce((sum, e) => sum + e.amount, 0)
  const evaluate = (incomeDelta: number) => runProjection(working, { ...overrides, incomeDelta, events: [...(overrides.events ?? []), ...withdrawals] })
  const complete = (r: ReturnType<typeof evaluate>) => !r.errors.length && !r.failure && r.rows.length === working.wealth.projection.months
  if (options.fixedBudget) {
    const result = evaluate(maxMonthlyIncome)
    return { ...base, status: result.errors.length ? 'invalid' : complete(result) ? 'met' : 'infeasible', monthlyIncome: complete(result) ? maxMonthlyIncome : null, completedMonths: result.rows.length, stopMonth: result.failure?.month ?? null, reason: result.errors[0] ?? (complete(result) ? '고정 공유 예산에서 목적 출금을 충족합니다.' : '고정 공유 예산에서 목적 출금을 충족하지 못합니다.') }
  }
  const initial = evaluate(0)
  if (initial.errors.length) return { ...base, reason: initial.errors[0] }
  if (complete(initial)) return { ...base, status: 'met', monthlyIncome: 0, completedMonths: initial.rows.length, reason: '추가 수입 없이 모든 목적 출금과 필수 지급을 충족합니다.' }
  const maximum = evaluate(maxMonthlyIncome)
  if (!complete(maximum)) return { ...base, status: 'infeasible', completedMonths: maximum.rows.length, stopMonth: maximum.failure?.month ?? null, reason: maximum.errors[0] ?? '공유 한도 내에서는 모든 목표 출금을 충족하지 못합니다. 목표 금액·시점·한도를 조정하세요.' }
  let low = 0; let high = maxMonthlyIncome
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (complete(evaluate(middle))) high = middle
    else low = middle
  }
  return { ...base, status: 'solved', monthlyIncome: high, completedMonths: maximum.rows.length, reason: '모든 목표 출금을 하나의 월별 원장에서 충족하는 최소 고정 추가 세후 수입입니다.' }
}
