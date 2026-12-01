import type { UserData } from '../domain/types'
import { currentOverrides, projectCurrent, runProjection, type ProjectionRow } from './projection'
import type { Loan } from '../domain/wealth'
import { liveProjectionInputs } from './financialLedger'

/** Separate-wallet household aggregation. Never assumes permission to transfer spouse funds. */
export function projectHousehold(primary: UserData, partner: UserData) {
  const leftConfig = primary.wealth.projection; const rightConfig = partner.wealth.projection
  const errors: string[] = []
  if (leftConfig.startMonth !== rightConfig.startMonth || leftConfig.months !== rightConfig.months) errors.push('두 사람의 미래 자산 시작 월과 기간을 동일하게 설정하세요.')
  if (leftConfig.inflationPercent !== rightConfig.inflationPercent) errors.push('실질 가구 자산 비교에는 같은 물가상승률이 필요합니다.')
  if (errors.length) return { errors, rows: [] as ProjectionRow[], primary: null, partner: null }
  const a = projectCurrent(primary); const b = projectCurrent(partner)
  errors.push(...a.errors.map(e => `본인: ${e}`), ...b.errors.map(e => `배우자: ${e}`))
  const rows = a.rows.slice(0, Math.min(a.rows.length, b.rows.length)).map((left, i) => {
    const right = b.rows[i]
    const row = {
      ...left, age: null,
      propertyPositions: [...left.propertyPositions, ...right.propertyPositions.map(item => ({ ...item, accountId: `partner:${item.accountId}` }))],
      propertySales: [...left.propertySales, ...right.propertySales.map(item => ({ ...item, accountId: `partner:${item.accountId}` }))],
    }
    for (const key of Object.keys(left) as (keyof ProjectionRow)[]) {
      if (key === 'month' || key === 'age' || key === 'propertyPositions' || key === 'propertySales') continue
      row[key] = left[key] + right[key]
    }
    return row
  })
  return { errors, rows, primary: a, partner: b }
}

export interface PoolOptions {
  accountShares: Record<string, number>
  loanShares: Record<string, number>
  duplicateMonthlyExpense: number
  partnerTransactionsFirst: boolean
}
/** A virtual shared wallet. Caller must explicitly consent and resolve duplicated ownership. */
export function projectPooledHousehold(primary: UserData, partner: UserData, options: PoolOptions) {
  const invalid = (message: string) => ({ rows: [], opening: null, errors: [message], failure: null })
  if (primary.wealth.projection.startMonth !== partner.wealth.projection.startMonth || primary.wealth.projection.months !== partner.wealth.projection.months || primary.wealth.projection.inflationPercent !== partner.wealth.projection.inflationPercent) return invalid('공동 원장은 두 사람의 시작 월·기간·물가 기준이 같아야 합니다.')
  if (!Number.isFinite(options.duplicateMonthlyExpense) || options.duplicateMonthlyExpense < 0 || options.duplicateMonthlyExpense > 1e14 || [...Object.values(options.accountShares), ...Object.values(options.loanShares)].some(v => !Number.isFinite(v) || v < 0 || v > 100)) return invalid('소유 지분·부채 부담률·중복 지출 차감액을 확인하세요.')
  // Compute each person's earned flows with a temporary bridge wallet. Only income/expenses
  // are retained; bridge cash, debt repayment and investment transfers are NEVER imported.
  const flows = [primary, partner].map(user => {
    const copy = structuredClone(user)
    let bridgeId = 'internal-flow-bridge'
    while (copy.wealth.accounts.some(a => a.id === bridgeId)) bridgeId += ':'
    copy.wealth.accounts.push({
      id: bridgeId, name: '내부 현금흐름 검증용 (합산 제외)', kind: 'cash', value: 1e14, principal: null,
      monthlyContribution: 0, annualReturnPercent: 0, annualDistributionPercent: 0, distributionTaxPercent: 0,
      annualFeePercent: 0, distributionMode: 'cash', liquid: true, availableFrom: null, housingEligible: false,
    })
    return projectCurrent(copy)
  })
  for (let i = 0; i < flows.length; i++) {
    if (flows[i].errors.length || flows[i].rows.length !== primary.wealth.projection.months) return invalid(`${i === 0 ? '본인' : '배우자'} 현금흐름을 생성하지 못했습니다: ${flows[i].errors[0] ?? '입력/계산 한도 확인'}`)
  }
  const merged = structuredClone(primary)
  merged.profile = { ...merged.profile, age: null, monthlyTakeHome: 0, monthlyExpenses: 0, debt: 0 }
  merged.wealth = { ...merged.wealth, useAccounts: true, useLoans: true, accounts: [], loans: [], projection: { ...merged.wealth.projection, cashFlowMode: 'profile', cashReserve: primary.wealth.projection.cashReserve! + partner.wealth.projection.cashReserve! } }
  const loanScaled = (loan: Loan, prefix: string, ratio: number): Loan => ({
    ...structuredClone(loan), id: prefix + loan.id, name: `${prefix === 'p:' ? '본인' : '배우자'} · ${loan.name}`,
    balance: loan.balance * ratio, originalPrincipal: loan.originalPrincipal === null ? null : loan.originalPrincipal * ratio,
    extraMonthly: loan.extraMonthly * ratio, extraPayments: loan.extraPayments.map(p => ({ ...p, id: prefix + p.id, amount: p.amount * ratio })),
    rateChanges: loan.rateChanges.map(r => ({ ...r, id: prefix + r.id })),
  })
  const trades = [primary, partner].map((user, i) => {
    const { wealth } = liveProjectionInputs(user)
    const prefix = i === 0 ? 'p:' : 's:'
    const role = i === 0 ? 'primary:' : 'partner:'
    for (const a of wealth.accounts) {
      const ratio = (options.accountShares[role + a.id] ?? 100) / 100
      const p = a.ownedProperty
      merged.wealth.accounts.push({ ...a, id: prefix + a.id, name: `${i === 0 ? '본인' : '배우자'} · ${a.name}`, value: a.value * ratio,
        principal: a.principal === null ? null : a.principal * ratio, monthlyContribution: a.monthlyContribution * ratio,
        ...(p ? { ownedProperty: { ...p, sharePercent: p.sharePercent * ratio,
          tenantDeposit: p.tenantDeposit * ratio, monthlyRent: p.monthlyRent * ratio,
          annualHoldingTax: p.annualHoldingTax * ratio, monthlyMaintenance: p.monthlyMaintenance * ratio,
          saleTax: p.saleTax * ratio, saleCosts: p.saleCosts * ratio,
          loanIds: p.loanIds.map(id => prefix + id),
        } } : {}),
      })
    }
    if (wealth.useLoans) for (const l of wealth.loans) merged.wealth.loans.push(loanScaled(l, prefix, (options.loanShares[role + l.id] ?? 100) / 100))
    return (currentOverrides(user).transactions ?? []).map(t => {
      const ratio = (options.accountShares[role + t.accountId] ?? 100) / 100
      return {
        ...structuredClone(t), id: prefix + t.id, accountId: prefix + t.accountId,
        fundingAccountIds: t.fundingAccountIds.map(id => prefix + id), closeLoanIds: t.closeLoanIds.map(id => prefix + id),
        newLoan: t.newLoan ? loanScaled(t.newLoan, prefix, 1) : null,
        ...(t.propertyUse ? { propertyUse: { ...t.propertyUse, tenantDeposit: t.propertyUse.tenantDeposit * ratio, monthlyRent: t.propertyUse.monthlyRent * ratio } } : {}),
        // Member residence expenses were already captured in flows above.
        primaryResidence: false,
      }
    })
  })
  // A sale of a partial interest cannot use a full-price sale instruction.
  for (const [user, role] of [[primary, 'primary:'], [partner, 'partner:']] as const) {
    if ((currentOverrides(user).transactions ?? []).some(t => (t.kind === 'sell' || t.kind === 'leaseOut') && (options.accountShares[role + t.accountId] ?? 100) !== 100)) return invalid('지분 조정한 보유 주택/보증금의 매도 거래는 지원하지 않습니다. 지분에 맞춘 별도 시나리오를 먼저 작성하세요.')
  }
  const transactions = options.partnerTransactionsFirst ? [...trades[1], ...trades[0]] : [...trades[0], ...trades[1]]
  return runProjection(merged, {
    transactions,
    monthlyCashFlows: flows[0].rows.map((left, i) => {
      const right = flows[1].rows[i]
      return { income: left.income + right.income - left.propertyRent - right.propertyRent,
        expenses: Math.max(0, left.expenses + right.expenses - left.propertyOperatingCosts - right.propertyOperatingCosts - options.duplicateMonthlyExpense) }
    }),
  })
}
