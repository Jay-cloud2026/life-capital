import { describe, expect, it } from 'vitest'
import { projectionUser } from '../test/fixtures'
import { emptyAdjustments, type Goal, type LifeEvent } from '../domain/simulation'
import { captureBase, createSnapshot, projectScenario } from './scenario'
import { solveGoal } from './goal'
import { projectCurrent, runProjection } from './projection'
import { parseSimulation } from '../storage/simulationValidation'

const event: LifeEvent = { id: 'event', name: '여행', category: '여행', startMonth: '2026-02', endMonth: null, kind: 'expense', direction: 'increase', frequency: 'once', amount: 50 }
const goal: Goal = { id: 'goal', name: '목표', target: 1200, targetMonth: '2026-12', basis: 'nominal', maxMonthlyIncome: 1000, priority: 1 }
describe('scenario isolation and prediction snapshots', () => {
  it('uses a frozen shared starting point and leaves actual data untouched', () => {
    const u = projectionUser(); u.profile.monthlyTakeHome = 10
    const base = captureBase(u)
    u.profile.monthlyTakeHome = 1000
    const scenario = { id: 's', name: '추가수입', adjustments: { ...emptyAdjustments(), incomeDelta: 5 } }
    expect(projectScenario(base, scenario).rows.at(-1)?.netWorth).toBe(180)
    expect(base.profile.monthlyTakeHome).toBe(10)
    expect(u.profile.monthlyTakeHome).toBe(1000)
  })
  it('copies scenario configuration without sharing mutable references', () => {
    const original = { id: 's', name: '원본', adjustments: emptyAdjustments() }
    const copy = structuredClone(original)
    copy.adjustments.incomeDelta = 999
    expect(original.adjustments.incomeDelta).toBe(0)
  })
  it('keeps saved forecast settings and results unchanged after editing current assumptions', () => {
    const u = projectionUser(); u.profile.monthlyTakeHome = 10
    const base = captureBase(u)
    const scenarios = [{ id: 's', name: '수입확대', adjustments: { ...emptyAdjustments(), incomeDelta: 5 } }]
    const snapshot = createSnapshot('saved', '예측', base, scenarios)
    base.profile.monthlyTakeHome = 500
    scenarios[0].adjustments.incomeDelta = 100
    expect(snapshot.summaries[1].netWorth).toBe(180)
    expect(snapshot.base.profile.monthlyTakeHome).toBe(10)
    expect(snapshot.scenarios[0].adjustments.incomeDelta).toBe(5)
  })
  it('does not copy actual cash records into virtual comparison inputs', () => {
    const u = projectionUser()
    u.finance.cashRecords = [{ id: 'actual', date: '2026-01-01', kind: 'income', category: '급여', amount: 100, note: '실제' }]
    expect(captureBase(u).finance.cashRecords).toEqual([])
    expect(u.finance.cashRecords).toHaveLength(1)
  })
  it('flags incomplete extra-work rules and invalid return assumptions rather than generating results', () => {
    const base = captureBase(projectionUser())
    const r = projectScenario(base, { id: 's', name: '근무', adjustments: { ...emptyAdjustments(), additionalWorkHours: 10, workTypeId: 'missing' } })
    expect(r.errors.join()).toContain('추가 근무')
    expect(r.rows).toHaveLength(0)
  })
})
describe('bounded goal solver', () => {
  it('finds the minimum integer monthly income for a checkable zero-return example', () => {
    expect(solveGoal(projectionUser(), goal).monthlyIncome).toBe(100)
  })
  it('reports a target already met without extra income', () => {
    const u = projectionUser(); u.wealth.accounts[0].value = 1200
    expect(solveGoal(u, goal)).toMatchObject({ status: 'met', monthlyIncome: 0 })
  })
  it('does not pretend a target is feasible outside the user income limit', () => {
    expect(solveGoal(projectionUser(), { ...goal, maxMonthlyIncome: 50 }).status).toBe('infeasible')
  })
  it('can solve for enough income to cover mandatory cash deficits as well as the target', () => {
    const u = projectionUser(); u.profile.monthlyExpenses = 50
    expect(solveGoal(u, goal).monthlyIncome).toBe(150)
  })
  it('handles real purchasing power and rejects out-of-period target dates', () => {
    const u = projectionUser(); u.wealth.projection.inflationPercent = 100
    expect(solveGoal(u, { ...goal, basis: 'real' }).monthlyIncome).toBe(200)
    expect(solveGoal(u, { ...goal, targetMonth: '2025-12' }).status).toBe('invalid')
  })
  it('does not invent missing financial information during reverse solving', () => {
    const u = projectionUser(); u.profile.monthlyTakeHome = null
    expect(solveGoal(u, goal).status).toBe('invalid')
  })
})
describe('life events and validation', () => {
  it('applies one-time expenses only once', () => {
    const u = projectionUser(); u.wealth.accounts[0].value = 100
    const rows = runProjection(u, { events: [event] }).rows
    expect(rows[0].netWorth).toBe(100); expect(rows[1].netWorth).toBe(50); expect(rows[2].netWorth).toBe(50)
  })
  it('applies recurring events only in their specified range', () => {
    const u = projectionUser()
    const rows = runProjection(u, { events: [{ ...event, kind: 'income', frequency: 'monthly', endMonth: '2026-03' }] }).rows
    expect(rows[0].income).toBe(0); expect(rows[1].income).toBe(50); expect(rows[2].income).toBe(50); expect(rows[3].income).toBe(0)
  })
  it('pauses and resumes base salary without editing the real salary', () => {
    const u = projectionUser(); u.profile.monthlyTakeHome = 100
    const rows = runProjection(u, { events: [{ ...event, kind: 'pauseSalary', amount: 0, frequency: 'monthly', endMonth: '2026-03' }] }).rows
    expect(rows.slice(0, 4).map(r => r.income)).toEqual([100, 0, 0, 100])
    expect(u.profile.monthlyTakeHome).toBe(100)
  })
  it('does not manufacture income from expense cuts beyond current spending', () => {
    const u = projectionUser()
    const r = runProjection(u, { expenseDelta: -100 })
    expect(r.rows[0].expenses).toBe(0); expect(r.rows[0].income).toBe(0)
  })
  it('requires an explicit opt-in before timeline events affect the main projection', () => {
    const u = projectionUser(); u.simulation.events = [{ ...event, kind: 'income' }]
    expect(projectCurrent(u).rows[1].income).toBe(0)
    u.simulation.applyEvents = true
    expect(projectCurrent(u).rows[1].income).toBe(50)
  })
  it('round-trips simulation state and rejects duplicate IDs and invalid event intervals', () => {
    const u = projectionUser(); u.simulation.goals = [goal]; u.simulation.events = [event]
    expect(parseSimulation(u.simulation)).toEqual(u.simulation)
    u.simulation.events.push({ ...event })
    expect(() => parseSimulation(u.simulation)).toThrow('중복')
    u.simulation.events = [{ ...event, endMonth: '2026-01' }]
    expect(() => parseSimulation(u.simulation)).toThrow('종료')
  })
})
