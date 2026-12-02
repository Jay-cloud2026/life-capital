import type { Apartment, HousingData } from '../domain/housing'
import { validDate } from './financeValidation'
import { parseHousingStrategies } from './transactionValidation'
import { apartmentKey } from '../domain/propertyMarket'
import { parsePropertyPrice } from './propertyPriceValidation'
import { districts } from '../domain/propertyRegions'

function obj(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('부동산 데이터 구조를 확인하세요.')
  return raw as Record<string, unknown>
}
function str(raw: unknown, max = 200): string {
  if (typeof raw !== 'string' || raw.length > max) throw new Error('부동산 텍스트를 확인하세요.')
  return raw
}
function n(raw: unknown, min = 0, max = 1e14): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < min || raw > max) throw new Error('부동산 숫자 범위를 확인하세요.')
  return raw
}
function nullable(raw: unknown, min = 0, max = 1e14) { return raw === null ? null : n(raw, min, max) }
export function parseHousing(raw: unknown): HousingData {
  const h = obj(raw); const s = obj(h.settings)
  if (!Array.isArray(h.apartments) || h.apartments.length > 100) throw new Error('관심 아파트는 최대 100개입니다.')
  const seen = new Set<string>()
  const markets = new Set<string>()
  const apartments: Apartment[] = h.apartments.map(item => {
    const a = obj(item); const id = str(a.id, 100)
    if (!id || seen.has(id)) throw new Error('아파트 ID가 중복되거나 비어 있습니다.')
    seen.add(id)
    if (!Array.isArray(a.prices) || a.prices.length > 1000) throw new Error('단지별 가격은 최대 1,000개입니다.')
    const pointIds = new Set<string>()
    const prices = a.prices.map(point => {
      const p = obj(point); const date = str(p.date, 10); const pointId = str(p.id, 100)
      const now = new Date()
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
      if (!validDate(date) || date > today || pointIds.has(pointId) || !pointId || typeof p.cancelled !== 'boolean') throw new Error('가격 기준일(오늘 이전)·ID·취소 여부를 확인하세요.')
      pointIds.add(pointId)
      const price = n(p.price, 1)
      if (!Number.isSafeInteger(price)) throw new Error('가격은 원 단위 정수로 입력하세요.')
      const source = str(p.source)
      if (!source.trim()) throw new Error('가격 자료 출처를 입력하세요.')
      return { id: pointId, date, price, source, cancelled: p.cancelled }
    })
    const updatedAt = str(a.updatedAt, 40)
    if (!Number.isFinite(Date.parse(updatedAt)) || (a.dataKind !== 'user' && a.dataKind !== 'csv' && a.dataKind !== 'official')) throw new Error('부동산 출처 및 갱신 일시를 확인하세요.')
    const growth = [a.lowGrowth, a.baseGrowth, a.highGrowth].map(v => nullable(v, -99, 100))
    if (growth.every(v => v !== null) && !(growth[0]! <= growth[1]! && growth[1]! <= growth[2]!)) throw new Error('가격 상승률은 보수 ≤ 중립 ≤ 낙관 순서여야 합니다.')
    const name = str(a.name)
    if (!name.trim()) throw new Error('아파트 이름을 입력하세요.')
    const area = n(a.area, 0.01, 500)
    const region = a.region === undefined ? undefined : str(a.region, 5)
    if (region && !districts.some(item => item.code === region)) throw new Error('아파트 지역을 확인하세요.')
    const entry = { id, name, address: str(a.address), area, updatedAt, dataKind: a.dataKind, prices, lowGrowth: growth[0], baseGrowth: growth[1], highGrowth: growth[2],
      ...(region ? { region } : {}), ...(a.planningPrice === undefined ? {} : { planningPrice: parsePropertyPrice(a.planningPrice) }),
    } satisfies Apartment
    if (a.market === undefined) return entry
    const rawMarket = obj(a.market)
    const market = { region: str(rawMarket.region, 5), neighborhood: str(rawMarket.neighborhood), lot: str(rawMarket.lot), name: str(rawMarket.name) }
    const key = apartmentKey({ ...market, area })
    if (!/^\d{5}$/.test(market.region) || !market.neighborhood.trim() || !market.lot.trim() || !market.name.trim() || markets.has(key)) {
      throw new Error('관심 아파트의 실거래 단지 정보 또는 중복 등록을 확인하세요.')
    }
    markets.add(key)
    return { ...entry, market }
  })
  const months = n(s.months, 1, 600)
  if (!Number.isInteger(months)) throw new Error('대출 기간은 정수 개월로 입력하세요.')
  const strategies = h.strategies === undefined ? [] : parseHousingStrategies(h.strategies)
  const activeStrategyId = h.activeStrategyId === undefined || h.activeStrategyId === null ? null : str(h.activeStrategyId, 100)
  if (activeStrategyId && !strategies.some(s => s.id === activeStrategyId)) throw new Error('적용할 주거 전략을 찾을 수 없습니다.')
  const purchaseAge = s.purchaseAge == null ? null : n(s.purchaseAge, 1, 120)
  if (purchaseAge !== null && !Number.isInteger(purchaseAge)) throw new Error('매수 희망 나이는 정수로 입력하세요.')
  const targetApartmentId = s.targetApartmentId == null ? null : str(s.targetApartmentId, 100)
  const loanOffers = h.loanOffers === undefined ? undefined : (() => {
    if (!Array.isArray(h.loanOffers) || h.loanOffers.length > 20) throw new Error('내 대출 조건은 최대 20개까지 저장할 수 있어요.')
    const ids = new Set<string>()
    return h.loanOffers.map(raw => {
      const offer = obj(raw)
      const id = str(offer.id, 100), name = str(offer.name, 100)
      const years = n(offer.years, 1, 50), cap = n(offer.cap, 1)
      if (!id || ids.has(id) || !name.trim() || !Number.isInteger(years) || !Number.isSafeInteger(cap)) throw new Error('저장할 대출 이름·기간·금액을 확인하세요.')
      ids.add(id)
      return { id, name, years, cap, rate: n(offer.rate, 0, 30), ltv: nullable(offer.ltv, 0, 100) }
    })
  })()
  return {
    apartments, strategies, activeStrategyId, ...(loanOffers ? { loanOffers } : {}), settings: {
      annualIncome: nullable(s.annualIncome), ltv: nullable(s.ltv, 0, 100), dsr: nullable(s.dsr, 0, 100), dti: nullable(s.dti, 0, 100),
      annualExistingService: nullable(s.annualExistingService), annualExistingMortgageService: nullable(s.annualExistingMortgageService), annualOtherDebtInterest: nullable(s.annualOtherDebtInterest),
      annualRate: nullable(s.annualRate, 0, 100), stressRateAdd: nullable(s.stressRateAdd, 0, 100), months,
      acquisitionPercent: nullable(s.acquisitionPercent, 0, 100), brokerPercent: nullable(s.brokerPercent, 0, 10),
      fixedCosts: nullable(s.fixedCosts), reserve: nullable(s.reserve), liquidationCostPercent: nullable(s.liquidationCostPercent, 0, 100),
      ruleAsOf: str(s.ruleAsOf, 10), ruleSource: str(s.ruleSource),
      ...(s.purchaseAge === undefined ? {} : { purchaseAge }),
      ...(s.targetApartmentId === undefined ? {} : { targetApartmentId: targetApartmentId && seen.has(targetApartmentId) ? targetApartmentId : null }),
    },
  }
}
