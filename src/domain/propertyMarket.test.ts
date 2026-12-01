import { describe, expect, it } from 'vitest'
import { completePropertyMonth, contractMonths, mergeObservations, nextPropertyQuery, observeApartment, observedTrades, tenureMatches } from './propertyMarket'
import type { OfficialTrade, PropertyPage } from './propertyMarket'
import { districts, provinces, searchRegions } from './propertyRegions'

const page = (month: string, page: number, totalCount = 201): PropertyPage => ({
  kind: 'trade', region: '11680', month, page, totalCount, rows: [], fetchedAt: '2026-11-30T00:00:00Z',
})

describe('property market filters and request order', () => {
  it('uses 17 regional entry points, all Seoul districts and official neighborhood matches', () => {
    expect(provinces).toHaveLength(17)
    expect(provinces.every(province => districts.some(district => district.province === province))).toBe(true)
    const seoul = districts.filter(district => district.province === '서울')
    expect(seoul).toHaveLength(25)
    expect(seoul.every(district => district.neighborhoods.length > 0)).toBe(true)
    expect(searchRegions('서울 강남 대치')[0]).toMatchObject({ district: { code: '11680' }, neighborhood: '대치동' })
  })

  it('loads a first page per calendar month before fetching remaining pages and skips cached pages', () => {
    const months = contractMonths('2026-01', 3)
    expect(months).toEqual(['202601', '202512', '202511'])
    const pages = [page('202601', 1), page('202512', 1), page('202601', 2)]
    expect(nextPropertyQuery(pages, 'trade', '11680', months)).toMatchObject({ month: '202511', page: 1 })
    pages.push(page('202511', 1))
    expect(nextPropertyQuery(pages, 'trade', '11680', months)).toMatchObject({ month: '202601', page: 3 })
    expect(completePropertyMonth([page('202601', 1), page('202601', 2), page('202601', 3)])).toBe(true)
    expect(completePropertyMonth([page('202601', 1), page('202601', 2, 202), page('202601', 3)])).toBe(false)
  })

  it('separates lease deposits and paid monthly rent without another provider request', () => {
    const row: OfficialTrade = { name: '단지', neighborhood: '대치동', lot: '1', area: 84, floor: 5,
      date: '2026-11-01', price: 100000000, monthlyRent: null, cancelled: false }
    expect(tenureMatches(row, 'trade')).toBe(true)
    expect(tenureMatches({ ...row, monthlyRent: 0 }, 'jeonse')).toBe(true)
    expect(tenureMatches({ ...row, monthlyRent: 0 }, 'monthly')).toBe(false)
    expect(tenureMatches({ ...row, monthlyRent: 1200000 }, 'monthly')).toBe(true)
  })

  it('only archives the exact unit and lets a newer cancellation replace obsolete prices', () => {
    const sale: OfficialTrade = { name: '단지', neighborhood: '대치동', lot: '1', area: 84.83, floor: 5,
      date: '2026-11-01', price: 100_000_000, monthlyRent: null, cancelled: false }
    const reference = { ...sale, region: '11680' }
    const original = { ...page('202611', 1, 2), rows: [sale, { ...sale, area: 84.82 }] }
    const previous = observeApartment([original], reference)
    expect(observedTrades(previous, 'trade')).toEqual([sale])
    const corrected = { ...original, fetchedAt: '2026-12-01T00:00:00Z', rows: [{ ...sale, cancelled: true }] }
    const merged = mergeObservations(previous, observeApartment([corrected], reference))
    expect(observedTrades(merged, 'trade')).toEqual([])
    expect(mergeObservations(merged, previous)).toEqual(merged)
  })
})
