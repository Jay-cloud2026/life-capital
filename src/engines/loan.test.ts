import { describe, expect, it } from 'vitest'
import { loan } from '../test/fixtures'
import { annuityPayment, calculateLoanSchedule, createLoanState, loanDue, settleLoan } from './loan'

describe('loan schedules: boundary conditions and independently checkable examples', () => {
  it('calculates zero-rate installments without division by zero', () => {
    expect(annuityPayment(1200000, 0, 12)).toBe(100000)
    expect(annuityPayment(0, 0, 12)).toBe(0)
    expect(annuityPayment(1200000, 0, 0)).toBe(1200000)
  })
  it('calculates a known 12% / 12 month annuity and remains stable at tiny positive rates', () => {
    expect(annuityPayment(1200000, 12, 12)).toBeCloseTo(106618.5464, 4)
    expect(annuityPayment(1200000, 1e-12, 12)).toBeCloseTo(100000, 5)
  })
  it('returns no payment and no interest for a zero balance', () => {
    expect(calculateLoanSchedule(loan({ balance: 0 }))).toEqual([])
  })
  it('fully repays the zero-rate annuity at maturity', () => {
    const rows = calculateLoanSchedule(loan())
    expect(rows).toHaveLength(12)
    expect(rows[0].principal).toBe(100000)
    expect(rows.at(-1)?.balance).toBe(0)
    expect(rows.reduce((sum, r) => sum + r.principal, 0)).toBe(1200000)
    expect(rows.reduce((sum, r) => sum + r.interest, 0)).toBe(0)
  })
  it('calculates equal principal: first 112000, last 101000, total interest 78000', () => {
    const rows = calculateLoanSchedule(loan({ method: 'equalPrincipal', annualRate: 12 }))
    expect(rows[0].payment).toBe(112000)
    expect(rows.at(-1)?.payment).toBe(101000)
    expect(rows.reduce((sum, r) => sum + r.interest, 0)).toBe(78000)
  })
  it('repays annuity principal once, with constant payments before final floating point adjustment', () => {
    const rows = calculateLoanSchedule(loan({ annualRate: 12 }))
    expect(rows[5].payment).toBeCloseTo(rows[0].payment, 6)
    expect(rows.reduce((sum, r) => sum + r.principal, 0)).toBeCloseTo(1200000, 5)
    expect(rows.at(-1)?.balance).toBe(0)
    expect(rows.reduce((sum, r) => sum + r.interest, 0)).toBeCloseTo(79422.55697, 2)
  })
  it('repays interest-only principal as a balloon in the final month', () => {
    const rows = calculateLoanSchedule(loan({ method: 'interestOnly', annualRate: 12 }))
    expect(rows[0].principal).toBe(0)
    expect(rows[0].payment).toBe(12000)
    expect(rows.at(-1)?.payment).toBe(1212000)
    expect(rows.reduce((sum, r) => sum + r.interest, 0)).toBe(144000)
  })
  it('ends grace and uses the remaining repayment months, not the full term', () => {
    const rows = calculateLoanSchedule(loan({ method: 'equalPrincipal', annualRate: 12, remainingMonths: 14, graceMonths: 2 }))
    expect(rows).toHaveLength(14)
    expect(rows[0].principal).toBe(0); expect(rows[1].principal).toBe(0)
    expect(rows[2].principal).toBe(100000)
    expect(rows.reduce((sum, r) => sum + r.interest, 0)).toBe(102000)
  })
  it('shortens the term while preserving scheduled payment criteria', () => {
    const rows = calculateLoanSchedule(loan({ extraMonthly: 100000, prepaymentMode: 'shortenTerm' }))
    expect(rows).toHaveLength(6)
    expect(rows.at(-1)?.balance).toBe(0)
    expect(rows.reduce((sum, r) => sum + r.principal + r.extra, 0)).toBe(1200000)
  })
  it('distinguishes payment reduction from term shortening', () => {
    const reduced = calculateLoanSchedule(loan({ extraMonthly: 100000, prepaymentMode: 'reducePayment' }))
    const shortened = calculateLoanSchedule(loan({ extraMonthly: 100000, prepaymentMode: 'shortenTerm' }))
    expect(reduced[1].principal).toBeCloseTo(1000000 / 11)
    expect(shortened[1].principal).toBe(100000)
    expect(reduced.length).toBeGreaterThan(shortened.length)
  })
  it('caps prepayment by both balance and budget including fees', () => {
    const l = loan({ extraMonthly: 2000000, prepaymentFeePercent: 1 })
    const due = loanDue(l, createLoanState(l), '2026-01')
    const r = settleLoan(l, due, '2026-01', 505000)
    expect(r.row.extra).toBe(500000); expect(r.row.fee).toBe(5000)
    expect(r.row.balance).toBe(600000)
    expect(r.row.payment).toBe(605000)
    const fullyFunded = calculateLoanSchedule(l)
    expect(fullyFunded).toHaveLength(1)
    expect(fullyFunded[0].extra).toBe(1100000)
  })
  it('applies one-off prepayments only in the specified month', () => {
    const rows = calculateLoanSchedule(loan({ extraPayments: [{ id: 'extra', month: '2026-03', amount: 500000 }] }))
    expect(rows[1].extra).toBe(0); expect(rows[2].extra).toBe(500000); expect(rows[3].extra).toBe(0)
  })
  it('recasts variable-rate annuity on the remaining term and reaches maturity', () => {
    const rows = calculateLoanSchedule(loan({ rateType: 'variable', rateChanges: [{ id: 'rate', month: '2026-07', annualRate: 12 }] }))
    expect(rows[5].balance).toBe(600000)
    expect(rows[6].rate).toBe(12)
    expect(rows[6].interest).toBe(6000)
    expect(rows.at(-1)?.balance).toBe(0)
    expect(rows.reduce((sum, r) => sum + r.principal, 0)).toBeCloseTo(1200000)
  })
  it('does not apply speculative rate changes to a fixed-rate loan', () => {
    expect(calculateLoanSchedule(loan({ rateChanges: [{ id: 'ignored', month: '2026-01', annualRate: 12 }] }))[0].interest).toBe(0)
  })
  it('does not pay, advance, or generate a loan inflow before first payment month', () => {
    const l = loan()
    const state = createLoanState(l)
    const r = settleLoan(l, loanDue(l, state, '2025-12'), '2025-12')
    expect(r.state).toEqual(state)
    expect(r.row.payment).toBe(0)
  })
  it('does not mutate loan inputs or double-count fees as principal', () => {
    const l = loan({ annualRate: 6, extraMonthly: 10000, prepaymentFeePercent: 1 })
    const before = JSON.stringify(l)
    const rows = calculateLoanSchedule(l)
    expect(JSON.stringify(l)).toBe(before)
    expect(rows.reduce((sum, r) => sum + r.principal + r.extra, 0)).toBeCloseTo(l.balance)
  })
})
