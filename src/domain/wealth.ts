export type AssetKind = 'cash' | 'deposit' | 'investment' | 'pension' | 'property' | 'leaseDeposit' | 'other'
export interface AssetAccount {
  id: string
  name: string
  kind: AssetKind
  value: number
  principal: number | null
  monthlyContribution: number
  annualReturnPercent: number
  annualDistributionPercent: number
  distributionTaxPercent: number
  annualFeePercent: number
  distributionMode: 'cash' | 'reinvest'
  liquid: boolean
  availableFrom: string | null
  housingEligible: boolean
}

export interface Loan {
  id: string
  name: string
  kind: string
  originalPrincipal: number | null
  balance: number
  firstPaymentMonth: string
  remainingMonths: number
  annualRate: number
  rateType: 'fixed' | 'variable'
  rateChanges: { id: string; month: string; annualRate: number }[]
  method: 'annuity' | 'equalPrincipal' | 'interestOnly'
  graceMonths: number
  extraMonthly: number
  extraPayments: { id: string; month: string; amount: number }[]
  prepaymentFeePercent: number
  prepaymentMode: 'reducePayment' | 'shortenTerm'
}

export interface ProjectionSettings {
  startMonth: string
  months: number
  cashFlowMode: 'profile' | 'finance'
  inflationPercent: number | null
  salaryGrowthPercent: number | null
  expenseGrowthPercent: number | null
  cashReserve: number | null
}

export interface WealthData {
  useAccounts: boolean
  useLoans: boolean
  accounts: AssetAccount[]
  loans: Loan[]
  projection: ProjectionSettings
}

export function createWealth(now = new Date()): WealthData {
  return {
    useAccounts: false, useLoans: false, accounts: [], loans: [],
    projection: {
      startMonth: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
      months: 120, cashFlowMode: 'profile', inflationPercent: null,
      salaryGrowthPercent: null, expenseGrowthPercent: null, cashReserve: null,
    },
  }
}

export const assetLabels: Record<AssetKind, string> = {
  cash: '현금·입출금', deposit: '예적금', investment: '주식·ETF·금융투자',
  pension: '연금·IRP·퇴직연금', property: '부동산', leaseDeposit: '임차 보증금', other: '기타 자산',
}
