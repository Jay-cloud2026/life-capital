import type { FinanceData } from '../domain/finance'
import type { Profile, UserData } from '../domain/types'
import { assetBucket, assetBuckets, type AssetAccount, type AssetBucket, type WealthData } from '../domain/wealth'
import { calculateYear } from './cashflow'
import { calculateLoanSchedule } from './loan'
import { calculateOverview } from './overview'
import { managedProperties, managedPropertyIds, portfolioOperating, tenantLiability } from './ownedProperty'
import { sumAmounts } from './salary'
import type { ProjectionRow } from './projection'

const legacyNames: Record<AssetBucket, { name: string; kind: AssetAccount['kind'] }> = {
  cash: { name: '기본 정보의 현금·예적금', kind: 'deposit' },
  investments: { name: '기본 정보의 금융투자', kind: 'investment' },
  pension: { name: '기본 정보의 연금', kind: 'pension' },
  realEstate: { name: '기본 정보의 부동산·보증금', kind: 'property' },
}

export const usesRegisteredLoans = (wealth: WealthData) => wealth.useLoans || wealth.loans.length > 0
export const usesExpenseItems = (finance: FinanceData) => finance.expenseMode === 'items'
  || finance.flows.some(item => item.kind === 'expense' && !item.linkedLoanId && !item.linkedPropertyId)

export function registeredAssetBuckets(wealth: WealthData) {
  return new Set(wealth.useAccounts ? assetBuckets : [
    ...(wealth.recordedAssetBuckets ?? []), ...wealth.accounts.map(account => assetBucket[account.kind]),
  ])
}

export function resolveBalances(profile: Profile, wealth: WealthData) {
  const registered = registeredAssetBuckets(wealth)
  const totals = { cash: 0, investments: 0, pension: 0, realEstate: 0 }
  for (const account of wealth.accounts) totals[assetBucket[account.kind]] += account.value
  const balance = { ...profile }
  for (const bucket of assetBuckets) if (registered.has(bucket)) balance[bucket] = totals[bucket]
  const loanBalance = usesRegisteredLoans(wealth) ? wealth.loans.reduce((sum, loan) => sum + loan.balance, 0) : profile.debt
  const tenantDeposits = tenantLiability(managedProperties(wealth.accounts))
  balance.debt = loanBalance === null ? tenantDeposits || null : loanBalance + tenantDeposits
  const amounts = assetBuckets.flatMap(bucket => balance[bucket] ?? [])
  const totalAssets = amounts.length ? amounts.reduce((sum, value) => sum + value, 0) : null
  const netWorth = totalAssets !== null && balance.debt !== null ? totalAssets - balance.debt : null
  return { balance, registered, loanBalance, tenantDeposits, totalAssets, netWorth,
    assetMissing: assetBuckets.some(bucket => balance[bucket] === null), debtsIncomplete: loanBalance === null,
  }
}

export function ledgerFinance(finance: FinanceData): FinanceData {
  return usesExpenseItems(finance) && finance.expenseMode !== 'items' ? { ...finance, expenseMode: 'items' } : finance
}

export function liveProjectionInputs(user: Pick<UserData, 'profile' | 'wealth' | 'finance'>) {
  const { wealth, profile } = user
  const registered = registeredAssetBuckets(wealth)
  const ids = new Set(wealth.accounts.map(account => account.id))
  const fallback = assetBuckets.flatMap<AssetAccount>(bucket => {
    const value = profile[bucket]
    if (registered.has(bucket) || !value) return []
    let id = `profile-summary:${bucket}`
    while (ids.has(id)) id += ':'
    const definition = legacyNames[bucket]
    // Summary cash and deposits do not identify an immediately spendable balance.
    return [{
      id, ...definition, value, principal: null, monthlyContribution: 0, annualReturnPercent: 0,
      annualDistributionPercent: 0, distributionTaxPercent: 0, annualFeePercent: 0, distributionMode: 'reinvest' as const,
      liquid: false, availableFrom: null, housingEligible: false,
    }]
  })
  return { profile, finance: ledgerFinance(user.finance), wealth: {
    ...wealth, useAccounts: true, useLoans: usesRegisteredLoans(wealth), accounts: [...wealth.accounts, ...fallback],
    projection: { ...wealth.projection, cashFlowMode: 'finance' as const },
  } }
}

function scheduledBudget(wealth: WealthData) {
  const schedule = new Map<string, { interest: number; principal: number; costs: number }>()
  for (const loan of wealth.loans) for (const row of calculateLoanSchedule(loan)) {
    const month = schedule.get(row.month) ?? { interest: 0, principal: 0, costs: 0 }
    month.interest += row.interest
    month.principal += row.principal + row.extra
    month.costs += row.fee
    schedule.set(row.month, month)
  }
  return schedule
}

export function ledgerYear(user: Pick<UserData, 'finance' | 'profile' | 'wealth'>, year: number, forecastRows: ProjectionRow[] = []) {
  const finance = ledgerFinance(user.finance)
  const { wealth } = user
  const loanIds = new Set(wealth.loans.map(loan => loan.id))
  const propertyIds = managedPropertyIds(wealth)
  const schedule = scheduledBudget(wealth)
  const projections = new Map(forecastRows.map(row => [row.month, row]))
  const calculated = calculateYear(finance, user.profile, year, wealth.projection, loanIds, propertyIds)
  const months = calculated.months.map(item => {
    const forecast = projections.get(item.month)
    const scheduled = schedule.get(item.month)
    const interest = forecast?.interest ?? scheduled?.interest ?? 0
    const principal = forecast?.principalPaid ?? scheduled?.principal ?? 0
    const costs = forecast ? forecast.loanFees + forecast.housingCosts : scheduled?.costs ?? 0
    const property = portfolioOperating(wealth, item.month)
    const expenseBase = forecast?.expenses ?? sumAmounts([item.expenses, property.costs])
    const expenses = sumAmounts([expenseBase, interest, costs])
    const income = forecast?.income ?? sumAmounts([item.income, property.rent])
    const surplus = income === null || expenses === null ? null : income - expenses - principal
    return {
      ...item, forecast, interest, principal, costs, expenseBase, expenses, income, surplus,
      savingRate: income !== null && income > 0 && expenses !== null ? (income - expenses) / income * 100 : null,
      rent: forecast?.propertyRent ?? property.rent, propertyCosts: forecast?.propertyOperatingCosts ?? property.costs,
      deposit: forecast?.depositTransfer ?? property.depositReturns,
    }
  })
  return { ...calculated, months, loanIds, propertyIds, finance,
    income: sumAmounts(months.map(item => item.income)), expenses: sumAmounts(months.map(item => item.expenses)),
    surplus: sumAmounts(months.map(item => item.surplus)),
  }
}

export function financialOverview(user: Pick<UserData, 'profile' | 'finance' | 'wealth' | 'records'>, month: string) {
  const sources = resolveBalances(user.profile, user.wealth)
  const annual = ledgerYear(user, Number(month.slice(0, 4)))
  const budget = annual.months[Number(month.slice(5)) - 1]
  const overviewProfile = { ...sources.balance, monthlyTakeHome: budget.income, monthlyExpenses: budget.expenses }
  const overview = calculateOverview(overviewProfile, user.records)
  const { netWorth } = sources
  const cash = sources.registered.has('cash')
    ? user.wealth.accounts.filter(account => account.kind === 'cash').reduce((sum, account) => sum + account.value, 0) : user.profile.cash
  const emergencyMonths = cash !== null && budget.expenses !== null && budget.expenses > 0 ? cash / budget.expenses : null
  return {
    ...overview, ...sources, budget, cash, emergencyMonths,
    annualTakeHome: annual.income, annualSurplus: annual.surplus, surplus: budget.surplus, savingRate: budget.savingRate,
    progress: netWorth !== null && user.profile.targetAssets !== null && user.profile.targetAssets > 0 ? netWorth / user.profile.targetAssets * 100 : null,
  }
}
