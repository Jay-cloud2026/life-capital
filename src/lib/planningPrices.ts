import type { Apartment } from '../domain/housing'
import type { AssetAccount } from '../domain/wealth'
import { apartmentKey, normalizedName, officialSaleSource, summarizePrices } from '../domain/propertyMarket'
import type { ApartmentObservation, ApartmentReference, PropertyPage } from '../domain/propertyMarket'
import type { PropertyPrice } from '../domain/propertyPrice'
import { favoriteObservations, favoriteReference, favoriteSalePrice } from './propertyFavorites'
import { readPropertyCache } from './propertyApi'

export function officialPlanningPrice(apartment: Apartment, observations: ApartmentObservation[]): PropertyPrice | null {
  const point = favoriteSalePrice(apartment, observations, true)
  if (!point) return null
  const evidence = observations.find(item => item.kind === 'trade' && item.rows.some(row => !row.cancelled && row.date === point.date && row.price === point.price))
  return { kind: 'trade', price: point.price, date: point.date, source: officialSaleSource, updatedAt: evidence?.fetchedAt ?? apartment.updatedAt }
}

export function isSamePrice(a: PropertyPrice, b: PropertyPrice) {
  return a.kind === b.kind && a.price === b.price && a.date === b.date && a.source === b.source
}

export function isWithdrawnPrice(price: PropertyPrice, observations: ApartmentObservation[]) {
  if (price.kind !== 'trade' || !price.date) return false
  const evidence = observations.find(item => item.kind === 'trade' && item.month === price.date!.slice(0, 7).replace('-', ''))
  const matching = evidence?.rows.filter(row => row.date === price.date && row.price === price.price)
  return !!evidence && !matching?.some(row => !row.cancelled) && (evidence.complete || !!matching?.length)
}

export function nearbyPlanningPrice(reference: ApartmentReference, pages: PropertyPage[], months: string[]): PropertyPrice | null {
  const candidates = pages.filter(page => page.kind === 'trade' && page.region === reference.region && months.includes(page.month))
  const rows = candidates.flatMap(page => page.rows.filter(row => row.monthlyRent === null && row.price > 0 && !row.cancelled
    && row.neighborhood === reference.neighborhood && row.lot && row.lot !== reference.lot
    && normalizedName(row.name) !== normalizedName(reference.name) && Math.abs(row.area - reference.area) <= reference.area * 0.05))
  const lots = new Set(rows.map(row => row.lot)).size
  if (rows.length < 3 || lots < 2) return null
  const summary = summarizePrices(rows.map(row => ({ ...row, price: row.price / row.area })))!
  return {
    kind: 'nearby', price: Math.round(summary.median * reference.area),
    date: rows.map(row => row.date).sort().at(-1)!,
    updatedAt: candidates.map(page => page.fetchedAt).sort().at(-1)!,
    source: `국토교통부 매매 · 같은 법정동 ${lots}개 지번 ${rows.length}건 · 유사 면적(±5%)의 ㎡당 중앙값 환산`,
  }
}

export function planningPrices(apartment: Apartment, accounts: AssetAccount[], cache = readPropertyCache()) {
  const reference = favoriteReference(apartment)
  const observations = favoriteObservations(reference, cache)
  const official = officialPlanningPrice(apartment, observations)
  const legacyPoint = favoriteSalePrice(apartment, observations)
  const legacy: PropertyPrice | null = legacyPoint && legacyPoint.source !== officialSaleSource
    ? { kind: 'manual', price: legacyPoint.price, date: legacyPoint.date, source: legacyPoint.source, updatedAt: apartment.updatedAt } : null
  const owned = accounts.flatMap(account => {
    const home = account.ownedProperty
    if (!home || home.area !== apartment.area) return []
    const matched = home.market && reference
      ? apartmentKey({ ...home.market, name: reference.name, area: home.area }) === apartmentKey(reference)
        && normalizedName(home.market.name) === normalizedName(reference.name)
      : !!home.address && !!apartment.address && normalizedName(home.address) === normalizedName(apartment.address)
        && normalizedName(account.name) === normalizedName(apartment.name)
    if (!matched) return []
    const prices: PropertyPrice[] = []
    const source = `보유 부동산 · ${account.name}${home.unitLabel ? ` · ${home.unitLabel}` : ''}`.slice(0, 160)
    if (home.purchasePrice > 0) prices.push({ kind: 'purchase', price: home.purchasePrice, source, date: home.acquiredOn, updatedAt: home.priceUpdatedAt })
    if (home.presalePrice) prices.push({ kind: 'presale', price: home.presalePrice, source, date: null, updatedAt: home.priceUpdatedAt })
    if (home.currentPrice > 0) prices.push({
      kind: 'valuation', price: home.currentPrice, source: home.estimate ? `${source} · 실거래 기반 추정 (${home.estimate.samples}건)` : `${source} · 직접 평가`,
      date: home.estimate?.latestTrade ?? home.priceUpdatedAt.slice(0, 10), updatedAt: home.priceUpdatedAt,
    })
    return prices
  })
  const withdrawn = !!apartment.planningPrice && isWithdrawnPrice(apartment.planningPrice, observations)
  // A pinned price survives refresh; a verified cancellation needs a new explicit choice.
  const selected = apartment.planningPrice ? withdrawn ? null : apartment.planningPrice : official ?? legacy
  const newerTrade = official && (!selected || selected.kind !== 'trade' || !isSamePrice(official, selected) && official.date! >= (selected.date ?? ''))
    ? official : null
  return { selected, official, owned, legacy, observations, reference, withdrawn, newerTrade }
}

export function priceConfidence(price: PropertyPrice) {
  switch (price.kind) {
    case 'trade': return '공식 거래 기록 · 현재 시세·담보가 미확정'
    case 'purchase': return '등록한 계약 금액 · 현재 시세 아님'
    case 'nearby': return '낮음 · 주변 거래 참고 추정치'
    case 'valuation': return '참고 · 사용자가 등록한 평가액'
    case 'assessed': return '사용자 확인 공시값 · 시장 시세 아님'
    case 'presale': return '사용자 입력/등록 · 분양가 확인 필요'
    case 'kb':
    case 'reb': return '사용자 확인 시세 · 현재 적용 여부 미확인'
    default: return '사용자 가정 · 외부 검증 안 됨'
  }
}
