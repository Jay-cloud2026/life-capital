import type { Apartment, HousingSettings } from '../domain/housing'
import { annuityPayment } from './loan'
import { monthIndex } from './salary'
import { validDate } from '../storage/financeValidation'

export function latestPrice(apartment: Apartment) {
  return [...apartment.prices].filter(p => !p.cancelled).sort((a, b) => a.date.localeCompare(b.date)).at(-1) ?? null
}
export function priceAt(apartment: Apartment, month: string, rate: number | null) {
  const latest = latestPrice(apartment)
  if (!latest || rate === null || month < latest.date.slice(0, 7)) return null
  return latest.price * (1 + rate / 100) ** ((monthIndex(month) - monthIndex(latest.date.slice(0, 7))) / 12)
}
export function loanCapital(payment: number, rate: number, months: number) {
  return Math.max(0, payment) / annuityPayment(1, rate, months)
}
export function housingBudget(s: HousingSettings, equity: number, monthlyIncome: number, monthlyExpenses: number, price: number, netSaleProceeds = 0) {
  const required = [s.annualIncome, s.ltv, s.dsr, s.dti, s.annualExistingService, s.annualExistingMortgageService, s.annualOtherDebtInterest, s.annualRate, s.stressRateAdd, s.acquisitionPercent, s.brokerPercent, s.fixedCosts, s.reserve, s.liquidationCostPercent]
  if (required.some(v => v === null) || !validDate(s.ruleAsOf) || !s.ruleSource.trim()) return null
  const annualDsrCapacity = Math.max(0, s.annualIncome! * s.dsr! / 100 - s.annualExistingService!)
  const annualDtiCapacity = Math.max(0, s.annualIncome! * s.dti! / 100 - s.annualExistingMortgageService! - s.annualOtherDebtInterest!)
  const stressRate = s.annualRate! + s.stressRateAdd!
  const limit = Math.min(
    loanCapital(Math.min(annualDsrCapacity, annualDtiCapacity) / 12, stressRate, s.months),
    loanCapital(Math.max(0, monthlyIncome - monthlyExpenses - s.annualExistingService! / 12), s.annualRate!, s.months),
  )
  const liquidatedEquity = equity * (1 - s.liquidationCostPercent! / 100)
  const available = liquidatedEquity + netSaleProceeds
  const netEquity = available - s.reserve! - s.fixedCosts!
  const costs = (s.acquisitionPercent! + s.brokerPercent!) / 100
  const ltv = s.ltv! / 100
  const ltvPriceLimit = 1 + costs - ltv > 0 ? Math.max(0, netEquity) / (1 + costs - ltv) : Infinity
  const sustainable = monthlyIncome - monthlyExpenses - s.annualExistingService! / 12 >= 0
  const budget = netEquity < 0 || !sustainable ? 0 : Math.max(0, Math.min(ltvPriceLimit, (netEquity + limit) / (1 + costs)))
  const loanNeeded = Math.max(0, price * (1 + costs) + s.fixedCosts! + s.reserve! - available)
  const loanLimit = Math.min(price * ltv, limit)
  const monthlyPayment = annuityPayment(loanNeeded, s.annualRate!, s.months)
  const necessaryCash = Math.max(0, price * (1 + costs) + s.fixedCosts! + s.reserve! - loanLimit - netSaleProceeds)
  const cashRetention = 1 - s.liquidationCostPercent! / 100
  return {
    budget, loanNeeded, loanLimit, monthlyPayment,
    feasible: price > 0 && price <= budget + 0.01 && loanNeeded <= loanLimit + 0.01,
    transactionCosts: price * costs + s.fixedCosts!,
    requiredEquity: necessaryCash === 0 ? 0 : cashRetention > 0 ? necessaryCash / cashRetention : null,
    liquidationCost: equity - liquidatedEquity,
    remainingEmergency: available + loanNeeded - price * (1 + costs) - s.fixedCosts!,
    monthlySurplus: monthlyIncome - monthlyExpenses - s.annualExistingService! / 12 - monthlyPayment,
  }
}
