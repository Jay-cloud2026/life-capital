import type { AssetAccount, Loan } from '../domain/wealth'
import type { HousingTransaction, ResidenceCost } from '../domain/transactions'
import type { PropertyUse } from '../domain/ownedProperty'
import { unlocked } from './assets'
import { createLoanState, loanDue, type LoanState } from './loan'

export const cashBalance = (accounts: AssetAccount[]) => accounts.reduce((sum, a) => sum + (a.kind === 'cash' ? a.value : 0), 0)
export function moveCash(accounts: AssetAccount[], amount: number) {
  if (amount >= 0) { accounts.find(a => a.kind === 'cash')!.value += amount; return }
  let left = -amount
  for (const a of accounts) {
    if (a.kind !== 'cash') continue
    const debit = Math.min(a.value, left)
    a.value -= debit; left -= debit
    if (left < 1e-8) break
  }
  if (left > 0.01) throw new Error('현금 원장 불일치')
}

export interface TransactionContext {
  accounts: AssetAccount[]
  loans: Loan[]
  states: LoanState[]
  residence: ResidenceCost | null
  propertyLoans: Map<string, string[]>
  propertyUses: Map<string, PropertyUse & { rentFrom: string }>
  rateDelta?: number
  variableRate?: number
}

/** Mutates only the caller's uncommitted monthly copy. A failure rolls back the entire month. */
export function applyHousingTransactions(ctx: TransactionContext, transactions: HousingTransaction[], month: string) {
  let gain = 0; let interest = 0; let principal = 0; let loanFees = 0; let costs = 0; let depositTransfer = 0
  const propertySales: { accountId: string; proceeds: number }[] = []
  function applyResidence(t: HousingTransaction) {
    if (t.primaryResidence) ctx.residence = { accountId: t.accountId, replacement: t.replacesMonthlyHousingCost,
      replacesExpenseId: t.replacesExpenseId, cost: t.monthlyHousingCost, startMonth: month, annualGrowthPercent: t.annualHousingCostGrowthPercent }
  }
  function fund(required: number, t: HousingTransaction) {
    const feeRate = t.liquidationFeePercent / 100
    for (const id of t.fundingAccountIds) {
      if (cashBalance(ctx.accounts) + 1e-6 >= required) break
      const a = ctx.accounts.find(a => a.id === id)
      if (!a || !a.liquid || !unlocked(a, month) || ['pension', 'property', 'leaseDeposit'].includes(a.kind)) return { error: '주택 자금에 사용할 수 없는 계정이 선택되었습니다.', shortfall: 0 }
      if (a.kind === 'cash' || feeRate >= 1) continue
      const sold = Math.min(a.value, (required - cashBalance(ctx.accounts)) / (1 - feeRate))
      const fee = sold * feeRate
      if (a.principal !== null && a.value > 0) a.principal *= 1 - sold / a.value
      a.value -= sold
      moveCash(ctx.accounts, sold - fee)
      gain -= fee; costs += fee
    }
    const shortfall = Math.max(0, required - cashBalance(ctx.accounts))
    return shortfall > 1e-6 ? { error: null, shortfall } : null
  }
  for (const t of transactions.filter(t => t.month === month)) {
    const existing = ctx.accounts.find(a => a.id === t.accountId)
    if (t.kind === 'changeUse') {
      if (existing?.kind !== 'property' || !t.propertyUse) return { gain, interest, principal, loanFees, costs, error: '임대·실거주로 변경할 주택과 새 조건을 확인하세요.', shortfall: 0 }
      const previous = ctx.propertyUses.get(t.accountId)
      const delta = t.propertyUse.tenantDeposit - (previous?.tenantDeposit ?? 0)
      if (delta - t.costs < t.reserve) {
        const failure = fund(t.reserve + t.costs - delta, t)
        if (failure) return { gain, interest, principal, loanFees, costs, ...failure }
      }
      moveCash(ctx.accounts, delta - t.costs)
      depositTransfer -= delta
      costs += t.costs
      gain -= t.costs
      ctx.propertyUses.set(t.accountId, { ...t.propertyUse, rentFrom: month })
      if (t.propertyUse.occupancy === 'owner') applyResidence(t)
      else if (ctx.residence?.accountId === t.accountId) ctx.residence = null
    } else if (t.kind === 'buy' || t.kind === 'leaseIn') {
      if (existing || t.price === null) return { gain, interest, principal, loanFees, costs, error: '매수/입주 대상 ID가 중복되거나 가격이 미입력입니다.', shortfall: 0 }
      if (t.newLoan) {
        if (ctx.loans.some(l => l.id === t.newLoan!.id) || t.newLoan.firstPaymentMonth < month || t.newLoan.balance > t.price) return { gain, interest, principal, loanFees, costs, error: '신규 대출 ID·첫 상환월·금액을 확인하세요.', shortfall: 0 }
        ctx.loans.push(structuredClone(t.newLoan)); ctx.states.push(createLoanState(t.newLoan))
        ctx.propertyLoans.set(t.accountId, [t.newLoan.id])
        moveCash(ctx.accounts, t.newLoan.balance)
      }
      const failure = fund(t.price + t.costs + t.reserve, t)
      if (failure) return { gain, interest, principal, loanFees, costs, ...failure }
      moveCash(ctx.accounts, -t.price - t.costs)
      if (t.kind === 'leaseIn') depositTransfer += t.price
      ctx.accounts.push({
        id: t.accountId, name: t.name, kind: t.kind === 'buy' ? 'property' : 'leaseDeposit',
        value: t.price, principal: t.price + t.costs, monthlyContribution: 0,
        annualReturnPercent: t.kind === 'buy' ? t.annualGrowthPercent : 0, annualDistributionPercent: 0,
        distributionTaxPercent: 0, annualFeePercent: 0, distributionMode: 'reinvest',
        liquid: false, availableFrom: null, housingEligible: false,
      })
      gain -= t.costs; costs += t.costs
      applyResidence(t)
    } else {
      if (!existing || existing.kind !== (t.kind === 'sell' ? 'property' : 'leaseDeposit')) return { gain, interest, principal, loanFees, costs, error: '매도/보증금 반환 대상 자산을 찾을 수 없습니다.', shortfall: 0 }
      const price = t.price ?? existing.value
      let payoff = 0
      const ids = new Set([...t.closeLoanIds, ...(ctx.propertyLoans.get(t.accountId) ?? [])])
      const closures: { index: number; interest: number; fee: number; balance: number }[] = []
      for (const id of ids) {
        const index = ctx.loans.findIndex(l => l.id === id)
        if (index < 0) return { gain, interest, principal, loanFees, costs, error: '매도 시 상환할 대출 ID를 찾을 수 없습니다.', shortfall: 0 }
        const due = loanDue(ctx.loans[index], ctx.states[index], month, ctx.rateDelta ?? 0, ctx.variableRate)
        const balance = ctx.states[index].balance
        const fee = balance * ctx.loans[index].prepaymentFeePercent / 100
        const closingInterest = due.interest
        payoff += balance + fee + closingInterest
        closures.push({ index, balance, interest: closingInterest, fee })
      }
      const tenantDeposit = t.kind === 'sell' ? ctx.propertyUses.get(t.accountId)?.tenantDeposit ?? 0 : 0
      const cashDelta = price - t.costs - t.saleTax - payoff - tenantDeposit
      if (cashDelta < t.reserve) {
        const failure = fund(t.reserve - cashDelta, t)
        if (failure) return { gain, interest, principal, loanFees, costs, ...failure }
      }
      moveCash(ctx.accounts, cashDelta)
      if (t.kind === 'leaseOut') depositTransfer -= price
      else {
        depositTransfer += tenantDeposit
        propertySales.push({ accountId: t.accountId, proceeds: cashDelta })
        ctx.propertyUses.delete(t.accountId)
      }
      for (const c of closures) {
        ctx.states[c.index] = { ...ctx.states[c.index], balance: 0 }
        interest += c.interest; principal += c.balance; loanFees += c.fee
      }
      gain += price - existing.value - t.costs - t.saleTax
      costs += t.costs + t.saleTax
      ctx.accounts.splice(ctx.accounts.indexOf(existing), 1)
      ctx.propertyLoans.delete(t.accountId)
      if (ctx.residence?.accountId === t.accountId) ctx.residence = null
    }
  }
  return { gain, interest, principal, loanFees, costs, depositTransfer, propertySales, error: null, shortfall: 0 }
}
