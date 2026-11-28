import { describe, expect, it } from 'vitest'
import { projectionUser } from '../test/fixtures'
import { goalFrontier, planByPriority } from './goalPlanning'

function user() {
  const u = projectionUser(); u.wealth.accounts[0].value = 100
  u.simulation.goals = ['a', 'b'].map((id, i) => ({ id, name: id, target: 100, targetMonth: '2026-01', basis: 'nominal', maxMonthlyIncome: 100, priority: i + 1 }))
  return u
}
describe('priority and exact bounded subset frontier', () => {
  it('retains feasible high-priority goals and lists deferrals without editing records', () => {
    const u = user(); const original = JSON.stringify(u)
    const r = planByPriority(u, 0)
    expect(r.selected?.ids).toEqual(['a']); expect(r.deferred).toEqual(['b'])
    expect(JSON.stringify(u)).toBe(original)
  })
  it('enumerates all subsets and removes dominated same-cost choices', () => {
    const r = goalFrontier(user(), 100)
    expect(r.evaluated).toBe(4)
    expect(r.frontier.map(p => p.ids)).toEqual([['a'], ['a', 'b']])
    expect(r.frontier.map(p => p.income)).toEqual([0, 100])
  })
  it('reports an unfunded basic living model instead of hiding required obligations', () => {
    const u = user(); u.profile.monthlyExpenses = 200
    expect(planByPriority(u, 0).errors.length).toBeGreaterThan(0)
    expect(goalFrontier(u, 0).frontier).toHaveLength(0)
  })
  it('bounds exact enumeration and permits zero goals only internally as the baseline', () => {
    const u = user()
    u.simulation.goals = Array.from({ length: 9 }, (_, i) => ({ ...u.simulation.goals[0], id: `${i}` }))
    expect(goalFrontier(u, 100).errors.length).toBeGreaterThan(0)
    u.simulation.goals = []
    expect(planByPriority(u, 100).errors.length).toBeGreaterThan(0)
  })
})
