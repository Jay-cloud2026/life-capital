import { describe, expect, it } from 'vitest'
import { createEmptyState } from '../domain/defaults'
import type { PayrollRecord } from '../domain/payroll'
import { parseBackup, serializeBackup } from '../storage/store'
import { calculateCashFlow } from './cashflow'
import { extractPayroll, mergePayroll, payrollHistory } from './payrollImport'

describe('private payroll import', () => {
  it('recognizes stated pay and payout month without assigning an inferred contract', () => {
    const doc = extractPayroll(`급 여 명 세 서
귀속월 2026년 2월 · 지급일 2026년 3월 10일
월 기본급 3,000,000 원    근무수당 150,000
상여금 100,000
총 지급액 3,250,000
소득세 100,000    지방소득세 10,000
국민연금 130,000 · 건강보험 70,000
장기요양보험 7,000
고용보험 20,000
산재보험 0
공제 합계 337,000
실수령액 2,913,000
주민등록번호 990000-0000000`)
    expect(doc).toMatchObject({ kind: 'payslip', period: '2026-03', values: { base: 3_000_000, allowances: 150_000, gross: 3_250_000,
      bonus: 100_000, net: 2_913_000, incomeTax: 100_000, localTax: 10_000, pension: 130_000, health: 70_000, care: 7_000, employment: 20_000, industrial: 0, deductions: 337_000 } })
    expect(doc.values.contractAnnual).toBeUndefined()
    expect(JSON.stringify(doc)).not.toContain('990000')
  })

  it('keeps conflicting amounts blank and separates withholding and contracts', () => {
    const tax = extractPayroll('근로소득 원천징수영수증\n귀속연도 2025년\n총급여 48,000,000\n연봉 51,000,000\n상여금 6,000,000')
    expect(tax).toMatchObject({ period: '2025', values: { annualGross: 48_000_000, bonus: 6_000_000 } })
    expect(tax.values.contractAnnual).toBeUndefined()
    expect(extractPayroll('연봉계약서\n계약기간 2026-01-01 ~ 2026-12-31\n계약 연봉 50000000')).toMatchObject({ kind: 'contract', period: '2026', values: { contractAnnual: 50_000_000 } })
    expect(extractPayroll('성과급 지급명세서\n지급월 2026-12\n성과급 700000\n성과급 900000')).toMatchObject({ kind: 'bonus', conflicts: ['bonus'], values: {} })
    expect(extractPayroll('급여명세서\n기본급 3000,000 원\n실수령액 2.800,000 원').values).toEqual({ base: 3_000_000, net: 2_800_000 })
  })

  it('round-trips confirmed numbers, prevents duplicates and excludes overlapping cash receipts', () => {
    const state = createEmptyState()
    const withholding: PayrollRecord = { kind: 'withholding', period: '2025', fingerprint: 'a'.repeat(64), values: { annualGross: 50_000_000, bonus: 3_000_000 } }
    const earlier: PayrollRecord = { ...withholding, period: '2023', fingerprint: 'b'.repeat(64), values: { annualGross: 40_000_000, bonus: 1_000_000 } }
    const slip: PayrollRecord = { kind: 'payslip', period: '2025-01', fingerprint: 'c'.repeat(64), values: { net: 3_000_000, gross: 4_000_000, bonus: 250_000 } }
    const payout: PayrollRecord = { kind: 'bonus', period: '2025-01', fingerprint: 'd'.repeat(64), values: { net: 150_000, bonus: 250_000 } }
    state.user.finance.payroll = mergePayroll([], [withholding, earlier, slip, payout], new Set())
    const { finance, profile } = parseBackup(serializeBackup(state)).user
    expect(finance.payroll).toEqual(state.user.finance.payroll)
    const history = payrollHistory(finance.payroll!)
    expect(history.totals[1]).toMatchObject({ gross: 50_000_000, contract: null, bonus: 3_000_000 })
    expect(history.growth).toBeCloseTo(11.8034)
    expect(history.averageBonus).toBe(2_000_000)
    expect(() => mergePayroll(finance.payroll!, [slip], new Set())).toThrow(/이미 등록/)
    expect(() => mergePayroll(finance.payroll!, [{ ...slip, fingerprint: 'f'.repeat(64) }], new Set())).toThrow(/같은 종류/)
    expect(calculateCashFlow(finance, profile, '2025-01').actualIncome).toBe(3_000_000)
    finance.cashRecords.push({ id: 'manual', date: '2025-01-03', kind: 'income', category: '급여', amount: 3_000_000, note: '' })
    expect(calculateCashFlow(finance, profile, '2025-01')).toMatchObject({ actualIncome: 3_000_000, payrollOverlaps: true })
  })
})
