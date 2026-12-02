import { expect, it } from 'vitest'
import { projectionUser } from '../test/fixtures'
import { assessHousingLoans, compareMortgage, knownRegulatedAtPurchase, mortgageDebt } from './housingPolicy'
import { parseProfile } from '../storage/profileValidation'
import { acquisitionPlan, salePlan } from './propertyTax'

it('uses the address and first-home answer to apply different bank caps and retains legacy profiles', () => {
  const user = projectionUser()
  expect(parseProfile(user.profile).personal).toBeUndefined()
  user.profile.age = 33
  user.profile.annualSalary = 60_000_000
  user.profile.personal = { residence: '서울', markets: ['11680', '41597'], marital: 'single', children: '0', latestBirth: '', homes: '0', firstHome: 'yes' }
  expect(parseProfile(user.profile).personal?.markets).toEqual(['11680', '41597'])
  const home = { region: '11680', price: 1_500_000_000, area: 84 }
  const bank = assessHousingLoans(user, home, '2026-12-02', 30, 5, false).products[0]
  expect(bank).toMatchObject({ ltv: 70, ratio: 40, secondaryDti: 60, stress: 3, cap: 600_000_000 })
  user.profile.personal.firstHome = 'no'
  expect(assessHousingLoans(user, { ...home, price: home.price + 1 }, '2026-12-02', 30, 5, false).products[0]).toMatchObject({ ltv: 40, secondaryDti: 40, cap: 400_000_000 })
  expect(assessHousingLoans(user, home, '2027-01-01', 30, 5, false).products[0].status).toBe('추가 확인')
  const result = compareMortgage(bank, 450_000_000, 60_000_000, mortgageDebt(user, '2026-12'), 30, 2_500_000, 320_000_000, 6_750_000)
  expect(result).toMatchObject({ needed: 136_750_000, shortfall: 0 })
  expect(compareMortgage(bank, 450_000_000, null, null, 30, 2_500_000, 320_000_000, 6_750_000)?.limit).toBeNull()
})

it('separates known tax, a first-home discount range and unsupported sales', () => {
  const input = { price: 450_000_000, area: 59, region: '11680', date: '2026-12-02', homes: '0', share: 100,
    ordinary: 'yes' as const, first: 'yes' as const, qualify: '' as const }
  expect(acquisitionPlan(input)).toMatchObject({ before: 4_950_000, low: 2_950_000, high: 4_950_000, brokerage: 1_800_000, confirmed: false })
  expect(acquisitionPlan({ ...input, qualify: 'yes' })).toMatchObject({ low: 2_950_000, high: 2_950_000, confirmed: true })
  expect(acquisitionPlan({ ...input, homes: '1' })).toHaveProperty('message')
  expect(knownRegulatedAtPurchase('11680', '2021-12-01')).toBe(true)
  expect(knownRegulatedAtPurchase('41597', '2026-06-30')).toBe(false)
  const sale = { acquired: '2020-01-01', sold: '2026-12-02', price: 900_000_000, cost: 500_000_000, share: 50, homes: '1',
    ordinary: 'yes' as const, residence: '3', otherSales: '' as const, expenses: 0, regulatedAtPurchase: true }
  expect(salePlan(sale)).toMatchObject({ total: 0, holding: 6 })
  expect(salePlan({ ...sale, price: 1_400_000_000, share: 100 }).total).toBeGreaterThan(0)
  expect(salePlan({ ...sale, residence: '' })).toHaveProperty('message')
  expect(salePlan({ ...sale, homes: '2+' })).toHaveProperty('message')
})
