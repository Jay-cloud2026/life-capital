import type { Apartment, PricePoint } from '../domain/housing'
import { apartmentKey, mergeObservations, nextPropertyQuery, observeApartment, observedTrades, officialSaleSource } from '../domain/propertyMarket'
import type { ApartmentReference, PropertyPage, PropertyQuery } from '../domain/propertyMarket'
import { districts } from '../domain/propertyRegions'
import { readPropertyCache, queryKey } from './propertyApi'

export function favoriteReference(apartment: Apartment): ApartmentReference | undefined {
  const market = apartment.market
  if (market && districts.some(district => district.code === market.region)) return { ...market, area: apartment.area }
  if (market) return undefined
  // Old saves used the full official district name, legal neighborhood and lot.
  const matches = districts.flatMap(district => {
    if (!apartment.address.startsWith(`${district.name} `)) return []
    const [neighborhood, lot, ...rest] = apartment.address.slice(district.name.length + 1).split(' ')
    return !rest.length && district.neighborhoods.includes(neighborhood) && /^(산)?\d+(-\d+)?$/.test(lot ?? '')
      ? [{ region: district.code, neighborhood, lot, name: apartment.name, area: apartment.area }] : []
  })
  return matches.length === 1 ? matches[0] : undefined
}

export function favoriteObservations(reference: ApartmentReference | undefined, cache = readPropertyCache()) {
  if (!reference) return []
  return mergeObservations(cache.favorites[apartmentKey(reference)] ?? [], observeApartment(cache.pages, reference))
}

export function favoriteSalePrice(apartment: Apartment, observations = favoriteObservations(favoriteReference(apartment)), officialOnly = false): PricePoint | null {
  const row = observedTrades(observations, 'trade')[0]
  const observed: PricePoint | null = row ? { id: `observed:${row.date}:${row.price}`, date: row.date, price: row.price, source: officialSaleSource, cancelled: false } : null
  const allowed = apartment.prices.filter(point => !point.cancelled && (!officialOnly || point.source === officialSaleSource))
    .filter(point => point.source !== officialSaleSource || !observations.some(item => item.kind === 'trade'
      && item.month === point.date.slice(0, 7).replace('-', '') && (item.complete || item.rows.some(row => row.cancelled && row.date === point.date && row.price === point.price))))
    .sort((a, b) => b.date.localeCompare(a.date))
  return observed && (!allowed[0] || observed.date >= allowed[0].date) ? observed : allowed[0] ?? null
}

export function favoriteBatchNext(regions: string[], months: string[], force: boolean, now: number) {
  const lanes = [...new Set(regions)].flatMap(region => (['trade', 'rent'] as const).map(kind => ({ region, kind })))
  return (pages: PropertyPage[], requested: ReadonlySet<string>): PropertyQuery | null => {
    for (const lane of lanes) {
      const recent = { ...lane, month: months[0], page: 1 }
      const key = queryKey(recent)
      const cached = pages.find(page => queryKey(page) === key)
      if (!requested.has(key) && (force || !cached || now - Date.parse(cached.fetchedAt) >= 12 * 60 * 60 * 1000)) return recent
    }
    return lanes.flatMap(({ kind, region }) => nextPropertyQuery(pages, kind, region, months) ?? [])
      .filter(query => !requested.has(queryKey(query)))
      .sort((a, b) => Number(a.page !== 1) - Number(b.page !== 1) || b.month.localeCompare(a.month) || a.page - b.page)[0] ?? null
  }
}
