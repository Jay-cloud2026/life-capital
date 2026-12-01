import type { Loan } from './wealth'

/** Ordered within a month. These are virtual transactions, never actual account edits. */
export interface HousingTransaction {
  id: string
  month: string
  kind: 'buy' | 'sell' | 'leaseIn' | 'leaseOut'
  accountId: string
  name: string
  price: number | null
  costs: number
  saleTax: number
  annualGrowthPercent: number
  newLoan: Loan | null
  closeLoanIds: string[]
  fundingAccountIds: string[]
  liquidationFeePercent: number
  reserve: number
  primaryResidence: boolean
  replacesMonthlyHousingCost: number
  replacesExpenseId?: string | null
  monthlyHousingCost: number
  annualHousingCostGrowthPercent: number
}
export interface HousingStrategy {
  id: string
  name: string
  transactions: HousingTransaction[]
}
export interface ResidenceCost {
  accountId: string
  replacement: number
  replacesExpenseId?: string | null
  cost: number
  startMonth: string
  annualGrowthPercent: number
}
