import { describe, expect, it } from 'vitest'
import type { OwnedProperty } from '../domain/ownedProperty'
import type { OfficialTrade, PropertyPage } from '../domain/propertyMarket'
import type { HousingTransaction } from '../domain/transactions'
import { parseWealth } from '../storage/wealthValidation'
import { account, loan, projectionUser } from '../test/fixtures'
import { accountsToProfile } from './assets'
import { estimateOwnedPrice, ownedPropertyMetrics } from './ownedProperty'
import { runProjection } from './projection'

const location = { region: '11680', neighborhood: '세곡동', lot: '12', name: '테스트 아파트' }
const day = '2026-01-10'
const stamp = '2026-02-01T00:00:00.000Z'
const term: OwnedProperty = {
  address: '세곡동 12', unitLabel: '', market: location, area: 80, sharePercent: 50,
  purchasePrice: 60_000, acquiredOn: day, currentPrice: 80_000, priceUpdatedAt: stamp, estimate: null,
  acquisitionTax: 500, acquisitionBrokerage: 100, annualHoldingTax: 120, monthlyMaintenance: 20, saleTax: 200, saleCosts: 100,
  occupancy: 'monthly', tenantDeposit: 5000, monthlyRent: 400, leaseEndMonth: '2026-02', loanIds: ['loan'],
}
function portfolio() {
  const user = projectionUser()
  user.wealth.accounts = [account({ value: 10_000 }), account({ id: 'home', kind: 'property', name: '테스트 아파트', ownedProperty: term })]
  user.wealth.loans = [loan({ balance: 1200, annualRate: 12, method: 'interestOnly', prepaymentFeePercent: 1 })]
  user.wealth = parseWealth(user.wealth)
  return user
}
const sale: HousingTransaction = {
  id: 'sale', accountId: 'home', month: '2026-01', name: '매도', kind: 'sell',
  price: null, costs: 100, saleTax: 200, annualGrowthPercent: 0, newLoan: null,
  closeLoanIds: ['loan'], fundingAccountIds: [], liquidationFeePercent: 0, reserve: 0,
  primaryResidence: false, replacesMonthlyHousingCost: 0, monthlyHousingCost: 0, annualHousingCostGrowthPercent: 0,
}
describe('owned property in the shared ledger', () => {
  it('derives the stored share value once and rejects duplicate use of the same loan', () => {
    const u = portfolio()
    expect(u.wealth.accounts[1]).toMatchObject({ value: 40_000, principal: 30_600, liquid: false, housingEligible: false })
    expect(accountsToProfile(u.profile, u.wealth)).toMatchObject({ realEstate: 40_000, debt: 6200 })
    expect(ownedPropertyMetrics(term, u.wealth.loans, '2026-01')).toMatchObject({ gain: 10_000, netGain: 9400, equity: 33_800, availableOnSale: 33_476 })
    u.wealth.accounts.push({ ...u.wealth.accounts[1], id: 'other' })
    expect(() => parseWealth(u.wealth)).toThrow('하나의 대출은 한 부동산에만')
  })

  it('supports two units in the same building when individually identified', () => {
    const u = portfolio()
    u.wealth.accounts.push(account({ id: 'second', kind: 'property', name: '테스트 아파트',
      ownedProperty: { ...term, unitLabel: '두 번째 집', loanIds: [], occupancy: 'owner', tenantDeposit: 0, monthlyRent: 0, leaseEndMonth: null },
    }))
    const wealth = parseWealth(u.wealth)
    expect(accountsToProfile(u.profile, wealth)).toMatchObject({ realEstate: 80_000, debt: 6200 })
    wealth.accounts[2].ownedProperty!.unitLabel = ''
    expect(() => parseWealth(wealth)).toThrow('같은 보유 부동산이 중복')
  })

  it('skips rent entered separately, and settles a lease deposit without creating an expense', () => {
    const u = portfolio()
    u.wealth.projection.cashFlowMode = 'finance'
    u.finance.flows = [{
      id: 'old-rent', name: '기존 임대료', kind: 'income', category: '임대 수익', amount: 400, costs: 0, tax: 0, hours: 0,
      inKind: false, replacementCost: 0, frequency: 'monthly', startMonth: '2026-01', endMonth: null, annualGrowthPercent: 0,
      linkedPropertyId: 'home',
    }]
    const result = runProjection(u)
    expect(result.opening).toMatchObject({ cash: 10_000, debt: 6200, netWorth: 43_800 })
    expect(result.rows[0]).toMatchObject({ income: 400, expenses: 30, interest: 12, tenantDeposits: 5000, depositTransfer: 0, netWorth: 44_158 })
    expect(result.rows[1]).toMatchObject({ income: 0, expenses: 30, interest: 12, tenantDeposits: 0, depositTransfer: 5000, netWorth: 44_116 })
  })

  it('deducts automatic mortgage and tenant payoff once, including costs, before the next purchase', () => {
    const u = portfolio()
    const result = runProjection(u, { transactions: [sale, {
      ...sale, id: 'purchase', accountId: 'new-home', name: '새로 매수', kind: 'buy', price: 42_000, costs: 0, saleTax: 0, closeLoanIds: [],
    }] })
    expect(result.rows[0]).toMatchObject({ cash: 1476, propertyAssets: 42_000, income: 0, debt: 0, interest: 12,
      principalPaid: 1200, loanFees: 12, housingCosts: 300, propertySales: [{ accountId: 'home', proceeds: 33_476 }] })
    expect(u.wealth.accounts[1].value).toBe(40_000)
    expect(u.wealth.loans[0].balance).toBe(1200)
  })

  it('treats a new jeonse deposit as matched cash and debt, without creating rental income', () => {
    const u = portfolio()
    const result = runProjection(u, { transactions: [{
      ...sale, kind: 'changeUse', costs: 0, saleTax: 0, closeLoanIds: [],
      propertyUse: { occupancy: 'jeonse', tenantDeposit: 10_000, monthlyRent: 0, leaseEndMonth: '2026-03' },
    }] })
    expect(result.rows[0]).toMatchObject({ cash: 14_958, debt: 11_200, income: 0, depositTransfer: -5000, netWorth: 43_758 })
    expect(result.rows[2]).toMatchObject({ tenantDeposits: 0, depositTransfer: 10_000 })
  })

  it('stops in the month an unfunded tenant deposit must be returned', () => {
    const u = portfolio()
    u.wealth.accounts[0].value = 1000
    const result = runProjection(u)
    expect(result.rows).toHaveLength(1)
    expect(result.failure).toMatchObject({ month: '2026-02', reason: 'cash', shortfall: 3684 })
  })

  it('uses exact non-cancelled comps first, and labels limited similar-area samples', () => {
    const row: OfficialTrade = { ...location, area: 80, floor: 4, date: day, price: 80_000, monthlyRent: null, cancelled: false }
    const rows = [
      row, { ...row, lot: '13', price: 10_000 }, { ...row, cancelled: true, price: 99_000 },
      { ...row, area: 82, price: 90_200 },
    ]
    const page: PropertyPage = { region: location.region, kind: 'trade', month: '202601', page: 1, totalCount: rows.length, fetchedAt: stamp, rows }
    expect(estimateOwnedPrice(location, 80, [page], ['202601'])).toMatchObject({ price: 80_000, samples: 1, method: 'exact', partial: false })
    expect(estimateOwnedPrice(location, 84, [page], ['202601', '202512'])).toMatchObject({ price: 88_200, samples: 2, method: 'similar', partial: true })
    expect(estimateOwnedPrice(location, 120, [page], ['202601'])).toBeNull()
  })
})
