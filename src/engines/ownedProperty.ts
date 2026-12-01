import { shareOf, type OwnedProperty, type PropertyLocation, type PropertyUse } from '../domain/ownedProperty'
import { completePropertyMonth, normalizedName, summarizePrices, type PropertyPage } from '../domain/propertyMarket'
import type { AssetAccount, Loan, ProjectionSettings, WealthData } from '../domain/wealth'
import { growthBetween, ratesForYear } from './economy'
import { calculateLoanSchedule } from './loan'

export function estimateOwnedPrice(location: PropertyLocation, area: number, pages: PropertyPage[], months: string[]) {
  const scoped = pages.filter(page => page.kind === 'trade' && page.region === location.region && months.includes(page.month))
  const comparable = scoped.flatMap(page => page.rows.flatMap(row => {
    if (row.cancelled || row.monthlyRent !== null || row.neighborhood !== location.neighborhood || row.lot !== location.lot
      || normalizedName(row.name) !== normalizedName(location.name) || Math.abs(row.area - area) > area * 0.05 + 1e-8) return []
    return [{ row, fetchedAt: page.fetchedAt }]
  }))
  const exact = comparable.filter(({ row }) => Math.abs(row.area - area) < 0.00001)
  const selected = exact.length ? exact : comparable
  const sample = summarizePrices(selected.map(({ row }) => ({ ...row, price: row.price * area / row.area })))
  if (!sample || sample.median > 1e14) return null
  return {
    price: Math.round(sample.median),
    latestTrade: selected.map(({ row }) => row.date).sort().at(-1)!,
    updatedAt: selected.map(({ fetchedAt }) => fetchedAt).sort().at(-1)!,
    samples: selected.length,
    method: exact.length ? 'exact' as const : 'similar' as const,
    partial: months.some(month => !completePropertyMonth(scoped.filter(page => page.month === month))),
  }
}

export function tenantLiability(properties: Iterable<PropertyUse>) {
  let total = 0
  for (const property of properties) total += property.tenantDeposit
  return total
}

export function managedProperties(accounts: AssetAccount[]) {
  return accounts.flatMap(account => account.ownedProperty ? [account.ownedProperty] : [])
}
export function managedPropertyIds(wealth: WealthData) {
  return new Set(wealth.useAccounts ? wealth.accounts.filter(account => account.ownedProperty).map(account => account.id) : [])
}

export function portfolioOperating(wealth: WealthData, month: string) {
  let rent = 0
  let costs = 0
  let depositReturns = 0
  if (wealth.useAccounts) for (const property of managedProperties(wealth.accounts)) {
    if (month < property.acquiredOn.slice(0, 7)) continue
    const ended = property.leaseEndMonth !== null && month >= property.leaseEndMonth
    const amounts = operatingAmounts(property, month, wealth.projection)
    costs += amounts.costs
    if (!ended) rent += amounts.rent
    if (month === property.leaseEndMonth) depositReturns += property.tenantDeposit
  }
  return { rent, costs, depositReturns }
}

export function operatingAmounts(property: Pick<OwnedProperty, 'monthlyRent' | 'annualHoldingTax' | 'monthlyMaintenance'>, month: string,
  config?: ProjectionSettings, rentFrom = config?.startMonth) {
  const rentGrowth = config && rentFrom ? growthBetween(rentFrom, month, year => ratesForYear(config, year).rent ?? 0) : 1
  const costGrowth = config ? growthBetween(config.startMonth, month, year => ratesForYear(config, year).inflation ?? config.inflationPercent ?? 0) : 1
  return { rent: property.monthlyRent * rentGrowth, costs: (property.annualHoldingTax / 12 + property.monthlyMaintenance) * costGrowth }
}

export function ownedPropertyMetrics(property: OwnedProperty, loans: Loan[], month: string) {
  const linked = loans.filter(loan => property.loanIds.includes(loan.id))
  const value = shareOf(property.currentPrice, property.sharePercent)
  const purchase = shareOf(property.purchasePrice, property.sharePercent)
  const balance = linked.reduce((sum, loan) => sum + loan.balance, 0)
  const fees = linked.reduce((sum, loan) => sum + loan.balance * loan.prepaymentFeePercent / 100, 0)
  const dues = linked.flatMap(loan => calculateLoanSchedule(loan).filter(item => item.month === month))
  const monthlyDebt = dues.reduce((sum, item) => sum + item.payment, 0)
  const saleMonthInterest = dues.reduce((sum, row) => sum + row.interest, 0)
  const { rent, costs } = operatingAmounts(property, month)
  const gain = value - purchase
  const costBasis = purchase + property.acquisitionTax + property.acquisitionBrokerage
  const equity = value - balance - property.tenantDeposit
  return {
    value, balance, gain, percent: purchase > 0 ? gain / purchase * 100 : null, equity,
    netGain: value - costBasis, yield: costBasis > 0 ? (rent - costs) * 12 / costBasis * 100 : null,
    cashFlow: rent - costs - monthlyDebt, availableOnSale: equity - fees - saleMonthInterest - property.saleCosts - property.saleTax,
  }
}
