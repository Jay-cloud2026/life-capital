import type { FinanceData } from './finance'
import type { WealthData } from './wealth'
import type { SimulationData } from './simulation'

export type Theme = 'light' | 'dark' | 'system'

/** Financial amounts are KRW. null means unknown; 0 means an explicitly entered zero. */
export interface Profile {
  age: number | null
  hireYear: number | null
  jobTitle: string
  annualSalary: number | null
  monthlyTakeHome: number | null
  monthlyExpenses: number | null
  cash: number | null
  investments: number | null
  pension: number | null
  realEstate: number | null
  debt: number | null
  retirementAge: number | null
  targetAssets: number | null
  region: string
}

export interface AssetRecord {
  month: string
  assets: number
  debt: number
}

export interface UserData {
  profile: Profile
  records: AssetRecord[]
  onboardingDismissed: boolean
  finance: FinanceData
  wealth: WealthData
  simulation: SimulationData
}

export interface StoredState {
  version: 4
  updatedAt: string
  user: UserData
  preferences: { theme: Theme; privacy: boolean }
}
