import type { Profile, StoredState, UserData } from './types'
import { createFinance } from './finance'
import { createWealth } from './wealth'
import { createSimulation } from './simulation'

export const emptyProfile: Profile = {
  age: null, hireYear: null, jobTitle: '', annualSalary: null,
  monthlyTakeHome: null, monthlyExpenses: null,
  cash: null, investments: null, pension: null, realEstate: null, debt: null,
  retirementAge: null, targetAssets: null, region: '',
}

export function createEmptyState(): StoredState {
  return {
    version: 4, updatedAt: new Date().toISOString(),
    user: { profile: { ...emptyProfile }, records: [], onboardingDismissed: false, finance: createFinance(), wealth: createWealth(), simulation: createSimulation() },
    preferences: { theme: 'system', privacy: false },
  }
}

/** Deliberately synthetic, isolated from the real user's financial information. */
export function createDemoData(now = new Date()): UserData {
  const assets = [161000000, 167500000, 170200000, 177800000, 185000000, 194500000, 204800000]
  const finance = createFinance()
  finance.salary.ordinaryHourly = 25000
  finance.salary.standardHours = 209
  finance.salary.extraDeductionPercent = 18
  finance.salary.monthlyWorkLimit = 40
  finance.salary.directIncludesExtras = false
  finance.salary.workTypes = finance.salary.workTypes.map((type, i) => ({
    ...type, premiumPercent: [50, 50, 50, 50, 20, 0][i],
  }))
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  finance.salary.workEntries = [
    { id: 'demo-work-1', date: `${month}-03`, payMonth: month, typeId: 'work-0', hours: 12 },
    { id: 'demo-work-2', date: `${month}-07`, payMonth: month, typeId: 'work-3', hours: 8 },
  ]
  finance.salary.bonuses = [{
    id: 'demo-bonus', name: '성과급 예시', payMonth: `${now.getFullYear()}-12`, basis: 'annualPercent',
    conservative: 0, neutral: 10, optimistic: 20, withholdingPercent: 22,
    probabilityPercent: 70, confirmed: false,
  }]
  const wealth = createWealth(now)
  wealth.useAccounts = true
  wealth.useLoans = true
  wealth.accounts = [
    { id: 'demo-cash', name: '현금 예시', kind: 'cash', value: 42000000, principal: 42000000, monthlyContribution: 0, annualReturnPercent: 0, annualDistributionPercent: 0, distributionTaxPercent: 0, annualFeePercent: 0, distributionMode: 'reinvest', liquid: true, availableFrom: null, housingEligible: true },
    { id: 'demo-etf', name: 'ETF 예시', kind: 'investment', value: 112800000, principal: 100000000, monthlyContribution: 1500000, annualReturnPercent: 4, annualDistributionPercent: 1, distributionTaxPercent: 15, annualFeePercent: 0.2, distributionMode: 'reinvest', liquid: true, availableFrom: null, housingEligible: true },
    { id: 'demo-pension', name: '연금 예시', kind: 'pension', value: 50000000, principal: null, monthlyContribution: 200000, annualReturnPercent: 3, annualDistributionPercent: 0, distributionTaxPercent: 0, annualFeePercent: 0, distributionMode: 'reinvest', liquid: false, availableFrom: null, housingEligible: false },
  ]
  wealth.loans = [{
    id: 'demo-loan', name: '신용대출 예시', kind: '신용대출', originalPrincipal: 30000000, balance: 20000000,
    firstPaymentMonth: month, remainingMonths: 60, annualRate: 4.5, rateType: 'fixed',
    rateChanges: [], method: 'annuity', graceMonths: 0, extraMonthly: 0, extraPayments: [],
    prepaymentFeePercent: 0, prepaymentMode: 'reducePayment',
  }]
  wealth.projection = { ...wealth.projection, inflationPercent: 2, salaryGrowthPercent: 2, expenseGrowthPercent: 2, cashReserve: 10000000 }
  return {
    onboardingDismissed: true,
    finance,
    wealth,
    simulation: createSimulation(),
    profile: {
      age: 31, hireYear: 2020, jobTitle: '직급 예시',
      annualSalary: 72000000, monthlyTakeHome: 4800000, monthlyExpenses: 2200000,
      cash: 42000000, investments: 112800000, pension: 50000000,
      realEstate: 0, debt: 20000000, retirementAge: 55, targetAssets: 500000000,
      region: '동탄',
    },
    records: assets.map((amount, i) => {
      const date = new Date(now.getFullYear(), now.getMonth() - 6 + i, 1)
      return {
        month: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
        assets: amount, debt: 20000000,
      }
    }),
  }
}
