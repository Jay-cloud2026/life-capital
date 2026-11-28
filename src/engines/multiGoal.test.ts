import { describe, expect, it } from 'vitest'
import { projectionUser } from '../test/fixtures'
import { solveSharedGoals } from './multiGoal'

function user() {
  const u = projectionUser()
  u.wealth.accounts[0].value = 100
  u.simulation.goals = ['a', 'b'].map((id, i) => ({ id, name: id, target: 100, targetMonth: `2026-0${i + 1}`, basis: 'nominal', maxMonthlyIncome: 999, priority: i + 1 }))
  return u
}
describe('shared-budget opt-in goal withdrawals', () => {
  it('cannot fund two withdrawals with the same opening cash', () => {
    const u = user(); const original = JSON.stringify(u)
    expect(solveSharedGoals(u, 100).monthlyIncome).toBe(50)
    expect(JSON.stringify(u)).toBe(original)
  })
  it('reports inability within shared cap and does not omit lower priority goals', () => {
    expect(solveSharedGoals(user(), 49).status).toBe('infeasible')
    expect(solveSharedGoals(user(), 49).stopMonth).toBe('2026-02')
  })
  it('supports zero extra income when existing funds suffice', () => {
    const u = user(); u.wealth.accounts[0].value = 200
    expect(solveSharedGoals(u, 0).monthlyIncome).toBe(0)
  })
  it('inflates real goals and validates dates and shared limits', () => {
    const u = user(); u.simulation.goals[1].targetMonth = '2027-01'; u.simulation.goals[1].basis = 'real'
    u.wealth.projection.inflationPercent = 10
    expect(solveSharedGoals(u, 100).totalWithdrawals).toBe(210)
    u.simulation.goals[0].targetMonth = '2025-01'
    expect(solveSharedGoals(u, 100).status).toBe('invalid')
    expect(solveSharedGoals(user(), -1).status).toBe('invalid')
  })
})
