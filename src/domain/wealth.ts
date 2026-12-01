export type AssetKind = 'cash' | 'deposit' | 'investment' | 'pension' | 'property' | 'leaseDeposit' | 'other'
export const assetBuckets = ['cash', 'investments', 'pension', 'realEstate'] as const
export type AssetBucket = typeof assetBuckets[number]
export const assetBucket: Record<AssetKind, AssetBucket> = {
  cash: 'cash', deposit: 'cash', investment: 'investments', other: 'investments',
  pension: 'pension', property: 'realEstate', leaseDeposit: 'realEstate',
}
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
  ownedProperty?: OwnedProperty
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

export const economyFields = {
  inflation: { label: '물가 상승률', min: -50, max: 100 },
  salary: { label: '급여 상승률', min: -100, max: 100 },
  investment: { label: '투자 가격수익률', min: -100, max: 1000 },
  property: { label: '부동산 가격 상승률', min: -100, max: 1000 },
  rent: { label: '월세·주거비 상승률', min: -99, max: 100 },
  deposit: { label: '예적금 금리', min: 0, max: 100 },
  variableLoan: { label: '변동 대출 금리', min: 0, max: 100 },
} as const
export type EconomyRates = Partial<Record<keyof typeof economyFields, number>>

export interface ProjectionSettings {
  startMonth: string
  months: number
  cashFlowMode: 'profile' | 'finance'
  inflationPercent: number | null
  salaryGrowthPercent: number | null
  salaryChanges?: { id: string; month: string; kind: 'promotion' | 'job'; percent: number }[]
  economy?: EconomyRates
  economyYears?: { id: string; year: number; rates: EconomyRates }[]
  expensesFollowInflation?: boolean
  expenseGrowthPercent: number | null
  cashReserve: number | null
}

export interface WealthData {
  useAccounts: boolean
  useLoans: boolean
  recordedAssetBuckets?: AssetBucket[]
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
import type { OwnedProperty } from './ownedProperty'
