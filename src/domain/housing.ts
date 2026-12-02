import type { HousingStrategy } from './transactions'
import type { ApartmentReference } from './propertyMarket'
import type { PropertyPrice } from './propertyPrice'
export interface PricePoint { id: string; date: string; price: number; source: string; cancelled: boolean }
export interface Apartment {
  id: string
  name: string
  address: string
  area: number
  updatedAt: string
  dataKind: 'user' | 'csv' | 'official'
  prices: PricePoint[]
  lowGrowth: number | null
  baseGrowth: number | null
  highGrowth: number | null
  market?: Pick<ApartmentReference, 'region' | 'neighborhood' | 'lot' | 'name'>
  region?: string
  planningPrice?: PropertyPrice
}
export interface HousingSettings {
  annualIncome: number | null
  ltv: number | null
  dsr: number | null
  dti: number | null
  annualExistingService: number | null
  annualExistingMortgageService: number | null
  annualOtherDebtInterest: number | null
  annualRate: number | null
  stressRateAdd: number | null
  months: number
  acquisitionPercent: number | null
  brokerPercent: number | null
  fixedCosts: number | null
  reserve: number | null
  liquidationCostPercent: number | null
  ruleAsOf: string
  ruleSource: string
  targetApartmentId?: string | null
  purchaseAge?: number | null
}
export interface LoanOffer { id: string; name: string; cap: number; rate: number; years: number; ltv: number | null }
export interface HousingData { apartments: Apartment[]; settings: HousingSettings; strategies: HousingStrategy[]; activeStrategyId: string | null; loanOffers?: LoanOffer[] }
export function createHousing(): HousingData {
  return {
    apartments: [], strategies: [], activeStrategyId: null,
    settings: {
      annualIncome: null, ltv: null, dsr: null, dti: null, annualExistingService: null,
      annualExistingMortgageService: null, annualOtherDebtInterest: null, annualRate: null,
      stressRateAdd: null, months: 360, acquisitionPercent: null, brokerPercent: null,
      fixedCosts: null, reserve: null, liquidationCostPercent: null, ruleAsOf: '', ruleSource: '',
    },
  }
}
