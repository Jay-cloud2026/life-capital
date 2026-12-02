import type { HousingStrategy, HousingTransaction } from '../domain/transactions'
import { createWealth } from '../domain/wealth'
import { parsePropertyUse, parseWealth } from './wealthValidation'
import { validMonth } from './financeValidation'
import { parsePropertyPrice } from './propertyPriceValidation'

function obj(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('주택 거래 구조를 확인하세요.')
  return raw as Record<string, unknown>
}
function text(raw: unknown) {
  if (typeof raw !== 'string' || raw.length > 100) throw new Error('주택 거래 텍스트를 확인하세요.')
  return raw
}
function number(raw: unknown, min = 0, max = 1e14, integer = true) {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < min || raw > max || integer && !Number.isSafeInteger(raw)) throw new Error('주택 거래 금액·비율을 확인하세요.')
  return raw
}
function ids(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length > 200) throw new Error('주택 자금 계정/대출 목록을 확인하세요.')
  const result = raw.map(text)
  if (new Set(result).size !== result.length) throw new Error('주택 자금 계정/대출 ID가 중복되었습니다.')
  return result
}
export function parseTransactions(raw: unknown): HousingTransaction[] {
  if (!Array.isArray(raw) || raw.length > 100) throw new Error('전략별 주택 거래는 최대 100개입니다.')
  const seen = new Set<string>()
  return raw.map(item => {
    const t = obj(item)
    const id = text(t.id); const month = text(t.month); const accountId = text(t.accountId)
    if (!id || seen.has(id) || !accountId || !validMonth(month)) throw new Error('주택 거래 ID·월·대상 계정을 확인하세요.')
    seen.add(id)
    if (!['buy', 'sell', 'leaseIn', 'leaseOut', 'changeUse'].includes(String(t.kind))) throw new Error('지원하지 않는 주택 거래입니다.')
    if (typeof t.primaryResidence !== 'boolean') throw new Error('실거주 여부를 확인하세요.')
    const price = t.price === null ? null : number(t.price)
    const priceBasis = t.priceBasis === undefined ? undefined : parsePropertyPrice(t.priceBasis)
    const collateral = t.collateral === undefined ? undefined : obj(t.collateral)
    if (priceBasis && priceBasis.price !== price || collateral && typeof collateral.assumed !== 'boolean') throw new Error('매수 가격과 담보가격의 출처를 확인하세요.')
    if ((t.kind === 'buy' || t.kind === 'leaseIn') && price === null) throw new Error('매수 가격/보증금을 입력하세요.')
    const propertyUse = t.propertyUse === undefined ? undefined : parsePropertyUse(t.propertyUse)
    if (t.kind === 'changeUse' && (!propertyUse || propertyUse.leaseEndMonth && propertyUse.leaseEndMonth <= month)) throw new Error('임대 전환 조건과 종료 월을 확인하세요.')
    return {
      id, month, accountId, kind: t.kind as HousingTransaction['kind'], name: text(t.name),
      price, costs: number(t.costs), saleTax: number(t.saleTax),
      ...(priceBasis ? { priceBasis } : {}),
      ...(collateral ? { collateral: { price: number(collateral.price, 1), assumed: collateral.assumed as boolean } } : {}),
      annualGrowthPercent: number(t.annualGrowthPercent, -100, 1000, false),
      newLoan: t.newLoan === null ? null : parseWealth({ ...createWealth(), loans: [t.newLoan] }).loans[0],
      closeLoanIds: ids(t.closeLoanIds), fundingAccountIds: ids(t.fundingAccountIds),
      liquidationFeePercent: number(t.liquidationFeePercent, 0, 100, false), reserve: number(t.reserve),
      primaryResidence: t.primaryResidence, replacesMonthlyHousingCost: number(t.replacesMonthlyHousingCost),
      ...(t.replacesExpenseId === undefined ? {} : { replacesExpenseId: t.replacesExpenseId === null ? null : text(t.replacesExpenseId) }),
      monthlyHousingCost: number(t.monthlyHousingCost),
      annualHousingCostGrowthPercent: number(t.annualHousingCostGrowthPercent, -99, 100, false),
      ...(propertyUse === undefined ? {} : { propertyUse }),
    }
  })
}
export function parseHousingAssumptions(raw: unknown) {
  const rates = obj(raw)
  return {
    ...(rates.salary === undefined ? {} : { salary: number(rates.salary, -99, 100, false) }),
    ...(rates.inflation === undefined ? {} : { inflation: number(rates.inflation, -50, 100, false) }),
    ...(rates.investment === undefined ? {} : { investment: number(rates.investment, -100, 100, false) }),
  }
}

export function parseHousingStrategies(raw: unknown): HousingStrategy[] {
  if (!Array.isArray(raw) || raw.length > 20) throw new Error('주거 전략은 최대 20개입니다.')
  const seen = new Set<string>()
  return raw.map(item => {
    const s = obj(item); const id = text(s.id)
    if (!id || seen.has(id)) throw new Error('주거 전략 ID가 중복되거나 비어 있습니다.')
    seen.add(id)
    return { id, name: text(s.name), transactions: parseTransactions(s.transactions),
      ...(s.assumptions === undefined ? {} : { assumptions: parseHousingAssumptions(s.assumptions) }) }
  })
}
