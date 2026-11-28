import { describe, expect, it } from 'vitest'
import { projectionUser } from '../test/fixtures'
import { projectHousehold, projectPooledHousehold, type PoolOptions } from './household'
import { account, loan } from '../test/fixtures'

describe('consented separate-wallet household totals', () => {
  it('sums each monthly ledger without modifying either user', () => {
    const a = projectionUser(); const b = projectionUser()
    a.wealth.accounts[0].value = 100; b.wealth.accounts[0].value = 200
    const original = JSON.stringify([a, b])
    expect(projectHousehold(a, b).rows[0].netWorth).toBe(300)
    expect(JSON.stringify([a, b])).toBe(original)
  })
  it('requires the same timeline and inflation basis', () => {
    const a = projectionUser(); const b = projectionUser()
    b.wealth.projection.startMonth = '2026-02'
    expect(projectHousehold(a, b).rows).toHaveLength(0)
    b.wealth.projection.startMonth = a.wealth.projection.startMonth
    b.wealth.projection.inflationPercent = 10
    expect(projectHousehold(a, b).errors.length).toBeGreaterThan(0)
  })
  it('does not spend a partner wallet to hide another wallet failure', () => {
    const a = projectionUser(); const b = projectionUser()
    a.profile.monthlyExpenses = 100; b.wealth.accounts[0].value = 100000
    const r = projectHousehold(a, b)
    expect(r.rows).toHaveLength(0)
    expect(r.primary?.failure?.month).toBe('2026-01')
    expect(r.partner?.failure).toBeNull()
  })
})
describe('explicit pooled household ledger', () => {
  const options: PoolOptions = { accountShares: {}, loanShares: {}, duplicateMonthlyExpense: 0, partnerTransactionsFirst: false }
  it('funds one partner mandatory expenses with combined actual cash without creating income', () => {
    const a = projectionUser(); const b = projectionUser()
    a.profile.monthlyExpenses = 10; b.wealth.accounts[0].value = 1000
    const before = JSON.stringify([a, b])
    const r = projectPooledHousehold(a, b, options)
    expect(r.rows).toHaveLength(12)
    expect(r.rows[0].income).toBe(0); expect(r.rows[0].cash).toBe(990)
    expect(r.rows.at(-1)?.netWorth).toBe(880)
    expect(JSON.stringify([a, b])).toBe(before)
  })
  it('resolves duplicate joint asset values and debts using declared ownership', () => {
    const a = projectionUser(); const b = projectionUser()
    for (const u of [a, b]) {
      u.wealth.accounts[0].value = 1000
      u.wealth.accounts.push(account({ id: 'joint', kind: 'property', value: 1000 }))
      u.wealth.loans = [loan({ balance: 500, remainingMonths: 10 })]
    }
    const r = projectPooledHousehold(a, b, { ...options, accountShares: { 'primary:joint': 50, 'partner:joint': 50 }, loanShares: { 'primary:loan': 50, 'partner:loan': 50 } })
    expect(r.opening?.assets).toBe(3000); expect(r.opening?.debt).toBe(500)
    expect(r.rows[0].principalPaid).toBe(50)
    expect(r.rows[0].netWorth).toBe(2500)
  })
  it('keeps each persons independent salary growth while sharing liquidity', () => {
    const a = projectionUser(); const b = projectionUser()
    a.wealth.projection.months = b.wealth.projection.months = 13
    a.profile.monthlyTakeHome = 100; b.profile.monthlyTakeHome = 100
    a.wealth.projection.salaryGrowthPercent = 10; b.wealth.projection.salaryGrowthPercent = 20
    const r = projectPooledHousehold(a, b, options)
    expect(r.rows[12].income).toBeCloseTo(230)
  })
  it('deduplicates only explicitly declared monthly expense and never creates negative expenses', () => {
    const a = projectionUser(); const b = projectionUser()
    a.profile.monthlyExpenses = b.profile.monthlyExpenses = 10
    a.wealth.accounts[0].value = 1000
    expect(projectPooledHousehold(a, b, { ...options, duplicateMonthlyExpense: 10 }).rows[0].expenses).toBe(10)
    expect(projectPooledHousehold(a, b, { ...options, duplicateMonthlyExpense: 100 }).rows[0].expenses).toBe(0)
    expect(projectPooledHousehold(a, b, { ...options, accountShares: { 'primary:cash': 101 } }).errors.length).toBeGreaterThan(0)
  })
})
