import type { PayrollRecord } from './payroll'

export type SalaryMode = 'direct' | 'gross' | 'detailed' | 'annual' | 'monthly' | 'hourly'
export type RuleBasis = 'fixed' | 'hourly' | 'basePercent' | 'annualPercent'
export type BonusScenario = 'conservative' | 'neutral' | 'optimistic'

export interface PayRule {
  id: string
  name: string
  basis: RuleBasis
  value: number | null
  hours: number | null
  taxFree: boolean
  includedInBase?: boolean
  growsWithSalary?: boolean
}

export interface WorkType {
  id: string
  name: string
  hourlyBase: number | null
  premiumPercent: number | null
  overlapPercent: number
  stackPremiums: boolean
  legalPremiumPercent: number | null
  thresholdHours?: number
  premiumOnly?: boolean
}

export interface MonthlyWork {
  month: string
  regularHours: number | null
  extra: Record<string, number>
}

export interface WorkEntry {
  id: string
  date: string
  typeId: string
  hours: number
  payMonth: string
}

export interface Bonus {
  id: string
  name: string
  payMonth: string
  basis: 'fixed' | 'basePercent' | 'annualPercent'
  conservative: number | null
  neutral: number | null
  optimistic: number | null
  withholdingPercent: number | null
  probabilityPercent: number | null
  confirmed: boolean
  includedInBase?: boolean
}

export interface SalarySettings {
  mode: SalaryMode
  monthlyGross: number | null
  annualGross?: number | null
  hourlySource?: 'direct' | 'derived'
  baseSalary: number | null
  ordinaryWage: number | null
  ordinaryHourly: number | null
  standardHours: number | null
  monthlyDeductions: number | null
  deductionMode: 'total' | 'items' | 'percent'
  deductionPercent?: number | null
  deductionItems: { id: string; name: string; amount: number | null }[]
  extraDeductionPercent: number | null
  directIncludesExtras: boolean
  includesWork?: boolean
  applyRules?: boolean
  monthlyWorkLimit: number | null
  bonusScenario: BonusScenario
  rules: PayRule[]
  workTypes: WorkType[]
  workEntries: WorkEntry[]
  monthlyWork?: MonthlyWork[]
  bonuses: Bonus[]
}

export interface FlowItem {
  id: string
  name: string
  kind: 'income' | 'expense'
  category: string
  amount: number
  costs: number
  tax: number
  hours: number
  inKind: boolean
  replacementCost: number
  frequency: 'monthly' | 'yearly' | 'once'
  startMonth: string
  endMonth: string | null
  annualGrowthPercent: number
  growthSource?: 'custom' | 'inflation' | 'rent'
  startDate?: string
  endDate?: string | null
  linkedLoanId?: string | null
  linkedPropertyId?: string | null
}

export interface CashRecord {
  id: string
  date: string
  kind: 'income' | 'expense'
  category: string
  amount: number
  note: string
  transfer?: 'principal' | 'deposit' | 'saving' | 'investment'
}

export interface FinanceData {
  /** Explicit opt-in to replace profile-only overview calculations. */
  enabled: boolean
  expenseMode: 'profile' | 'items'
  salary: SalarySettings
  flows: FlowItem[]
  cashRecords: CashRecord[]
  payroll?: PayrollRecord[]
}

export function createFinance(): FinanceData {
  return {
    enabled: false, expenseMode: 'profile', flows: [], cashRecords: [],
    salary: {
      mode: 'direct', monthlyGross: null, baseSalary: null,
      ordinaryWage: null, ordinaryHourly: null, standardHours: null,
      monthlyDeductions: null, deductionMode: 'total', deductionItems: [], extraDeductionPercent: null,
      directIncludesExtras: true, monthlyWorkLimit: null, bonusScenario: 'neutral',
      rules: [], workEntries: [], bonuses: [],
      workTypes: ['평일 연장', '야간', '휴일', '주말 특근', '교대', '기타'].map((name, i) => ({
        id: `work-${i}`, name, hourlyBase: null, premiumPercent: null,
        overlapPercent: 0, stackPremiums: true, legalPremiumPercent: null,
      })),
    },
  }
}
