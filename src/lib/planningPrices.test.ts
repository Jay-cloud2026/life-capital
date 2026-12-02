import { describe, expect, it } from 'vitest'
import type { Apartment } from '../domain/housing'
import type { OfficialTrade, PropertyPage } from '../domain/propertyMarket'
import { account } from '../test/fixtures'
import { isWithdrawnPrice, nearbyPlanningPrice, planningPrices } from './planningPrices'

const reference = { region: '11680', name: '테스트단지', neighborhood: '역삼동', lot: '12', area: 60 }
const updatedAt = '2026-12-01T00:00:00Z'
const trade = (patch: Partial<OfficialTrade> = {}): OfficialTrade => ({
  ...reference, price: 500_000_000, date: '2026-11-20', floor: 4, monthlyRent: null, cancelled: false, ...patch,
})
const page = (rows: OfficialTrade[]): PropertyPage => ({ kind: 'trade', region: '11680', page: 1, month: '202611', fetchedAt: updatedAt, totalCount: rows.length, rows })

describe('apartment price evidence', () => {
  it('requires multiple nearby lots and excludes rent, cancellations, and incompatible units', () => {
    const other = [
      trade({ lot: '13', name: '인근A', price: 300_000_000 }),
      trade({ lot: '13', name: '인근A', price: 330_000_000 }),
      trade({ lot: '14', name: '인근B', price: 360_000_000 }),
      trade({ lot: '15', name: '인근C', monthlyRent: 0, price: 250_000_000 }),
      trade({ lot: '16', name: '인근D', area: 64, price: 900_000_000 }),
      trade({ lot: '17', name: '인근E', cancelled: true, price: 100_000_000 }),
      trade({ lot: '18', name: '인근F', neighborhood: '대치동', price: 100_000_000 }),
    ]
    expect(nearbyPlanningPrice(reference, [page([trade(), ...other])], ['202611'])).toMatchObject({ kind: 'nearby', price: 330_000_000 })
    expect(nearbyPlanningPrice(reference, [page(other.slice(0, 2))], ['202611'])).toBeNull()
  })

  it('keeps purchase, presale, valuation and chosen price separate and disallows cancelled evidence', () => {
    const apartment: Apartment = { ...reference, id: 'home', address: '', updatedAt, market: reference,
      prices: [], dataKind: 'user', lowGrowth: null, baseGrowth: null, highGrowth: null }
    const owned = account({ name: '내 집', ownedProperty: {
      market: reference, address: '', area: 60, unitLabel: '', purchasePrice: 320_000_000, presalePrice: 290_000_000,
      currentPrice: 510_000_000, acquiredOn: '2025-01-01', priceUpdatedAt: updatedAt, estimate: null, sharePercent: 50,
      acquisitionTax: 0, acquisitionBrokerage: 0, annualHoldingTax: 0, monthlyMaintenance: 0, saleTax: 0, saleCosts: 0, loanIds: [],
      occupancy: 'owner', monthlyRent: 0, leaseEndMonth: null, tenantDeposit: 0,
    } })
    const cache = { pages: [page([trade()])], area: '', favorites: {} }
    const { official, owned: values } = planningPrices(apartment, [owned], cache)
    expect(values.map(value => [value.kind, value.price])).toEqual([['purchase', 320_000_000], ['presale', 290_000_000], ['valuation', 510_000_000]])
    const selected = planningPrices({ ...apartment, planningPrice: values[1] }, [owned], cache)
    expect(selected.selected).toEqual(values[1])
    expect(selected.newerTrade).toEqual(official)
    const cancelled = planningPrices({ ...apartment, planningPrice: official! }, [], { ...cache, pages: [page([trade({ cancelled: true })])] })
    expect(cancelled.selected).toBeNull()
    expect(isWithdrawnPrice(official!, cancelled.observations)).toBe(true)
  })
})
