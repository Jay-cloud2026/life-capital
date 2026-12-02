export const payrollKinds = { payslip: '급여명세서', withholding: '근로소득 원천징수영수증', contract: '연봉계약서', bonus: '성과급 지급명세서' } as const
export const payrollFields = {
  gross: '세전 지급 총액', annualGross: '연간 총급여', contractAnnual: '계약 연봉', base: '월 기본급', bonus: '상여·성과급',
  allowances: '근무수당 합계', deductions: '공제 합계', incomeTax: '소득세', localTax: '지방소득세',
  pension: '국민연금', health: '건강보험', care: '장기요양보험', employment: '고용보험', industrial: '산재보험', net: '실수령액',
} as const

export type PayrollKind = keyof typeof payrollKinds
export type PayrollField = keyof typeof payrollFields
export type PayrollValues = Partial<Record<PayrollField, number>>

export interface PayrollRecord {
  kind: PayrollKind
  period: string
  fingerprint: string
  values: PayrollValues
}

export interface PayrollImportChanges {
  records: PayrollRecord[]
  contract?: number
  net?: number
  base?: number
  growth?: number
}

export const annualPayroll = (kind: PayrollKind) => kind === 'contract' || kind === 'withholding'
export const payrollKey = ({ kind, period }: Pick<PayrollRecord, 'kind' | 'period'>) => `${kind}:${period}`
