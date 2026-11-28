import { createMonteCarlo, type MonteCarloSettings } from './monteCarlo'
export interface AnalysisSettings {
  monteCarlo: MonteCarloSettings
  retirementMonth: string | null
  retirementExpenses: number | null
  monthlyPension: number | null
  pensionStartMonth?: string | null
  withdrawalPercent: number | null
  retirementReturnPercent: number | null
  retirementInflationPercent: number | null
  liquidationFeePercent: number | null
  stress: {
    incomePauseMonths: number
    bonusCancelled: boolean
    investmentShockPercent: number
    propertyShockPercent: number
    loanRateDelta: number
    oneOffExpense: number
    inflationDelta: number
    sideIncomeCutPercent: number
  }
}
export function createAnalysis(): AnalysisSettings {
  return {
    monteCarlo: createMonteCarlo(),
    retirementMonth: null, retirementExpenses: null, monthlyPension: null, pensionStartMonth: null, withdrawalPercent: null,
    retirementReturnPercent: null, retirementInflationPercent: null, liquidationFeePercent: null,
    stress: { incomePauseMonths: 0, bonusCancelled: false, investmentShockPercent: 0, propertyShockPercent: 0, loanRateDelta: 0, oneOffExpense: 0, inflationDelta: 0, sideIncomeCutPercent: 0 },
  }
}
