import type { Loan } from './wealth'
import type { PropertyUse } from './ownedProperty'
import type { PropertyPrice } from './propertyPrice'

/** Ordered within a month. These are virtual transactions, never actual account edits. */
export interface HousingTransaction {
  id: string
  month: string
  kind: 'buy' | 'sell' | 'leaseIn' | 'leaseOut' | 'changeUse'
  accountId: string
  name: string
  price: number | null
  priceBasis?: PropertyPrice
  collateral?: { price: number; assumed: boolean }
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
  propertyUse?: PropertyUse
}
export interface HousingStrategy {
  id: string
  name: string
  transactions: HousingTransaction[]
  assumptions?: HousingAssumptions
}
export interface HousingAssumptions {
  salary?: number
  inflation?: number
  investment?: number
}
export interface ResidenceCost {
  accountId: string
  replacement: number
  replacesExpenseId?: string | null
  cost: number
  startMonth: string
  annualGrowthPercent: number
}
