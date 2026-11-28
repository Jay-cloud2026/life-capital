import { describe, expect, it } from 'vitest'
import { account, loan, projectionUser } from '../test/fixtures'
import { annualProjection, runProjection } from './projection'

describe('monthly projection accounting invariants', () => {
  it('does not count debt principal repayments or investment transfers as a second expense', () => {
    const u = projectionUser()
    u.profile.monthlyTakeHome = 1000; u.profile.monthlyExpenses = 100
    u.wealth.accounts = [account({ value: 1000 }), account({ id: 'etf', kind: 'investment', value: 500, monthlyContribution: 200 })]
    u.wealth.loans = [loan({ balance: 1000, remainingMonths: 10 })]
    u.wealth.projection.months = 1
    const r = runProjection(u)
    expect(r.opening?.netWorth).toBe(500)
    expect(r.rows[0].cash).toBe(1600)
    expect(r.rows[0].assets).toBe(2300)
    expect(r.rows[0].debt).toBe(900)
    expect(r.rows[0].netWorth).toBe(1400)
  })
  it('reduces net worth by interest, but not again by paid principal', () => {
    const u = projectionUser()
    u.wealth.accounts[0].value = 2000
    u.wealth.loans = [loan({ balance: 1000, remainingMonths: 10, annualRate: 12, method: 'equalPrincipal' })]
    u.wealth.projection.months = 1
    const r = runProjection(u)
    expect(r.opening?.netWorth).toBe(1000)
    expect(r.rows[0].interest).toBe(10)
    expect(r.rows[0].netWorth).toBe(990)
    expect(r.rows[0].principalPaid).toBe(100)
  })
  it('does not treat existing loan balance as new income', () => {
    const u = projectionUser()
    u.wealth.accounts[0].value = 2000
    u.wealth.loans = [loan({ balance: 1000, remainingMonths: 10 })]
    u.wealth.projection.months = 1
    const r = runProjection(u)
    expect(r.rows[0].income).toBe(0)
    expect(r.rows[0].cash).toBe(1900)
    expect(r.rows[0].netWorth).toBe(1000)
  })
  it('earns returns on opening capital, never on the same-month contribution', () => {
    const u = projectionUser()
    u.wealth.accounts = [account({ value: 1000 }), account({
      id: 'etf', kind: 'investment', monthlyContribution: 100,
      annualReturnPercent: (1.01 ** 12 - 1) * 100,
    })]
    u.wealth.projection.months = 2
    const rows = runProjection(u).rows
    expect(rows[0].assets).toBe(1000)
    expect(rows[1].assets).toBeCloseTo(1001)
  })
  it('credits cash distributions once, and subtracts asset fees only once', () => {
    const u = projectionUser()
    u.wealth.accounts = [account(), account({ id: 'etf', kind: 'investment', value: 100000, annualDistributionPercent: 12, distributionTaxPercent: 20, annualFeePercent: 1.2, distributionMode: 'cash' })]
    u.wealth.projection.months = 1
    const row = runProjection(u).rows[0]
    expect(row.cash).toBe(800)
    expect(row.assets).toBe(100700)
    expect(row.investmentGain).toBe(700)
    expect(row.fees).toBe(100)
  })
  it('matches the net worth identity across multiple loans, income, expenses, distributions and prepayment fees', () => {
    const u = projectionUser()
    u.profile.monthlyTakeHome = 4000000; u.profile.monthlyExpenses = 2000000
    u.wealth.accounts = [
      account({ value: 10000000 }),
      account({ id: 'etf', kind: 'investment', value: 10000000, monthlyContribution: 500000, annualReturnPercent: 5, annualDistributionPercent: 2, distributionTaxPercent: 15, distributionMode: 'cash' }),
    ]
    u.wealth.loans = [
      loan({ annualRate: 6, extraMonthly: 10000, prepaymentFeePercent: 1 }),
      loan({ id: 'other', balance: 3000000, remainingMonths: 36, annualRate: 3, method: 'equalPrincipal' }),
    ]
    const r = runProjection(u)
    let previous = r.opening!.netWorth
    for (const row of r.rows) {
      expect(row.netWorth - previous).toBeCloseTo(row.income - row.expenses - row.interest - row.fees + row.investmentGain, 5)
      expect(row.assets - row.debt).toBeCloseTo(row.netWorth, 6)
      previous = row.netWorth
    }
    expect(r.failure).toBeNull()
  })
})

describe('cash shortfalls and constrained allocations', () => {
  it('stops before inventing cash or paying unfunded loan principal', () => {
    const u = projectionUser()
    u.wealth.loans = [loan({ balance: 100, remainingMonths: 10 })]
    const r = runProjection(u)
    expect(r.rows).toHaveLength(0)
    expect(r.failure).toEqual({ month: '2026-01', shortfall: 10, reason: 'cash' })
    expect(r.opening?.debt).toBe(100)
  })
  it('does not automatically liquidate investments, properties, or locked pensions to hide a cash deficit', () => {
    const u = projectionUser(); u.profile.monthlyExpenses = 100
    u.wealth.accounts.push(account({ id: 'pension', kind: 'pension', value: 100000000, liquid: false }))
    const r = runProjection(u)
    expect(r.failure?.shortfall).toBe(100)
    expect(r.rows).toHaveLength(0)
  })
  it('keeps only completed monthly records and does not fabricate the failure month', () => {
    const u = projectionUser(); u.profile.monthlyExpenses = 100; u.wealth.accounts[0].value = 250
    const r = runProjection(u)
    expect(r.rows).toHaveLength(2)
    expect(r.rows.at(-1)?.cash).toBe(50)
    expect(r.failure).toEqual({ month: '2026-03', shortfall: 50, reason: 'cash' })
  })
  it('caps discretionary contributions and preserves the chosen cash reserve', () => {
    const u = projectionUser()
    u.wealth.accounts = [account({ value: 100 }), account({ id: 'etf', kind: 'investment', monthlyContribution: 500 })]
    u.wealth.projection = { ...u.wealth.projection, cashReserve: 20, months: 1 }
    const row = runProjection(u).rows[0]
    expect(row.cash).toBe(20); expect(row.contributions).toBe(80); expect(row.unfundedContributions).toBe(420)
    expect(row.assets).toBe(100)
  })
  it('prioritizes mandatory loan payments, then funded extra repayments, then contributions', () => {
    const u = projectionUser()
    u.wealth.accounts = [account({ value: 100 }), account({ id: 'etf', kind: 'investment', monthlyContribution: 100 })]
    u.wealth.loans = [loan({ balance: 100, remainingMonths: 10, extraMonthly: 100 })]
    u.wealth.projection = { ...u.wealth.projection, cashReserve: 20, months: 1 }
    const row = runProjection(u).rows[0]
    expect(row.cash).toBe(20); expect(row.debt).toBe(20)
    expect(row.principalPaid).toBe(80); expect(row.contributions).toBe(0)
    expect(row.netWorth).toBe(0)
  })
  it('does not confuse negative net worth with inability to pay', () => {
    const u = projectionUser()
    u.profile.monthlyTakeHome = 10
    u.wealth.loans = [loan({ balance: 100, remainingMonths: 10 })]
    const r = runProjection(u)
    expect(r.rows[0].netWorth).toBe(-90)
    expect(r.rows[0].cash).toBe(0)
    expect(r.failure).toBeNull()
  })
})

describe('projection configuration, calendar and real purchasing power', () => {
  it('does not infer a zero interest loan from summary debt with missing terms', () => {
    const u = projectionUser(); u.profile.debt = 100; u.wealth.useLoans = false
    expect(runProjection(u).errors.join()).toContain('상환 조건')
    expect(runProjection(u).rows).toHaveLength(0)
  })
  it('requires explicit model assumptions, accounts, cash and cashflow amounts', () => {
    const u = projectionUser(); u.wealth.projection.inflationPercent = null
    expect(runProjection(u).errors).not.toHaveLength(0)
    u.wealth.projection.inflationPercent = 0; u.profile.monthlyTakeHome = null
    expect(runProjection(u).rows).toHaveLength(0)
    expect(runProjection(u).errors.join()).toContain('미입력')
  })
  it('refuses mismatched starting debt dates rather than silently skipping repayments', () => {
    const u = projectionUser(); u.wealth.loans = [loan()]
    u.wealth.projection.startMonth = '2026-02'
    expect(runProjection(u).errors.join()).toContain('첫 상환월')
  })
  it('uses effective annual inflation and income growth', () => {
    const u = projectionUser()
    u.profile.monthlyTakeHome = 10
    u.wealth.projection = { ...u.wealth.projection, months: 13, inflationPercent: 100, salaryGrowthPercent: 100 }
    const rows = runProjection(u).rows
    expect(rows[0].income).toBe(10)
    expect(rows[12].income).toBe(20)
    expect(rows[11].realNetWorth).toBeCloseTo(rows[11].netWorth / 2)
  })
  it('applies profile expense inflation once, with in-kind replacement capped by the grown expense', () => {
    const u = projectionUser()
    u.profile.monthlyTakeHome = 1000; u.profile.monthlyExpenses = 100
    u.wealth.projection = { ...u.wealth.projection, cashFlowMode: 'finance', expenseGrowthPercent: 100, months: 13 }
    u.finance.flows = [{ id: 'sponsor', name: '현물', kind: 'income', category: '협찬', amount: 300, costs: 0, tax: 0, hours: 0, inKind: true, replacementCost: 300, frequency: 'monthly', startMonth: '2026-01', endMonth: null, annualGrowthPercent: 0 }]
    const r = runProjection(u)
    expect(r.rows[0].expenses).toBe(0)
    expect(r.rows[12].expenses).toBe(0)
  })
  it('does not repeat a dated bonus in later years or add actual ledger records to projected income', () => {
    const u = projectionUser(); u.profile.monthlyTakeHome = 100
    u.wealth.projection = { ...u.wealth.projection, cashFlowMode: 'finance', months: 13 }
    u.finance.salary.directIncludesExtras = false
    u.finance.salary.bonuses = [{ id: 'b', name: '보너스', payMonth: '2026-01', basis: 'fixed', conservative: 0, neutral: 50, optimistic: 100, withholdingPercent: 0, probabilityPercent: null, confirmed: false }]
    u.finance.cashRecords = [{ id: 'actual', date: '2026-01-01', kind: 'income', category: '급여', amount: 999999, note: '' }]
    const rows = runProjection(u).rows
    expect(rows[0].income).toBe(150)
    expect(rows[12].income).toBe(100)
  })
  it('does not apply general expense inflation a second time to itemized expenses', () => {
    const u = projectionUser(); u.profile.monthlyTakeHome = 1000
    u.wealth.projection = { ...u.wealth.projection, cashFlowMode: 'finance', expenseGrowthPercent: 100, months: 13 }
    u.finance.expenseMode = 'items'
    u.finance.flows = [{ id: 'food', name: '식비', kind: 'expense', category: '식비', amount: 100, costs: 0, tax: 0, hours: 0, inKind: false, replacementCost: 0, frequency: 'monthly', startMonth: '2026-01', endMonth: null, annualGrowthPercent: 10 }]
    expect(runProjection(u).rows[12].expenses).toBeCloseTo(110)
  })
  it('groups partial first and final calendar years by the actual number of completed months', () => {
    const u = projectionUser(); u.wealth.projection = { ...u.wealth.projection, startMonth: '2026-11', months: 14 }
    const annual = annualProjection(runProjection(u).rows)
    expect(annual.map(y => [y.year, y.months])).toEqual([['2026', 2], ['2027', 12]])
  })
  it('supports 100 years and has deterministic, non-mutating results', () => {
    const u = projectionUser(); u.wealth.projection.months = 1200
    u.wealth.accounts[0].value = 100
    const original = JSON.stringify(u)
    const r = runProjection(u)
    expect(r.rows).toHaveLength(1200)
    expect(r.rows.at(-1)?.netWorth).toBe(100)
    expect(JSON.stringify(u)).toBe(original)
    expect(runProjection(u)).toEqual(r)
  })
  it('stops at numerical limits rather than displaying Infinity as future wealth', () => {
    const u = projectionUser(); u.wealth.projection.months = 1200
    u.wealth.accounts[0].value = 1e14; u.wealth.accounts[0].annualReturnPercent = 1000
    const r = runProjection(u)
    expect(r.failure?.reason).toBe('limit')
    expect(r.rows.every(row => Number.isFinite(row.netWorth) && row.netWorth <= 1e15)).toBe(true)
  })
})
