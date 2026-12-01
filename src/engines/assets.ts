import type { Profile } from '../domain/types'
import type { AssetAccount, WealthData } from '../domain/wealth'
import { managedProperties, tenantLiability } from './ownedProperty'

export const unlocked = (account: AssetAccount, month: string) =>
  account.kind === 'pension'
    ? account.availableFrom !== null && account.availableFrom <= month
    : account.availableFrom === null || account.availableFrom <= month

export function summarizeAccounts(accounts: AssetAccount[], month: string) {
  const total = accounts.reduce((sum, a) => sum + a.value, 0)
  return {
    total,
    cash: accounts.filter(a => a.kind === 'cash').reduce((sum, a) => sum + a.value, 0),
    liquid: accounts.filter(a => a.liquid && unlocked(a, month)).reduce((sum, a) => sum + a.value, 0),
    housingEquity: accounts.filter(a => a.housingEligible && a.liquid && unlocked(a, month) && a.kind !== 'pension' && a.kind !== 'property').reduce((sum, a) => sum + a.value, 0),
    principal: accounts.every(a => a.principal !== null) ? accounts.reduce((sum, a) => sum + (a.principal ?? 0), 0) : null,
    financial: accounts.filter(a => a.kind !== 'property' && a.kind !== 'leaseDeposit').reduce((sum, a) => sum + a.value, 0),
    property: accounts.filter(a => a.kind === 'property').reduce((sum, a) => sum + a.value, 0),
  }
}

export function accountsToProfile(profile: Profile, wealth: WealthData): Profile {
  const next = { ...profile }
  if (wealth.useAccounts) {
    next.cash = wealth.accounts.filter(a => a.kind === 'cash' || a.kind === 'deposit').reduce((sum, a) => sum + a.value, 0)
    next.investments = wealth.accounts.filter(a => a.kind === 'investment' || a.kind === 'other').reduce((sum, a) => sum + a.value, 0)
    next.pension = wealth.accounts.filter(a => a.kind === 'pension').reduce((sum, a) => sum + a.value, 0)
    next.realEstate = wealth.accounts.filter(a => a.kind === 'property' || a.kind === 'leaseDeposit').reduce((sum, a) => sum + a.value, 0)
  }
  if (wealth.useLoans) next.debt = wealth.loans.reduce((sum, l) => sum + l.balance, 0)
  if (wealth.useAccounts && next.debt !== null) next.debt += tenantLiability(managedProperties(wealth.accounts))
  return next
}

export function transferBetweenAccounts(accounts: AssetAccount[], fromId: string, toId: string, amount: number, month: string) {
  const from = accounts.find(a => a.id === fromId)
  const to = accounts.find(a => a.id === toId)
  if (!from || !to || fromId === toId) throw new Error('서로 다른 두 계정을 선택하세요.')
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > from.value) throw new Error('이체 금액이 잔액을 초과하거나 올바르지 않습니다.')
  if (!from.liquid || !unlocked(from, month) || from.kind === 'property' || from.kind === 'leaseDeposit' || to.kind === 'property' || to.kind === 'leaseDeposit') {
    throw new Error('인출 가능한 금융 계정 간 이체만 지원합니다. 주택 거래는 별도 엔진이 필요합니다.')
  }
  const sourcePrincipal = from.principal === null ? null : from.principal * (1 - amount / from.value)
  // Destination cost basis is newly paid cash. Source's realized gains are not a second cash receipt.
  return accounts.map(a => a.id === fromId ? { ...a, value: a.value - amount, principal: sourcePrincipal }
    : a.id === toId ? { ...a, value: a.value + amount, principal: a.principal === null ? null : a.principal + amount } : { ...a })
}

export function assetMonth(account: AssetAccount, month: string, monthlyReturn?: number) {
  const priceGain = account.value * (monthlyReturn ?? ((1 + account.annualReturnPercent / 100) ** (1 / 12) - 1))
  const distribution = account.value * account.annualDistributionPercent / 1200
  const tax = distribution * account.distributionTaxPercent / 100
  const netDistribution = distribution - tax
  const fee = Math.min(Math.max(0, account.value + priceGain), account.value * account.annualFeePercent / 1200)
  const cashDistribution = account.distributionMode === 'cash' && unlocked(account, month) ? netDistribution : 0
  return {
    value: Math.max(0, account.value + priceGain - fee + netDistribution - cashDistribution),
    cashDistribution, gain: priceGain + netDistribution - fee, fee, tax,
  }
}
