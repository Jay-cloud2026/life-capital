import { describe, expect, it } from 'vitest'
import type { HousingTransaction } from '../domain/transactions'
import { account, loan, projectionUser } from '../test/fixtures'
import { projectCurrent, runProjection } from './projection'
import { parseTransactions } from '../storage/transactionValidation'

function trade(patch: Partial<HousingTransaction> = {}): HousingTransaction {
  return {
    id: 'buy', month: '2026-01', kind: 'buy', accountId: 'house', name: '가상 주택',
    price: 600, costs: 0, saleTax: 0, annualGrowthPercent: 0, newLoan: null,
    closeLoanIds: [], fundingAccountIds: [], liquidationFeePercent: 0, reserve: 0,
    primaryResidence: false, replacesMonthlyHousingCost: 0, monthlyHousingCost: 0,
    annualHousingCostGrowthPercent: 0, ...patch,
  }
}
describe('housing transactions preserve double-entry accounting', () => {
  it('converts cash to property and deducts only acquisition costs from wealth', () => {
    const u = projectionUser(); u.wealth.accounts[0].value = 1000; u.wealth.projection.months = 1
    const r = runProjection(u, { transactions: [trade({ costs: 20 })] }).rows[0]
    expect(r.cash).toBe(380); expect(r.propertyAssets).toBe(600); expect(r.netWorth).toBe(980)
    expect(r.income).toBe(0); expect(r.expenses).toBe(0); expect(r.investmentGain).toBe(-20)
  })
  it('recognizes sale proceeds, transaction costs and user sale tax without counting the proceeds as income', () => {
    const u = projectionUser(); u.wealth.accounts[0].value = 1000; u.wealth.projection.months = 2
    const rows = runProjection(u, { transactions: [trade({ costs: 20 }), trade({ id: 'sell', kind: 'sell', month: '2026-02', price: 700, costs: 10, saleTax: 30 })] }).rows
    expect(rows[1].cash).toBe(1040); expect(rows[1].propertyAssets).toBe(0)
    expect(rows[1].income).toBe(0); expect(rows[1].netWorth).toBe(1040)
    expect(rows[1].investmentGain).toBe(60)
  })
  it('creates borrowing and a liability together, and starts mortgage repayments next month', () => {
    const u = projectionUser(); u.wealth.accounts[0].value = 300; u.wealth.projection.months = 2
    const mortgage = loan({ id: 'mortgage', balance: 400, firstPaymentMonth: '2026-02', remainingMonths: 4 })
    const rows = runProjection(u, { transactions: [trade({ newLoan: mortgage })] }).rows
    expect(rows[0].cash).toBe(100); expect(rows[0].debt).toBe(400); expect(rows[0].netWorth).toBe(300)
    expect(rows[1].principalPaid).toBe(100); expect(rows[1].debt).toBe(300)
    expect(rows[1].netWorth).toBe(300)
  })
  it('automatically closes the property mortgage at sale including current interest and prepayment fees', () => {
    const u = projectionUser(); u.wealth.accounts[0].value = 300; u.wealth.projection.months = 2
    const mortgage = loan({ id: 'mortgage', balance: 400, firstPaymentMonth: '2026-02', remainingMonths: 4, annualRate: 12, prepaymentFeePercent: 1 })
    const rows = runProjection(u, { transactions: [trade({ newLoan: mortgage }), trade({ id: 'sell', month: '2026-02', kind: 'sell', price: 700, costs: 10, saleTax: 20 })] }).rows
    expect(rows[1].debt).toBe(0); expect(rows[1].cash).toBe(362)
    expect(rows[1].principalPaid).toBe(400); expect(rows[1].interest).toBe(4)
    expect(rows[1].fees).toBe(4)
  })
  it('treats lease deposit entry and return as asset transfers, not duplicate rent expenses', () => {
    const u = projectionUser(); u.wealth.accounts[0].value = 300; u.profile.monthlyExpenses = 30; u.wealth.projection.months = 2
    const rows = runProjection(u, { transactions: [
      trade({ kind: 'leaseIn', price: 100, primaryResidence: true, replacesMonthlyHousingCost: 30, monthlyHousingCost: 10 }),
      trade({ id: 'return', month: '2026-02', kind: 'leaseOut', price: null }),
    ] }).rows
    expect(rows[0].assets).toBe(290); expect(rows[0].expenses).toBe(10)
    expect(rows[1].assets).toBe(260); expect(rows[1].expenses).toBe(30)
  })
  it('requires sell-before-buy order in the same month unless a bridge loan is explicitly modelled', () => {
    const u = projectionUser(); u.wealth.projection.months = 1
    u.wealth.accounts.push(account({ id: 'old', kind: 'property', value: 600 }))
    const sell = trade({ id: 'sell-old', kind: 'sell', accountId: 'old', price: null })
    expect(runProjection(u, { transactions: [trade(), sell] }).failure?.shortfall).toBe(600)
    expect(runProjection(u, { transactions: [sell, trade()] }).rows[0].netWorth).toBe(600)
  })
  it('never silently forgives an underwater mortgage or changes actual records on failure', () => {
    const u = projectionUser(); u.wealth.projection.months = 1
    u.wealth.accounts.push(account({ id: 'old', kind: 'property', value: 500 }))
    u.wealth.loans = [loan({ balance: 600, remainingMonths: 12 })]
    const original = JSON.stringify(u)
    const r = runProjection(u, { transactions: [trade({ kind: 'sell', accountId: 'old', price: 400, closeLoanIds: ['loan'] })] })
    expect(r.rows).toHaveLength(0); expect(r.failure?.shortfall).toBe(200)
    expect(JSON.stringify(u)).toBe(original)
  })
  it('liquidates only explicitly selected funding accounts and charges the fee once', () => {
    const u = projectionUser(); u.wealth.accounts[0].value = 100; u.wealth.projection.months = 1
    u.wealth.accounts.push(account({ id: 'etf', kind: 'investment', value: 1000 }))
    expect(runProjection(u, { transactions: [trade()] }).failure?.shortfall).toBe(500)
    const r = runProjection(u, { transactions: [trade({ fundingAccountIds: ['etf'], liquidationFeePercent: 10 })] }).rows[0]
    expect(r.netWorth).toBeCloseTo(1100 - 500 / 0.9 * 0.1)
    expect(r.cash).toBeCloseTo(0)
  })
  it('respects the trade cash reserve and requires explicit strategy opt-in', () => {
    const u = projectionUser(); u.wealth.accounts[0].value = 700; u.wealth.projection.months = 1
    expect(runProjection(u, { transactions: [trade({ reserve: 200 })] }).failure?.shortfall).toBe(100)
    u.simulation.housing.strategies = [{ id: 's', name: '매수', transactions: [trade()] }]
    expect(projectCurrent(u).rows[0].propertyAssets).toBe(0)
    u.simulation.housing.activeStrategyId = 's'
    expect(projectCurrent(u).rows[0].propertyAssets).toBe(600)
  })
  it('validates persisted transactions, duplicate IDs, prices and loan references', () => {
    expect(parseTransactions([trade()])).toEqual([trade()])
    expect(() => parseTransactions([trade(), trade()])).toThrow()
    expect(() => parseTransactions([trade({ price: null })])).toThrow()
    expect(() => parseTransactions([trade({ fundingAccountIds: ['x', 'x'] })])).toThrow()
  })
})
