import type { Loan } from '../domain/wealth'
import { shiftMonth } from './salary'

export function annuityPayment(balance: number, annualRate: number, months: number): number {
  if (balance <= 0) return 0
  if (months <= 0) return balance
  const rate = annualRate / 1200
  return rate === 0 ? balance / months : balance * rate / -Math.expm1(-months * Math.log1p(rate))
}

export interface LoanState {
  balance: number
  elapsed: number
  rate: number
  payment: number
  principalInstallment: number
}
export interface LoanDue {
  state: LoanState
  active: boolean
  principal: number
  interest: number
  requestedExtra: number
}
export interface LoanRow {
  month: string
  openingBalance: number
  rate: number
  principal: number
  interest: number
  extra: number
  fee: number
  payment: number
  balance: number
}

export function createLoanState(loan: Loan): LoanState {
  const repaymentMonths = loan.remainingMonths - loan.graceMonths
  return {
    balance: loan.balance, elapsed: 0, rate: loan.annualRate,
    payment: annuityPayment(loan.balance, loan.annualRate, repaymentMonths),
    principalInstallment: loan.balance / repaymentMonths,
  }
}

export function loanDue(loan: Loan, previous: LoanState, month: string, rateDelta = 0, variableRate?: number): LoanDue {
  const state = { ...previous }
  if (month < loan.firstPaymentMonth || state.balance <= 1e-7) {
    return { state, active: false, principal: 0, interest: 0, requestedExtra: 0 }
  }
  if (loan.rateType === 'variable') {
    let change: Loan['rateChanges'][number] | undefined
    for (const candidate of loan.rateChanges) {
      if (candidate.month <= month && (!change || candidate.month > change.month)) change = candidate
    }
    const rate = Math.min(100, Math.max(0, (variableRate ?? change?.annualRate ?? loan.annualRate) + rateDelta))
    if (rate !== state.rate) {
      state.rate = rate
      state.payment = annuityPayment(state.balance, rate, loan.remainingMonths - Math.max(state.elapsed, loan.graceMonths))
    }
  }
  const interest = state.balance * state.rate / 1200
  const inGrace = state.elapsed < loan.graceMonths
  let principal = inGrace || loan.method === 'interestOnly' ? 0
    : loan.method === 'equalPrincipal' ? state.principalInstallment : Math.max(0, state.payment - interest)
  if (state.elapsed >= loan.remainingMonths - 1) principal = state.balance
  principal = Math.min(principal, state.balance)
  return {
    state, active: true, principal, interest,
    requestedExtra: loan.extraMonthly + loan.extraPayments.filter(p => p.month === month).reduce((sum, p) => sum + p.amount, 0),
  }
}

/** mandatory payment must already be funded. extraBudget is optional cash AFTER mandatory payments. */
export function settleLoan(loan: Loan, due: LoanDue, month: string, extraBudget = Infinity): { state: LoanState; row: LoanRow } {
  const state = { ...due.state }
  const openingBalance = state.balance
  const remaining = Math.max(0, openingBalance - due.principal)
  const feeRate = loan.prepaymentFeePercent / 100
  const extra = due.active ? Math.min(remaining, due.requestedExtra, Math.max(0, extraBudget) / (1 + feeRate)) : 0
  const fee = extra * feeRate
  state.balance = Math.max(0, remaining - extra)
  if (state.balance < 1e-7) state.balance = 0
  if (due.active) state.elapsed++
  if (extra > 0 && loan.prepaymentMode === 'reducePayment') {
    const months = loan.remainingMonths - Math.max(state.elapsed, loan.graceMonths)
    state.payment = annuityPayment(state.balance, state.rate, months)
    state.principalInstallment = months > 0 ? state.balance / months : state.balance
  }
  return {
    state,
    row: {
      month, openingBalance, rate: state.rate, principal: due.principal,
      interest: due.interest, extra, fee,
      payment: due.principal + due.interest + extra + fee, balance: state.balance,
    },
  }
}

/** Contractual schedule assumes all required payments are funded. Projection checks affordability separately. */
export function calculateLoanSchedule(loan: Loan): LoanRow[] {
  let state = createLoanState(loan)
  const rows: LoanRow[] = []
  for (let i = 0; i < loan.remainingMonths && state.balance > 1e-7; i++) {
    const month = shiftMonth(loan.firstPaymentMonth, i)
    const result = settleLoan(loan, loanDue(loan, state, month), month)
    rows.push(result.row); state = result.state
  }
  return rows
}
