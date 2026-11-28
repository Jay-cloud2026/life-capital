import type { UserData } from '../domain/types'
import type { Goal } from '../domain/simulation'
import { monthIndex } from './salary'
import { solveSharedGoals } from './multiGoal'

export interface GoalPlan { ids: string[]; income: number; count: number; priorityScore: number; withdrawals: number }
export interface GoalPlanningResult { errors: string[]; selected: GoalPlan | null; deferred: string[]; frontier: GoalPlan[]; evaluated: number }
const endMonth = (goals: Goal[]) => goals.map(g => g.targetMonth).sort().at(-1)!
function withGoals(user: UserData, goals: Goal[], end: string) {
  return { ...user, simulation: { ...user.simulation, goals: goals.length ? goals : [{ id: 'empty-plan', name: '기본 생활비 충족 확인', target: 0, targetMonth: end, basis: 'nominal' as const, maxMonthlyIncome: 0, priority: 100 }] } }
}
const plan = (goals: Goal[], income: number, withdrawals: number): GoalPlan => ({ ids: goals.map(g => g.id), income, count: goals.length, priorityScore: goals.reduce((sum, g) => sum + 101 - g.priority, 0), withdrawals })
export function planByPriority(user: UserData, maximum: number): GoalPlanningResult {
  const goals = [...user.simulation.goals].sort((a, b) => a.priority - b.priority || a.targetMonth.localeCompare(b.targetMonth) || a.id.localeCompare(b.id))
  const result: GoalPlanningResult = { errors: [], selected: null, deferred: [], frontier: [], evaluated: 0 }
  if (!goals.length) return { ...result, errors: ['목표를 먼저 등록하세요.'] }
  const end = endMonth(goals)
  const base = solveSharedGoals(withGoals(user, [], end), maximum, { fixedBudget: true, endMonth: end })
  if (base.status === 'invalid' || base.status === 'infeasible') return { ...result, errors: [base.reason] }
  const selected: Goal[] = []
  for (const goal of goals) {
    const r = solveSharedGoals(withGoals(user, [...selected, goal], end), maximum, { fixedBudget: true, endMonth: end })
    result.evaluated++
    if (r.status === 'invalid') return { ...result, errors: [r.reason] }
    if (r.status !== 'infeasible') selected.push(goal)
    else result.deferred.push(goal.id)
  }
  const minimal = solveSharedGoals(withGoals(user, selected, end), maximum, { endMonth: end })
  result.selected = plan(selected, minimal.monthlyIncome!, minimal.totalWithdrawals)
  return result
}
/** Exact non-dominated frontier over every subset within an explicit, bounded model size. */
export function goalFrontier(user: UserData, maximum: number, progress?: (done: number, total: number) => void): GoalPlanningResult {
  const goals = user.simulation.goals
  const result: GoalPlanningResult = { errors: [], selected: null, deferred: [], frontier: [], evaluated: 0 }
  if (!goals.length || goals.length > 8) return { ...result, errors: ['정확 부분집합 프런티어는 1~8개 목표만 지원합니다. 우선순위 계획은 전체 등록 목표에 사용할 수 있습니다.'] }
  const end = endMonth(goals)
  const months = monthIndex(end) - monthIndex(user.wealth.projection.startMonth) + 1
  const total = 2 ** goals.length
  if (months < 1 || months > 1200 || total * 32 * months * (user.wealth.accounts.length + user.wealth.loans.length + 1) > 15_000_000) return { ...result, errors: ['정확 프런티어 연산 한도 초과입니다. 목표 수·기간·계정 수를 줄이세요.'] }
  const candidates: GoalPlan[] = []
  for (let mask = 0; mask < total; mask++) {
    const selected = goals.filter((_, i) => mask & 1 << i)
    const r = solveSharedGoals(withGoals(user, selected, end), maximum, { endMonth: end })
    if (r.status === 'invalid') return { ...result, errors: [r.reason] }
    if (r.monthlyIncome !== null) candidates.push(plan(selected, r.monthlyIncome, r.totalWithdrawals))
    result.evaluated++
    progress?.(result.evaluated, total)
  }
  result.frontier = candidates.filter(a => !candidates.some(b => b.income <= a.income && b.count >= a.count && b.priorityScore >= a.priorityScore && (b.income < a.income || b.count > a.count || b.priorityScore > a.priorityScore)))
    .sort((a, b) => a.income - b.income || b.priorityScore - a.priorityScore)
  if (!result.frontier.length) result.errors.push('공유 예산으로 기본 필수 지급조차 충족할 수 없습니다.')
  return result
}
