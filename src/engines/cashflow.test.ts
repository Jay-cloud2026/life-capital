import { describe, expect, it } from 'vitest'
import { createFinance, type FlowItem } from '../domain/finance'
import { emptyProfile } from '../domain/defaults'
import { calculateCashFlow, calculateFlow, calculateYear, flowApplies } from './cashflow'

const profile = { ...emptyProfile, monthlyTakeHome: 4000000, monthlyExpenses: 2000000 }
const flow: FlowItem = {
  id: 'flow', name: '부업', kind: 'income', category: '프리랜서', amount: 1000000,
  costs: 200000, tax: 100000, hours: 10, inKind: false, replacementCost: 0,
  frequency: 'monthly', startMonth: '2026-01', endMonth: null, annualGrowthPercent: 0,
}

describe('cashflows without duplicate accounting', () => {
  it('calculates actual side-income cash after both costs and direct taxes', () => {
    expect(calculateFlow(flow, '2026-11')).toEqual({ cash: 700000, expenseSaving: 0, hours: 10 })
    const f = createFinance(); f.flows = [flow]
    const r = calculateCashFlow(f, profile, '2026-11')
    expect(r.income).toBe(4700000); expect(r.surplus).toBe(2700000)
  })
  it('does not create income during the months before start or after end', () => {
    expect(calculateFlow(flow, '2025-12').cash).toBe(0)
    expect(calculateFlow({ ...flow, endMonth: '2026-10' }, '2026-11').cash).toBe(0)
  })
  it('supports one-off and yearly repeat without accidentally repeating a one-off payment', () => {
    expect(flowApplies({ ...flow, frequency: 'once' }, '2027-01')).toBe(false)
    expect(flowApplies({ ...flow, frequency: 'yearly' }, '2027-01')).toBe(true)
    expect(flowApplies({ ...flow, frequency: 'yearly' }, '2027-02')).toBe(false)
  })
  it('applies annual compounding to elapsed months, including negative growth', () => {
    expect(calculateFlow({ ...flow, annualGrowthPercent: 10 }, '2027-01').cash).toBeCloseTo(770000)
    expect(calculateFlow({ ...flow, annualGrowthPercent: -50 }, '2027-01').cash).toBe(350000)
  })
  it('uses profile OR item expenses, never both', () => {
    const f = createFinance(); f.flows = [{ ...flow, kind: 'expense', amount: 500000 }]
    expect(calculateCashFlow(f, profile, '2026-11').expenses).toBe(2000000)
    f.expenseMode = 'items'
    expect(calculateCashFlow(f, profile, '2026-11').expenses).toBe(500000)
  })
  it('treats in-kind benefits as zero revenue, accounts for costs and caps cost replacement', () => {
    const f = createFinance()
    f.flows = [{ ...flow, inKind: true, replacementCost: 3000000 }]
    const r = calculateCashFlow(f, profile, '2026-11')
    expect(r.extraIncome).toBe(-300000)
    expect(r.replacement).toBe(1000000)
    expect(r.expenses).toBe(1000000)
    f.flows[0].amount = 5000000
    expect(calculateCashFlow(f, profile, '2026-11').replacement).toBe(2000000)
    expect(calculateCashFlow(f, profile, '2026-11').expenses).toBe(0)
  })
  it('does not count unsolicited in-kind items as cash or automatic expense savings', () => {
    const f = createFinance(); f.flows = [{ ...flow, costs: 0, tax: 0, inKind: true, replacementCost: 0 }]
    const r = calculateCashFlow(f, profile, '2026-11')
    expect(r.income).toBe(4000000); expect(r.expenses).toBe(2000000)
  })
  it('retains negative side-income results and unknown baseline expenses', () => {
    const f = createFinance(); f.flows = [{ ...flow, costs: 2000000 }]
    expect(calculateCashFlow(f, profile, '2026-11').extraIncome).toBe(-1100000)
    expect(calculateCashFlow(f, emptyProfile, '2026-11').surplus).toBeNull()
  })
  it('keeps actual records separate from salary, cash forecasts and profile assets', () => {
    const f = createFinance()
    f.cashRecords = [
      { id: '1', date: '2026-11-01', amount: 10000000, kind: 'income', category: '급여', note: '' },
      { id: '2', date: '2026-11-02', amount: 3000000, kind: 'expense', category: '식비', note: '' },
      { id: '3', date: '2026-10-02', amount: 999, kind: 'expense', category: '식비', note: '' },
    ]
    const r = calculateCashFlow(f, profile, '2026-11')
    expect(r.actualIncome).toBe(10000000); expect(r.actualExpenses).toBe(3000000); expect(r.actualCount).toBe(2)
    expect(r.income).toBe(4000000); expect(r.expenses).toBe(2000000)
    expect(profile.cash).toBeNull()
  })
  it('sums 12 explicit monthly results, correctly representing a one-off income', () => {
    const f = createFinance(); f.flows = [{ ...flow, frequency: 'once' }]
    const result = calculateYear(f, profile, 2026)
    expect(result.months).toHaveLength(12)
    expect(result.income).toBe(48700000); expect(result.surplus).toBe(24700000)
  })
  it('supports zero salary (income interruption) without fictitious income or divisions', () => {
    const f = createFinance()
    const r = calculateYear(f, { ...profile, monthlyTakeHome: 0 }, 2026)
    expect(r.income).toBe(0); expect(r.surplus).toBe(-24000000)
  })
})
