import { priceLabels, type PropertyPrice } from '../domain/propertyPrice'
import { validDate } from './financeValidation'

export function parsePropertyPrice(raw: unknown): PropertyPrice {
  const p = raw as Partial<PropertyPrice> | null
  if (!p || typeof p !== 'object' || typeof p.kind !== 'string' || !Object.hasOwn(priceLabels, p.kind)
    || typeof p.price !== 'number' || !Number.isSafeInteger(p.price) || p.price <= 0 || p.price > 1e14
    || !(p.date === null || typeof p.date === 'string' && validDate(p.date))
    || typeof p.updatedAt !== 'string' || p.updatedAt.length > 40 || !Number.isFinite(Date.parse(p.updatedAt))
    || typeof p.source !== 'string' || !p.source.trim() || p.source.length > 200) throw new Error('가격과 출처 정보를 확인하세요.')
  return { kind: p.kind, price: p.price, date: p.date, source: p.source, updatedAt: p.updatedAt }
}
