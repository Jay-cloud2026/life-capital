import { createEmptyState } from '../domain/defaults'
import type { AssetAccount, Loan } from '../domain/wealth'

export function account(patch: Partial<AssetAccount> = {}): AssetAccount {
  return {
    id: 'cash', name: '현금', kind: 'cash', value: 0, principal: 0, monthlyContribution: 0,
    annualReturnPercent: 0, annualDistributionPercent: 0, distributionTaxPercent: 0,
    annualFeePercent: 0, distributionMode: 'reinvest', liquid: true, availableFrom: null,
    housingEligible: true, ...patch,
  }
}
export function loan(patch: Partial<Loan> = {}): Loan {
  return {
    id: 'loan', name: '대출', kind: '신용대출', originalPrincipal: null,
    balance: 1200000, firstPaymentMonth: '2026-01', remainingMonths: 12, annualRate: 0,
    rateType: 'fixed', rateChanges: [], method: 'annuity', graceMonths: 0,
    extraMonthly: 0, extraPayments: [], prepaymentFeePercent: 0, prepaymentMode: 'reducePayment', ...patch,
  }
}
export function projectionUser() {
  const user = createEmptyState().user
  user.profile.monthlyTakeHome = 0
  user.profile.monthlyExpenses = 0
  user.profile.debt = 0
  user.wealth.useAccounts = true
  user.wealth.useLoans = true
  user.wealth.accounts = [account()]
  user.wealth.projection = {
    startMonth: '2026-01', months: 12, cashFlowMode: 'profile', inflationPercent: 0,
    salaryGrowthPercent: 0, expenseGrowthPercent: 0, cashReserve: 0,
  }
  return user
}
