import type { MarketHistory } from './marketHistory'
export interface PolicyRegime {
  id: string; name: string; probability: number | null
  distributionTax: number | null; annualFee: number | null
  monthlyIncomeDelta: number; monthlyExpenseDelta: number; variableRateDelta: number
}
export interface MonteCarloSettings {
  distributionVolatility?: number | null
  expenseVolatility?: number | null
  regimes?: PolicyRegime[]
  distribution?: 'lognormal' | 'bootstrap'
  bootstrapBlockMonths?: number
  history?: MarketHistory | null
  paths: number
  seed: number
  investmentVolatility: number | null
  propertyVolatility: number | null
  correlation: number | null
  rateVolatility: number | null
  ratePersistence: number | null
  sampleBonuses: boolean
}
export function createMonteCarlo(): MonteCarloSettings {
  return { distributionVolatility: null, expenseVolatility: null, regimes: [], distribution: 'lognormal', bootstrapBlockMonths: 12, history: null, paths: 500, seed: 1, investmentVolatility: null, propertyVolatility: null, correlation: null, rateVolatility: null, ratePersistence: null, sampleBonuses: false }
}
