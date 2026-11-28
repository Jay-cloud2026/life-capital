import { describe, expect, it } from 'vitest'
import { account, projectionUser } from '../test/fixtures'
import { accountsToProfile, assetMonth, summarizeAccounts, transferBetweenAccounts } from './assets'

describe('asset accounts and transfers', () => {
  it('preserves total wealth on transfers without mutating original accounts', () => {
    const accounts = [account({ value: 1000000, principal: 1000000 }), account({ id: 'etf', kind: 'investment' })]
    const before = JSON.stringify(accounts)
    const result = transferBetweenAccounts(accounts, 'cash', 'etf', 200000, '2026-01')
    expect(summarizeAccounts(result, '2026-01').total).toBe(1000000)
    expect(result[0].value).toBe(800000); expect(result[1].value).toBe(200000)
    expect(result[1].principal).toBe(200000)
    expect(JSON.stringify(accounts)).toBe(before)
  })
  it('keeps unknown acquisition principal unknown', () => {
    const result = transferBetweenAccounts([account({ value: 100, principal: null }), account({ id: 'etf', kind: 'investment', principal: null })], 'cash', 'etf', 50, '2026-01')
    expect(result[0].principal).toBeNull(); expect(result[1].principal).toBeNull()
  })
  it('prevents negative, excess, same-account, locked and property transfers', () => {
    const accounts = [account({ value: 100 }), account({ id: 'pension', kind: 'pension', availableFrom: '2030-01' })]
    expect(() => transferBetweenAccounts(accounts, 'cash', 'cash', 10, '2026-01')).toThrow()
    expect(() => transferBetweenAccounts(accounts, 'cash', 'pension', 101, '2026-01')).toThrow()
    expect(() => transferBetweenAccounts(accounts, 'cash', 'pension', -1, '2026-01')).toThrow()
    expect(() => transferBetweenAccounts(accounts, 'pension', 'cash', 1, '2026-01')).toThrow()
    expect(() => transferBetweenAccounts([accounts[0], account({ id: 'house', kind: 'property' })], 'cash', 'house', 1, '2026-01')).toThrow()
  })
  it('separates liquidity from total wealth and excludes pensions/property from housing equity', () => {
    const totals = summarizeAccounts([
      account({ value: 100 }),
      account({ id: 'pension', kind: 'pension', value: 200, availableFrom: '2020-01' }),
      account({ id: 'house', kind: 'property', value: 300 }),
      account({ id: 'locked', kind: 'deposit', value: 400, availableFrom: '2030-01' }),
    ], '2026-01')
    expect(totals.total).toBe(1000)
    expect(totals.liquid).toBe(600)
    expect(totals.housingEquity).toBe(100)
  })
  it('uses annual effective price returns, not annual-rate/12', () => {
    const r = assetMonth(account({ value: 100000, annualReturnPercent: ((1.01 ** 12) - 1) * 100 }), '2026-01')
    expect(r.value).toBeCloseTo(101000)
  })
  it('models losses including total loss without negative asset values', () => {
    const r = assetMonth(account({ value: 100000, annualReturnPercent: -100 }), '2026-01')
    expect(r.value).toBe(0); expect(r.gain).toBe(-100000)
  })
  it('pays a cash distribution exactly once and deducts user-entered withholding', () => {
    const r = assetMonth(account({ value: 100000, annualDistributionPercent: 12, distributionTaxPercent: 20, distributionMode: 'cash' }), '2026-01')
    expect(r.cashDistribution).toBe(800); expect(r.value).toBe(100000); expect(r.tax).toBe(200)
    expect(r.gain).toBe(800)
  })
  it('reinvests distributions in a pension before its withdrawal date', () => {
    const r = assetMonth(account({ kind: 'pension', value: 100000, annualDistributionPercent: 12, distributionMode: 'cash', availableFrom: '2030-01' }), '2026-01')
    expect(r.cashDistribution).toBe(0); expect(r.value).toBe(101000)
  })
  it('caps asset-based fees and does not charge them again from cash', () => {
    const r = assetMonth(account({ value: 100000, annualFeePercent: 1.2 }), '2026-01')
    expect(r.fee).toBe(100); expect(r.value).toBe(99900); expect(r.gain).toBe(-100)
  })
  it('replaces profile aggregates only with an explicit opt-in', () => {
    const u = projectionUser()
    u.profile.cash = 123
    u.wealth.accounts = [account({ value: 100 }), account({ id: 'deposit', kind: 'deposit', value: 200 })]
    u.wealth.useAccounts = false
    expect(accountsToProfile(u.profile, u.wealth).cash).toBe(123)
    u.wealth.useAccounts = true
    expect(accountsToProfile(u.profile, u.wealth).cash).toBe(300)
    expect(u.profile.cash).toBe(123)
  })
})
