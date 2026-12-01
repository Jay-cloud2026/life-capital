import { describe, expect, it } from 'vitest'
import { createEmptyState } from '../domain/defaults'
import type { FlowItem } from '../domain/finance'
import { emptyAdjustments } from '../domain/simulation'
import { parseBackup } from '../storage/store'
import { account, loan, projectionUser } from '../test/fixtures'
import { calculateCashFlow, flowApplies } from './cashflow'
import { solveGoal } from './goal'
import { runProjection } from './projection'
import { calculateSalary } from './salary'
import { captureBase, projectScenario } from './scenario'

const month = '2026-01'
const expense: FlowItem = {
  id: 'rent', name: '월세', kind: 'expense', category: '월세', amount: 100,
  costs: 0, tax: 0, hours: 0, inKind: false, replacementCost: 0,
  frequency: 'monthly', startMonth: month, endMonth: null, annualGrowthPercent: 0,
}

describe('shared financial settings', () => {
  it('applies an overtime threshold once per work month and allocates pay by payment month', () => {
    const user = projectionUser()
    const s = user.finance.salary
    Object.assign(s, { mode: 'annual', annualGross: 60_000_000, ordinaryHourly: 20_000, monthlyDeductions: 500_000, extraDeductionPercent: 0 })
    Object.assign(s.workTypes[0], { premiumPercent: 50, thresholdHours: 14.4 })
    s.workEntries = [
      { id: 'a', date: '2026-01-02', payMonth: month, hours: 13, typeId: 'work-0' },
      { id: 'b', date: '2026-01-03', payMonth: '2026-02', hours: 7, typeId: 'work-0' },
    ]
    expect(calculateSalary(s, user.profile, month).overtimeGross).toBe(0)
    expect(calculateSalary(s, user.profile, '2026-02').overtimeGross).toBeCloseTo(168_000)
    s.monthlyWork = [{ month, regularHours: null, extra: { 'work-0': 20 } }]
    expect(calculateSalary(s, user.profile, month).net).toBeCloseTo(4_668_000)
    expect(calculateSalary(s, user.profile, '2026-02').overtimeGross).toBe(0)
    expect(s.workEntries).toHaveLength(2)
  })

  it('uses hourly regular hours, distinguishes overlap and does not re-add included pay or bonus', () => {
    const user = projectionUser()
    const s = user.finance.salary
    Object.assign(s, { mode: 'hourly', hourlySource: 'derived', ordinaryHourly: 999, ordinaryWage: 300_000, standardHours: 100, monthlyDeductions: 0, extraDeductionPercent: 0, applyRules: true })
    Object.assign(s.workTypes[0], { premiumPercent: 50, overlapPercent: 50, premiumOnly: true, stackPremiums: true })
    s.monthlyWork = [{ month, regularHours: 30, extra: { 'work-0': 2 } }]
    s.rules = [{ id: 'r', name: '이미 포함된 수당', basis: 'fixed', value: null, hours: null, taxFree: false, includedInBase: true }]
    s.bonuses = [{ id: 'bonus', name: 'OPI', payMonth: month, basis: 'fixed', neutral: 10_000, conservative: null, optimistic: null, withholdingPercent: null, probabilityPercent: null, confirmed: true, includedInBase: true }]
    expect(calculateSalary(s, user.profile, month)).toMatchObject({ net: 96_000, gross: 96_000, addedBonusNet: 0 })
    s.workTypes[0].stackPremiums = false
    expect(calculateSalary(s, user.profile, month).gross).toBe(93_000)
    s.includesWork = true
    expect(calculateSalary(s, user.profile, month).gross).toBe(90_000)
  })

  it('respects dated repetition and excludes linked loans and transfers from spending', () => {
    const f = projectionUser().finance
    f.expenseMode = 'items'
    f.flows = [expense, { ...expense, id: 'manual-loan', linkedLoanId: 'loan' }]
    f.cashRecords = [
      { id: 'a', date: '2026-01-04', kind: 'expense', category: '기타', note: '', amount: 300, transfer: 'deposit' },
      { id: 'b', date: '2026-01-05', kind: 'expense', category: '기타', note: '', amount: 50 },
    ]
    expect(flowApplies({ ...expense, startDate: '2026-01-31', endMonth: '2026-02', endDate: '2026-02-27' }, '2026-02')).toBe(false)
    expect(flowApplies({ ...expense, startDate: '2026-01-31', endMonth: '2026-02', endDate: '2026-02-28' }, '2026-02')).toBe(true)
    expect(calculateCashFlow(f, projectionUser().profile, month, undefined, new Set(['loan'])))
      .toMatchObject({ actualExpenses: 50, actualTransfers: 300, expenses: 100 })
  })

  it('applies yearly overrides once, leaves fixed loans and allowances unchanged, and uses real purchasing power', () => {
    const u = projectionUser()
    u.profile.monthlyExpenses = 100
    u.finance.salary = {
      ...u.finance.salary, mode: 'annual', annualGross: 12_000, monthlyDeductions: 0, applyRules: true,
      rules: [{ id: 'fixed', name: '고정 수당', basis: 'fixed', value: 100, hours: null, taxFree: false, growsWithSalary: false }],
    }
    u.wealth.loans = [loan({ balance: 1200, annualRate: 0, remainingMonths: 48, method: 'interestOnly' }),
      loan({ id: 'variable', balance: 1200, annualRate: 0, remainingMonths: 48, method: 'interestOnly', rateType: 'variable' })]
    u.wealth.projection = {
      ...u.wealth.projection, months: 14, cashFlowMode: 'finance', expensesFollowInflation: true, salaryGrowthPercent: 20,
      economy: { variableLoan: 12 }, economyYears: [{ id: '2026', year: 2026, rates: { salary: 0, inflation: 100 } }],
      salaryChanges: [{ id: 'job', month: '2027-01', percent: 10, kind: 'job' }],
    }
    const { rows } = runProjection(u)
    expect(rows[0].interest).toBe(12)
    expect(rows[12].income).toBeCloseTo(1200)
    expect(rows[12].expenses).toBe(200)
    expect(rows[12].realIncome).toBeCloseTo(600)
    expect(rows[13].income).toBeGreaterThan(1200)
  })

  it('allocates unspent monthly cash and separately paid bonus without changing actual accounts, and restores the strategy', () => {
    const state = createEmptyState()
    state.user = projectionUser()
    const { user } = state
    user.profile.monthlyTakeHome = 1_000
    user.profile.monthlyExpenses = 200
    user.finance.salary.directIncludesExtras = false
    user.finance.salary.bonuses = [{ id: 'b', name: 'TAI', payMonth: month, basis: 'fixed', neutral: 400, conservative: null, optimistic: null, withholdingPercent: 0, probabilityPercent: null, confirmed: true }]
    user.wealth.accounts = [account({ value: 200 }), account({ id: 'invest', kind: 'investment', monthlyContribution: 999 })]
    user.wealth.loans = [loan({ balance: 1_200, extraMonthly: 500 })]
    user.wealth.projection.cashFlowMode = 'finance'
    const base = captureBase(user)
    user.simulation.base = base
    user.simulation.scenarios = [{
      id: 'strategy', name: '성장', adjustments: {
        ...emptyAdjustments(), cashReserve: 300,
        allocation: { monthly: { saving: 0, investment: 50, debt: 0 },
          bonus: { saving: 0, investment: 0, debt: 100 }, depositId: null, investmentId: 'invest', loanId: 'loan' },
      },
    }]
    const restored = parseBackup(JSON.stringify(state)).user.simulation
    const result = projectScenario(restored.base!, restored.scenarios[0], 60)
    expect(result.rows).toHaveLength(60)
    expect(result.rows[0]).toMatchObject({ income: 1400, expenses: 200, contributions: 300, principalPaid: 500, cash: 600 })
    expect(result.rows[1].income).toBe(1000)
    expect(user.wealth.accounts[0].value).toBe(200)
    expect(user.wealth.loans[0].balance).toBe(1200)
  })

  it('replaces a linked rent only after moving, while retaining the deposit as an asset', () => {
    const u = projectionUser()
    u.finance.expenseMode = 'items'
    u.finance.flows = [expense, { ...expense, id: 'utilities', amount: 40 }]
    u.profile.monthlyTakeHome = 500
    u.wealth.projection.cashFlowMode = 'finance'
    const { rows } = runProjection(u, { transactions: [{
      id: 'move', kind: 'leaseIn', month: '2026-02', accountId: 'deposit', name: '전세',
      price: 250, costs: 0, saleTax: 0, annualGrowthPercent: 0, newLoan: null, closeLoanIds: [],
      fundingAccountIds: [], liquidationFeePercent: 0, reserve: 0, primaryResidence: true,
      replacesMonthlyHousingCost: 0, replacesExpenseId: 'rent', monthlyHousingCost: 10, annualHousingCostGrowthPercent: 0,
    }] })
    expect(rows[0].expenses).toBe(140)
    expect(rows[1]).toMatchObject({ expenses: 50, depositTransfer: 250, netWorth: 810 })
  })

  it('solves an individual goal on its saved comparison strategy rather than the live baseline', () => {
    const u = projectionUser()
    u.profile.monthlyTakeHome = 100
    u.simulation.base = captureBase(u)
    u.simulation.scenarios = [{ id: 'side-job', name: '부업', adjustments: { ...emptyAdjustments(), incomeDelta: 50 } }]
    u.profile.monthlyTakeHome = 200
    const result = solveGoal(u, { id: 'goal', name: '목표', target: 180, targetMonth: month, basis: 'nominal', maxMonthlyIncome: 100, priority: 1, scenarioId: 'side-job' })
    expect(result).toMatchObject({ status: 'solved', monthlyIncome: 30, projectedMonth: month })
  })
})
