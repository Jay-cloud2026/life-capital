import { assetBuckets, economyFields, type EconomyRates, type WealthData } from '../domain/wealth'
import { validDate, validMonth } from './financeValidation'
import { sameOwnedUnit, shareOf, type OwnedProperty, type PropertyUse } from '../domain/ownedProperty'

function obj(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('자산·대출 설정 구조가 올바르지 않습니다.')
  return raw as Record<string, unknown>
}
function text(raw: unknown, max = 100): string {
  if (typeof raw !== 'string' || raw.length > max) throw new Error('자산·대출 텍스트를 확인하세요.')
  return raw
}
function number(raw: unknown, min = 0, max = 1e14, integer = false): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < min || raw > max || integer && !Number.isSafeInteger(raw)) throw new Error('자산·대출의 숫자 범위를 확인하세요.')
  return raw
}
function optional(raw: unknown, min = 0, max = 1e14) { return raw === null ? null : number(raw, min, max) }
function bool(raw: unknown): boolean {
  if (typeof raw !== 'boolean') throw new Error('자산·대출 선택값이 올바르지 않습니다.')
  return raw
}
export function parseEconomy(raw: unknown): EconomyRates {
  const value = obj(raw)
  return Object.fromEntries(Object.entries(economyFields).flatMap(([key, field]) =>
    value[key] === undefined ? [] : [[key, number(value[key], field.min, field.max)]]))
}
function choice<T extends string>(raw: unknown, options: readonly T[]): T {
  if (!options.includes(raw as T)) throw new Error('지원하지 않는 자산·대출 방식입니다.')
  return raw as T
}
function month(raw: unknown): string {
  const value = text(raw, 7)
  if (!validMonth(value)) throw new Error('자산·대출의 기준 월을 확인하세요.')
  return value
}
function date(raw: unknown) {
  const value = text(raw, 10)
  if (!validDate(value)) throw new Error('부동산 기준일을 확인하세요.')
  return value
}
function timestamp(raw: unknown) {
  const value = text(raw, 40)
  if (!Number.isFinite(Date.parse(value))) throw new Error('시세 갱신일을 확인하세요.')
  return value
}
export function parsePropertyUse(raw: unknown): PropertyUse {
  const p = obj(raw)
  const occupancy = choice(p.occupancy, ['owner', 'jeonse', 'monthly', 'vacant'] as const)
  const tenantDeposit = number(p.tenantDeposit, 0, 1e14, true)
  const monthlyRent = number(p.monthlyRent, 0, 1e14, true)
  const leaseEndMonth = p.leaseEndMonth === null ? null : month(p.leaseEndMonth)
  if ((occupancy === 'owner' || occupancy === 'vacant') && (tenantDeposit || monthlyRent || leaseEndMonth) || occupancy === 'jeonse' && monthlyRent) {
    throw new Error('거주 형태와 임차 보증금·월세가 일치해야 합니다.')
  }
  return { occupancy, tenantDeposit, monthlyRent, leaseEndMonth }
}
function parseOwnedProperty(raw: unknown): OwnedProperty {
  const p = obj(raw)
  const market = p.market === null ? null : obj(p.market)
  const estimate = p.estimate === null ? null : obj(p.estimate)
  if (market && (!/^\d{5}$/.test(String(market.region)) || !market.name || !market.neighborhood || !market.lot)) throw new Error('실거래 단지 정보를 확인하세요.')
  if (!Array.isArray(p.loanIds) || p.loanIds.length > 100 || new Set(p.loanIds).size !== p.loanIds.length) throw new Error('부동산 연결 대출을 확인하세요.')
  return {
    address: text(p.address, 200), unitLabel: text(p.unitLabel),
    market: market && { region: text(market.region, 5), neighborhood: text(market.neighborhood), lot: text(market.lot), name: text(market.name) },
    area: number(p.area, 0.01, 500), sharePercent: number(p.sharePercent, 0.0001, 100),
    purchasePrice: number(p.purchasePrice, 0, 1e14, true), acquiredOn: date(p.acquiredOn),
    ...(p.presalePrice === undefined ? {} : { presalePrice: number(p.presalePrice, 1, 1e14, true) }),
    currentPrice: number(p.currentPrice, 0, 1e14, true), priceUpdatedAt: timestamp(p.priceUpdatedAt),
    estimate: estimate && {
      price: number(estimate.price, 1, 1e14, true), latestTrade: date(estimate.latestTrade), updatedAt: timestamp(estimate.updatedAt),
      samples: number(estimate.samples, 1, 10000, true), method: choice(estimate.method, ['exact', 'similar'] as const),
      partial: bool(estimate.partial),
    },
    acquisitionTax: number(p.acquisitionTax, 0, 1e14, true), acquisitionBrokerage: number(p.acquisitionBrokerage, 0, 1e14, true),
    annualHoldingTax: number(p.annualHoldingTax, 0, 1e14, true), monthlyMaintenance: number(p.monthlyMaintenance, 0, 1e14, true),
    saleTax: number(p.saleTax, 0, 1e14, true), saleCosts: number(p.saleCosts, 0, 1e14, true),
    ...parsePropertyUse(p), loanIds: p.loanIds.map(id => text(id)),
  }
}
function list<T>(raw: unknown, max: number, parse: (item: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(raw) || raw.length > max) throw new Error('자산·대출 항목 개수 제한을 초과했습니다.')
  const ids = new Set<string>()
  return raw.map(item => {
    const r = obj(item)
    const id = text(r.id)
    if (!id || ids.has(id)) throw new Error('자산·대출 항목 ID가 비어 있거나 중복되었습니다.')
    ids.add(id)
    return parse(r)
  })
}

export function parseWealth(raw: unknown): WealthData {
  const w = obj(raw)
  const p = obj(w.projection)
  const result: WealthData = {
    useAccounts: bool(w.useAccounts), useLoans: bool(w.useLoans),
    ...(Array.isArray(w.recordedAssetBuckets) ? { recordedAssetBuckets: [...new Set(w.recordedAssetBuckets.map(value => choice(value, assetBuckets)))] } : {}),
    accounts: list(w.accounts, 200, a => ({
      id: text(a.id), name: text(a.name),
      kind: choice(a.kind, ['cash', 'deposit', 'investment', 'pension', 'property', 'leaseDeposit', 'other']),
      value: number(a.value, 0, 1e14, true), principal: optional(a.principal),
      monthlyContribution: number(a.monthlyContribution, 0, 1e14, true),
      annualReturnPercent: number(a.annualReturnPercent, -100, 1000),
      annualDistributionPercent: number(a.annualDistributionPercent, 0, 100),
      distributionTaxPercent: number(a.distributionTaxPercent, 0, 100),
      annualFeePercent: number(a.annualFeePercent, 0, 100),
      distributionMode: choice(a.distributionMode, ['cash', 'reinvest']),
      liquid: bool(a.liquid), availableFrom: a.availableFrom === null ? null : month(a.availableFrom),
      housingEligible: bool(a.housingEligible),
      ...(a.ownedProperty === undefined ? {} : { ownedProperty: parseOwnedProperty(a.ownedProperty) }),
    })),
    loans: list(w.loans, 100, l => ({
      id: text(l.id), name: text(l.name), kind: text(l.kind),
      originalPrincipal: optional(l.originalPrincipal), balance: number(l.balance, 0, 1e14, true),
      firstPaymentMonth: month(l.firstPaymentMonth), remainingMonths: number(l.remainingMonths, 1, 1200, true),
      annualRate: number(l.annualRate, 0, 100), rateType: choice(l.rateType, ['fixed', 'variable']),
      rateChanges: list(l.rateChanges, 100, r => ({ id: text(r.id), month: month(r.month), annualRate: number(r.annualRate, 0, 100) })),
      method: choice(l.method, ['annuity', 'equalPrincipal', 'interestOnly']),
      graceMonths: number(l.graceMonths, 0, 1199, true), extraMonthly: number(l.extraMonthly, 0, 1e14, true),
      extraPayments: list(l.extraPayments, 500, e => ({ id: text(e.id), month: month(e.month), amount: number(e.amount, 0, 1e14, true) })),
      prepaymentFeePercent: number(l.prepaymentFeePercent, 0, 100),
      prepaymentMode: choice(l.prepaymentMode, ['reducePayment', 'shortenTerm']),
    })),
    projection: {
      startMonth: month(p.startMonth), months: number(p.months, 1, 1200, true),
      cashFlowMode: choice(p.cashFlowMode, ['profile', 'finance']),
      inflationPercent: optional(p.inflationPercent, -50, 100),
      salaryGrowthPercent: optional(p.salaryGrowthPercent, -100, 100),
      ...(p.salaryChanges === undefined ? {} : { salaryChanges: list(p.salaryChanges, 100, c => ({
        id: text(c.id), month: month(c.month), kind: choice(c.kind, ['promotion', 'job'] as const),
        percent: number(c.percent, -100, 100),
      })) }),
      ...(p.economy === undefined ? {} : { economy: parseEconomy(p.economy) }),
      ...(p.economyYears === undefined ? {} : { economyYears: list(p.economyYears, 100, y => ({
        id: text(y.id), year: number(y.year, 1900, 9999, true), rates: parseEconomy(y.rates),
      })) }),
      ...(p.expensesFollowInflation === undefined ? {} : { expensesFollowInflation: bool(p.expensesFollowInflation) }),
      expenseGrowthPercent: optional(p.expenseGrowthPercent, -100, 100),
      cashReserve: optional(p.cashReserve),
    },
  }
  const economyYears = result.projection.economyYears ?? []
  if (new Set(economyYears.map(y => y.year)).size !== economyYears.length) throw new Error('경제 가정은 연도별로 하나만 등록할 수 있습니다.')
  const linked = new Set<string>()
  const knownLoans = new Set(result.loans.map(loan => loan.id))
  for (const account of result.accounts) {
    if (account.kind === 'cash' && (!account.liquid || account.availableFrom !== null || account.monthlyContribution !== 0)) {
      throw new Error('현금 계정은 즉시 사용 가능해야 하며 추가 납입은 다른 계정으로 설정합니다.')
    }
    const property = account.ownedProperty
    if (!property) continue
    if (account.kind !== 'property') throw new Error('보유 부동산은 부동산 자산 계정에만 연결할 수 있습니다.')
    for (const id of property.loanIds) {
      if (!knownLoans.has(id)) throw new Error('부동산에 연결된 대출이 있습니다. 먼저 부동산 관리에서 연결을 해제하세요.')
      if (linked.has(id)) throw new Error('하나의 대출은 한 부동산에만 연결할 수 있습니다.')
      linked.add(id)
    }
    account.value = shareOf(property.currentPrice, property.sharePercent)
    account.principal = shareOf(property.purchasePrice, property.sharePercent) + property.acquisitionTax + property.acquisitionBrokerage
    account.monthlyContribution = account.annualDistributionPercent = account.distributionTaxPercent = account.annualFeePercent = 0
    account.liquid = account.housingEligible = false
  }
  const holdings = result.accounts.flatMap(account => account.ownedProperty ? [{ ...account.ownedProperty, name: account.name }] : [])
  if (holdings.some((property, index) => holdings.slice(0, index).some(other => sameOwnedUnit(property, other)))) {
    throw new Error('같은 보유 부동산이 중복 등록됐습니다. 호별 구분 이름을 확인하세요.')
  }
  for (const loan of result.loans) {
    if (loan.graceMonths >= loan.remainingMonths) throw new Error('거치기간은 남은 대출기간보다 짧아야 합니다.')
    const months = new Set<string>()
    for (const change of loan.rateChanges) {
      if (months.has(change.month)) throw new Error('같은 월에 금리 변경을 중복 등록할 수 없습니다.')
      months.add(change.month)
      if (change.month < loan.firstPaymentMonth) throw new Error('금리 변경 월은 첫 상환월 이후여야 합니다.')
    }
    if (loan.extraPayments.some(e => e.month < loan.firstPaymentMonth)) throw new Error('중도상환 월은 첫 상환월 이후여야 합니다.')
  }
  if (result.accounts.reduce((sum, a) => sum + a.value, 0) > 1e15 || result.loans.reduce((sum, l) => sum + l.balance, 0) > 1e15) throw new Error('총자산·부채 계산 한도를 초과했습니다.')
  return result
}
