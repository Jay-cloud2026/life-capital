import type { Profile } from './types'
import type { FinanceData } from './finance'
import type { EconomyRates, WealthData } from './wealth'
import { createHousing, type HousingData } from './housing'
import { createAnalysis, type AnalysisSettings } from './analysis'
import type { HousingAssumptions, HousingTransaction } from './transactions'

export interface LifeEvent {
  id: string
  name: string
  category: string
  startMonth: string
  endMonth: string | null
  frequency: 'once' | 'monthly'
  kind: 'income' | 'expense' | 'pauseSalary'
  direction: 'increase' | 'decrease'
  amount: number
}
export interface ScenarioAdjustments {
  incomeDelta: number
  expenseDelta: number
  additionalWorkHours: number
  workTypeId: string | null
  investmentReturnDelta: number
  extraRepayment: number
  loanId: string | null
  economy?: EconomyRates
  cashReserve?: number
  allocation?: CashAllocation
  housing?: { name: string; transactions: HousingTransaction[]; assumptions?: HousingAssumptions }
  events?: LifeEvent[]
  stress?: AnalysisSettings['stress']
}

export interface AllocationSplit { saving: number; investment: number; debt: number }
export interface CashAllocation {
  monthly: AllocationSplit
  bonus: AllocationSplit
  depositId: string | null
  investmentId: string | null
  loanId: string | null
}
export interface Scenario {
  id: string
  name: string
  adjustments: ScenarioAdjustments
}
export interface SimulationBase {
  profile: Profile
  finance: FinanceData
  wealth: WealthData
  events: LifeEvent[]
  transactions: HousingTransaction[]
  housingAssumptions?: HousingAssumptions
  liveSources?: boolean
}
export interface Goal {
  id: string
  name: string
  target: number
  targetMonth: string
  basis: 'nominal' | 'real'
  maxMonthlyIncome: number
  priority: number
  scenarioId?: string | null
}
export interface PredictionSnapshot {
  id: string
  name: string
  createdAt: string
  engineVersion: string
  base: SimulationBase
  scenarios: Scenario[]
  summaries: { id: string; netWorth: number | null; completedMonths: number; stopMonth: string | null }[]
  monthlyBaseline?: MonthlyPrediction[]
}
export interface MonthlyPrediction {
  id: string
  month: string
  openingNetWorth: number
  netWorth: number
  income: number
  expenses: number
  interest: number
  investmentGain: number
}
export interface ActualAudit { id: string; month: string; income: number; expenses: number; interest: number; investmentGain: number }
export interface SimulationData {
  base: SimulationBase | null
  scenarios: Scenario[]
  snapshots: PredictionSnapshot[]
  goals: Goal[]
  applyEvents: boolean
  events: LifeEvent[]
  housing: HousingData
  analysis: AnalysisSettings
  actualAudits?: ActualAudit[]
}
export function createSimulation(): SimulationData {
  return { base: null, scenarios: [], snapshots: [], goals: [], applyEvents: false, events: [], housing: createHousing(), analysis: createAnalysis(), actualAudits: [] }
}
export function emptyAdjustments(): ScenarioAdjustments {
  return { incomeDelta: 0, expenseDelta: 0, additionalWorkHours: 0, workTypeId: null, investmentReturnDelta: 0, extraRepayment: 0, loanId: null }
}
