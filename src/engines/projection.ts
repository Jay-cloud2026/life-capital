import type { UserData } from '../domain/types'
import type { CashAllocation, LifeEvent } from '../domain/simulation'
import type { HousingAssumptions, HousingTransaction, ResidenceCost } from '../domain/transactions'
import type { ProjectionSettings } from '../domain/wealth'
import { summarizeAccounts, assetMonth, unlocked } from './assets'
import { calculateCashFlow, calculateFlow } from './cashflow'
import { createLoanState, loanDue, settleLoan } from './loan'
import { additionalWorkHours, calculateWork, monthIndex, shiftMonth } from './salary'
import { growthBetween, ratesForYear } from './economy'
import { applyHousingTransactions, moveCash as cashMove, type TransactionContext } from './transactions'
import { managedProperties, managedPropertyIds, operatingAmounts, tenantLiability } from './ownedProperty'
import { liveProjectionInputs } from './financialLedger'

export interface ProjectionOverrides {
  liveSources?: boolean
  housingAssumptions?: HousingAssumptions
  incomeDelta?: number
  expenseDelta?: number
  additionalWorkHours?: number
  workTypeId?: string | null
  events?: LifeEvent[]
  transactions?: HousingTransaction[]
  allocation?: CashAllocation
  rateDelta?: number
  /** Explicit precomputed household flows; transfers/borrowing remain in the shared ledger. */
  monthlyCashFlows?: { income: number; expenses: number }[]
  paths?: {
    investmentMultiplier: number; propertyMultiplier: number; rateDelta: number; bonusValues: Record<string, number>
    distributionMultiplier?: number; expenseMultiplier?: number; distributionTax?: number; annualFee?: number
    incomeDelta?: number; expenseDelta?: number
  }[]
  retirement?: {
    fromMonth: string
    monthlyExpenses: number
    monthlyPension: number
    pensionFromMonth?: string
    annualExpenseGrowth: number
    annualReturn: number
    liquidationFeePercent: number
  }
}
export function eventApplies(event: LifeEvent, month: string): boolean {
  return month >= event.startMonth && (!event.endMonth || month <= event.endMonth)
    && (event.frequency === 'monthly' || month === event.startMonth)
}

export interface ProjectionRow {
  month: string
  age: number | null
  income: number
  expenses: number
  interest: number
  principalPaid: number
  fees: number
  contributions: number
  unfundedContributions: number
  investmentGain: number
  cumulativeInvestmentGain: number
  cashFlow: number
  cash: number
  assets: number
  financialAssets: number
  propertyAssets: number
  debt: number
  netWorth: number
  realNetWorth: number
  realIncome: number
  liquidAssets: number
  housingEquity: number
  housingCosts: number
  depositTransfer: number
  loanFees: number
  propertyRent: number
  propertyOperatingCosts: number
  tenantDeposits: number
  propertySales: { accountId: string; proceeds: number }[]
  propertyPositions: { accountId: string; value: number; balance: number; deposit: number; saleProceeds: number; rent: number; costs: number }[]
}
export interface ProjectionResult {
  rows: ProjectionRow[]
  opening: { assets: number; debt: number; netWorth: number; cash: number } | null
  errors: string[]
  failure: { month: string; shortfall: number; reason: 'cash' | 'limit' } | null
}

export function housingProjectionSettings(config: ProjectionSettings, assumptions?: HousingAssumptions): ProjectionSettings {
  if (!assumptions) return config
  const keys = Object.keys(assumptions) as (keyof HousingAssumptions)[]
  return {
    ...config,
    inflationPercent: config.inflationPercent ?? 0, salaryGrowthPercent: config.salaryGrowthPercent ?? 0,
    expenseGrowthPercent: config.expenseGrowthPercent ?? 0, cashReserve: config.cashReserve ?? 0,
    economy: { ...config.economy, ...assumptions },
    economyYears: config.economyYears?.map(year => {
      const rates = { ...year.rates }
      for (const key of keys) delete rates[key]
      return { ...year, rates }
    }),
  }
}

export function runProjection(user: Pick<UserData, 'wealth' | 'profile' | 'finance'>, overrides: ProjectionOverrides = {}): ProjectionResult {
  const { wealth, profile, finance } = overrides.liveSources ? liveProjectionInputs(user) : user
  const config = housingProjectionSettings(wealth.projection, overrides.housingAssumptions)
  const allocation = overrides.allocation
  const errors: string[] = []
  if (overrides.monthlyCashFlows && (overrides.monthlyCashFlows.length !== config.months || overrides.monthlyCashFlows.some(f => !Number.isFinite(f.income) || !Number.isFinite(f.expenses) || Math.abs(f.income) > 1e14 || f.expenses < 0 || f.expenses > 1e14))) errors.push('공동 원장의 월별 현금흐름을 확인하세요.')
  if (!wealth.useAccounts) errors.push('자산 및 투자에서 계정 기반 자산을 선택하세요. 기존 요약 자산은 자동으로 더하지 않습니다.')
  if (!wealth.accounts.some(a => a.kind === 'cash')) errors.push('0원이라도 현금·입출금 계정이 하나 필요합니다.')
  if (!wealth.useLoans && profile.debt !== 0) errors.push('대출 잔액과 남은 기간 등 상환 조건을 등록해 주세요. 대출이 없다면 대출 및 부채에서 ‘등록 대출 없음’을 선택하세요.')
  if (!wealth.useLoans && wealth.accounts.some(a => a.ownedProperty?.loanIds.some(id => wealth.loans.some(loan => loan.id === id && loan.balance > 0)))) {
    errors.push('보유 부동산의 연결 대출을 반영하려면 대출 상세 계산을 켜세요.')
  }
  if (allocation) {
    if ((allocation.monthly.saving > 0 || allocation.bonus.saving > 0) && !wealth.accounts.some(account => account.kind === 'deposit' && account.id === allocation.depositId)) errors.push('저축을 배분할 예적금 계정을 선택하세요.')
    if ((allocation.monthly.investment > 0 || allocation.bonus.investment > 0) && !wealth.accounts.some(account => account.kind === 'investment' && account.id === allocation.investmentId)) errors.push('투자를 배분할 투자 계정을 선택하세요.')
    if ((allocation.monthly.debt > 0 || allocation.bonus.debt > 0) &&
      !(wealth.useLoans && wealth.loans.some(loan => loan.id === allocation.loanId) || overrides.transactions?.some(t => t.newLoan?.id === allocation.loanId))) errors.push('여유 자금으로 조기 상환할 대출을 선택하세요.')
  }
  if ([config.inflationPercent, config.salaryGrowthPercent, config.expensesFollowInflation ? 0 : config.expenseGrowthPercent, config.cashReserve].some(v => v === null)) {
    errors.push('물가·급여·생활비 상승률과 유지할 현금을 입력하세요. 변화가 없다는 가정은 0을 명시합니다.')
  }
  let loans = wealth.useLoans ? structuredClone(wealth.loans) : []
  const linkedLoans = new Set(loans.map(loan => loan.id))
  const linkedProperties = managedPropertyIds(wealth)
  if (loans.some(l => l.balance > 0 && l.firstPaymentMonth < config.startMonth)) errors.push('대출 첫 상환월이 시뮬레이션 시작월보다 이전입니다. 시작 월 기준 잔액과 첫 상환월을 맞춰 주세요.')
  const result: ProjectionResult = { rows: [], opening: null, errors, failure: null }
  if (errors.length) return result
  let accounts = wealth.accounts.map(a => ({ ...a }))
  let states = loans.map(createLoanState)
  const opening = summarizeAccounts(accounts, config.startMonth)
  const debt = states.reduce((sum, s) => sum + s.balance, 0) + tenantLiability(managedProperties(accounts))
  result.opening = { assets: opening.total, cash: opening.cash, debt, netWorth: opening.total - debt }
  let cumulativeGain = 0
  let residence: ResidenceCost | null = null
  let propertyLoans = new Map(accounts.flatMap(a =>
    a.ownedProperty ? [[a.id, a.ownedProperty.loanIds.filter(id => linkedLoans.has(id))]] : []))
  let propertyUses = new Map(accounts.flatMap(a => a.ownedProperty ? [[a.id, {
    occupancy: a.ownedProperty.occupancy, monthlyRent: a.ownedProperty.monthlyRent, tenantDeposit: a.ownedProperty.tenantDeposit,
    leaseEndMonth: a.ownedProperty.leaseEndMonth, rentFrom: config.startMonth,
  }]] as const : []))
  let promotionFactor = 1
  const promotionFactors = new Map<string, number>()
  for (const change of config.salaryChanges ?? []) {
    promotionFactors.set(change.month, (promotionFactors.get(change.month) ?? 1) * (1 + change.percent / 100))
  }
  const years = new Map(config.economyYears?.map(entry => [entry.year, entry.rates]))
  const inflation = (year: number) => years.get(year)?.inflation ?? config.economy?.inflation ?? config.inflationPercent!
  const salaryGrowth = (year: number) => years.get(year)?.salary ?? config.economy?.salary ?? config.salaryGrowthPercent!
  const baseYear = Number(config.startMonth.slice(0, 4))
  for (let i = 0; i < config.months; i++) {
    const month = shiftMonth(config.startMonth, i)
    const rates = ratesForYear(config, Number(month.slice(0, 4)))
    promotionFactor *= promotionFactors.get(month) ?? 1
    const salaryFactor = promotionFactor * (years.size ? growthBetween(config.startMonth, month, salaryGrowth) : (1 + salaryGrowth(baseYear) / 100) ** (i / 12))
    const priceIndex = years.size ? growthBetween(config.startMonth, shiftMonth(month, 1), inflation) : (1 + inflation(baseYear) / 100) ** ((i + 1) / 12)
    const expenseFactor = config.expensesFollowInflation
      ? years.size ? growthBetween(config.startMonth, month, inflation) : (1 + inflation(baseYear) / 100) ** (i / 12)
      : (1 + config.expenseGrowthPercent! / 100) ** (i / 12)
    const scaled = (value: number | null) => value === null ? null : value * salaryFactor
    const futureProfile = {
      ...profile, monthlyTakeHome: scaled(profile.monthlyTakeHome), annualSalary: scaled(profile.annualSalary),
      monthlyExpenses: profile.monthlyExpenses === null ? null : profile.monthlyExpenses * expenseFactor,
    }
    const futureFinance = {
      ...finance, salary: {
        ...finance.salary,
        monthlyGross: scaled(finance.salary.monthlyGross), baseSalary: scaled(finance.salary.baseSalary),
        ...(finance.salary.annualGross === undefined ? {} : { annualGross: scaled(finance.salary.annualGross) }),
        ordinaryWage: scaled(finance.salary.ordinaryWage), ordinaryHourly: scaled(finance.salary.ordinaryHourly),
        monthlyDeductions: scaled(finance.salary.monthlyDeductions),
        deductionItems: finance.salary.deductionItems.map(d => ({ ...d, amount: scaled(d.amount) })),
        rules: finance.salary.rules.map(r => ({ ...r, value: (r.basis === 'fixed' || r.basis === 'hourly') && r.growsWithSalary !== false ? scaled(r.value) : r.value })),
        workTypes: finance.salary.workTypes.map(t => ({ ...t, hourlyBase: scaled(t.hourlyBase) })),
      },
    }
    const path = overrides.paths?.[i]
    const rateDelta = (path?.rateDelta ?? 0) + (overrides.rateDelta ?? 0)
    if (path) {
      futureFinance.salary.bonuses = futureFinance.salary.bonuses.map(b => Object.hasOwn(path.bonusValues, b.id) && !b.confirmed
        ? { ...b, conservative: path.bonusValues[b.id], neutral: path.bonusValues[b.id], optimistic: path.bonusValues[b.id] } : b)
    }
    const activeEvents = (overrides.events ?? []).filter(e => eventApplies(e, month))
    const retired = overrides.retirement && month >= overrides.retirement.fromMonth ? overrides.retirement : null
    if (retired || activeEvents.some(e => e.kind === 'pauseSalary')) {
      futureProfile.monthlyTakeHome = 0; futureProfile.annualSalary = 0
      futureFinance.salary = {
        ...futureFinance.salary, monthlyGross: 0, annualGross: 0, baseSalary: 0, ordinaryWage: 0, ordinaryHourly: 0,
        monthlyDeductions: 0, deductionMode: 'total',
        deductionItems: futureFinance.salary.deductionItems.map(d => ({ ...d, amount: 0 })),
        rules: futureFinance.salary.rules.map(r => ({ ...r, value: 0 })),
        workTypes: futureFinance.salary.workTypes.map(t => ({ ...t, hourlyBase: 0 })),
      }
    }
    const cf = calculateCashFlow(futureFinance, futureProfile, month, config, linkedLoans, linkedProperties)
    let income = config.cashFlowMode === 'finance' ? cf.income : futureProfile.monthlyTakeHome
    let expenses = config.cashFlowMode === 'finance' ? cf.expenses : futureProfile.monthlyExpenses
    if (retired) {
      if (income !== null && month >= (retired.pensionFromMonth ?? retired.fromMonth)) income += retired.monthlyPension
      expenses = retired.monthlyExpenses * (1 + retired.annualExpenseGrowth / 100) ** ((monthIndex(month) - monthIndex(retired.fromMonth)) / 12)
    }
    if (income === null || expenses === null) {
      result.errors.push(`${month}: 수입·생활비 또는 급여 계산에 필요한 정보가 미입력입니다. 이후 계산을 중지했습니다.`)
      break
    }
    income += overrides.incomeDelta ?? 0
    expenses += overrides.expenseDelta ?? 0
    for (const event of activeEvents) {
      const delta = event.amount * (event.direction === 'increase' ? 1 : -1)
      if (event.kind === 'income') income += delta
      if (event.kind === 'expense') expenses += delta
    }
    if (path) {
      income += path.incomeDelta ?? 0
      expenses = expenses * (path.expenseMultiplier ?? 1) + (path.expenseDelta ?? 0)
    }
    expenses = Math.max(0, expenses)
    if ((overrides.additionalWorkHours ?? 0) > 0) {
      const type = futureFinance.salary.workTypes.find(t => t.id === overrides.workTypeId)
      const settings = futureFinance.salary
      const included = config.cashFlowMode === 'finance' && settings.includesWork
      const extraNet = !type ? null : included ? 0
        : calculateWork(type, additionalWorkHours(settings, type, month, overrides.additionalWorkHours!), settings).net
      if (extraNet === null) { result.errors.push('추가 근무 전략의 시급·가산·공제 또는 근무 유형이 미입력입니다.'); break }
      income += extraNet
    }
    if (overrides.monthlyCashFlows) ({ income, expenses } = overrides.monthlyCashFlows[i])
    const nextAccounts = accounts.map(a => ({ ...a }))
    const growth = accounts.map(a => {
      const kindRate = a.kind === 'investment' || a.kind === 'pension' ? rates.investment
        : a.kind === 'deposit' ? rates.deposit : a.kind === 'property' ? rates.property : undefined
      const annualReturnPercent = retired && (a.kind === 'investment' || a.kind === 'pension') ? retired.annualReturn : kindRate ?? a.annualReturnPercent
      const baseDefinition = { ...a, annualReturnPercent }
      const definition = a.kind === 'investment' || a.kind === 'pension' ? {
        ...baseDefinition, annualDistributionPercent: baseDefinition.annualDistributionPercent * (path?.distributionMultiplier ?? 1),
        // Hypothetical policy tax/fee override applies only to ordinary investment accounts.
        distributionTaxPercent: a.kind === 'investment' ? path?.distributionTax ?? baseDefinition.distributionTaxPercent : baseDefinition.distributionTaxPercent,
        annualFeePercent: a.kind === 'investment' ? path?.annualFee ?? baseDefinition.annualFeePercent : baseDefinition.annualFeePercent,
      } : baseDefinition
      const multiplier = path && (a.kind === 'investment' || a.kind === 'pension') ? path.investmentMultiplier
        : path && a.kind === 'property' ? path.propertyMultiplier : null
      const monthlyReturn = multiplier === null ? undefined : (1 + definition.annualReturnPercent / 100) ** (1 / 12) * multiplier - 1
      return assetMonth(definition, month, monthlyReturn)
    })
    nextAccounts.forEach((a, index) => { a.value = growth[index].value })
    const distributions = growth.reduce((sum, g) => sum + g.cashDistribution, 0)
    cashMove(nextAccounts, distributions)
    cashMove(nextAccounts, Math.max(0, income))
    const context: TransactionContext = {
      accounts: nextAccounts, loans: [...loans], states: states.map(s => ({ ...s })),
      residence: residence ? { ...residence } : null,
      propertyLoans: new Map(propertyLoans),
      propertyUses: new Map(propertyUses),
      rateDelta,
      variableRate: rates.variableLoan,
    }
    const trades = applyHousingTransactions(context, overrides.transactions ?? [], month)
    if (trades.error) { result.errors.push(`${month}: ${trades.error}`); break }
    if (trades.shortfall > 0) { result.failure = { month, shortfall: trades.shortfall, reason: 'cash' }; break }
    let depositsReturned = 0
    for (const [id, use] of context.propertyUses) {
      if (!use.leaseEndMonth || month < use.leaseEndMonth) continue
      depositsReturned += use.tenantDeposit
      context.propertyUses.set(id, { occupancy: 'vacant', monthlyRent: 0, tenantDeposit: 0, leaseEndMonth: null, rentFrom: month })
    }
    let propertyRent = 0
    let propertyOperatingCosts = 0
    const operations = new Map<string, { rent: number; costs: number }>()
    for (const account of nextAccounts) {
      const use = context.propertyUses.get(account.id)
      if (!use) continue
      const amounts = operatingAmounts({ monthlyRent: use.monthlyRent, annualHoldingTax: account.ownedProperty?.annualHoldingTax ?? 0,
        monthlyMaintenance: account.ownedProperty?.monthlyMaintenance ?? 0 }, month, config, use.rentFrom)
      propertyRent += amounts.rent
      propertyOperatingCosts += amounts.costs
      operations.set(account.id, amounts)
    }
    // Add only the incremental cash movement after the transactions. Tenant deposits are separate from income.
    cashMove(nextAccounts, Math.max(0, income + propertyRent) - Math.max(0, income))
    income += propertyRent
    expenses += propertyOperatingCosts
    if (context.residence) {
      const r = context.residence
      const factor = growthBetween(r.startMonth, month, year => ratesForYear(config, year).rent ?? r.annualGrowthPercent)
      const linked = config.cashFlowMode === 'finance' && finance.expenseMode === 'items' && !retired && !overrides.monthlyCashFlows
        ? finance.flows.find(flow => flow.id === r.replacesExpenseId && flow.kind === 'expense' && !flow.linkedLoanId && !flow.linkedPropertyId) : undefined
      const replacement = r.replacesExpenseId ? linked ? -calculateFlow(linked, month, config).cash : 0 : r.replacement * factor
      expenses = Math.max(0, expenses - replacement) + r.cost * factor
    }
    const dues = context.loans.map((loan, index) => loanDue(loan, context.states[index], month, rateDelta, rates.variableLoan))
    const mandatory = dues.reduce((sum, d) => sum + d.principal + d.interest, 0)
    let liquidationFees = 0
    const negativeIncome = Math.max(0, -income)
    let availableCash = summarizeAccounts(nextAccounts, month).cash - negativeIncome
    const requiredCash = expenses + mandatory + depositsReturned
    if (retired && availableCash < requiredCash && retired.liquidationFeePercent < 100) {
      const feeRate = retired.liquidationFeePercent / 100
      for (const a of nextAccounts) {
        if (a.kind === 'cash' || a.kind === 'property' || a.kind === 'leaseDeposit' || !a.liquid || !unlocked(a, month)) continue
        const deficit = Math.max(0, requiredCash - availableCash)
        const sold = Math.min(a.value, deficit / (1 - feeRate))
        const fee = sold * feeRate
        if (a.principal !== null && a.value > 0) a.principal *= 1 - sold / a.value
        a.value -= sold
        cashMove(nextAccounts, sold - fee)
        availableCash += sold - fee; liquidationFees += fee
        if (availableCash + 1e-6 >= requiredCash) break
      }
    }
    if (availableCash + 1e-6 < requiredCash) {
      result.failure = { month, shortfall: requiredCash - availableCash, reason: 'cash' }
      break
    }
    cashMove(nextAccounts, -negativeIncome - requiredCash)
    let wallet = availableCash - requiredCash
    let loanFees = trades.loanFees
    let principalPaid = trades.principal
    let interest = trades.interest
    // Only this month's available surplus is distributed; opening balances fund the reserve.
    const allocatable = allocation
      ? Math.max(0, Math.min(wallet - config.cashReserve!, income + distributions - requiredCash - (trades.costs ?? 0)))
      : 0
    const bonusCash = config.cashFlowMode === 'finance' && !overrides.monthlyCashFlows ? cf.salary.addedBonusNet ?? 0 : 0
    const bonusBudget = Math.min(allocatable, bonusCash)
    const monthlyBudget = allocatable - bonusBudget
    const share = (key: 'saving' | 'investment' | 'debt') => allocation
      ? (monthlyBudget * allocation.monthly[key] + bonusBudget * allocation.bonus[key]) / 100
      : 0
    const nextStates = context.loans.map((loan, index) => {
      const extraBudget = Math.max(0, wallet - config.cashReserve!)
      const debtBudget = loan.id === allocation?.loanId ? share('debt') : 0
      const due = allocation ? { ...dues[index], requestedExtra: debtBudget } : dues[index]
      const settlement = settleLoan(loan, due, month, allocation ? Math.min(extraBudget, debtBudget) : extraBudget)
      cashMove(nextAccounts, -settlement.row.extra - settlement.row.fee)
      wallet -= settlement.row.extra + settlement.row.fee
      loanFees += settlement.row.fee
      principalPaid += settlement.row.principal + settlement.row.extra
      interest += settlement.row.interest
      return settlement.state
    })
    let contributions = 0
    let unfundedContributions = 0
    // User's account order determines allocation priority; no borrowing to invest.
    for (const account of nextAccounts) {
      const target = allocation ? account.id === allocation.depositId ? share('saving')
        : account.id === allocation.investmentId ? share('investment') : 0 : account.monthlyContribution
      if (account.kind === 'cash' || retired || target === 0) continue
      const budget = Math.max(0, wallet - config.cashReserve!)
      const contribution = Math.min(target, budget)
      cashMove(nextAccounts, -contribution)
      wallet -= contribution
      account.value += contribution
      if (account.principal !== null) account.principal += contribution
      contributions += contribution
      unfundedContributions += target - contribution
    }
    const totals = summarizeAccounts(nextAccounts, month)
    const tenantDeposits = tenantLiability(context.propertyUses.values())
    const closingDebt = nextStates.reduce((sum, s) => sum + s.balance, 0) + tenantDeposits
    const propertyPositions = nextAccounts.flatMap(account => {
      if (!account.ownedProperty) return []
      const associated = context.propertyLoans.get(account.id) ?? []
      const balance = context.loans.reduce((sum, loan, index) => sum + (associated.includes(loan.id) ? nextStates[index].balance : 0), 0)
      const fees = context.loans.reduce((sum, loan, index) => sum + (associated.includes(loan.id) ? nextStates[index].balance * loan.prepaymentFeePercent / 100 : 0), 0)
      const deposit = context.propertyUses.get(account.id)?.tenantDeposit ?? 0
      return [{ accountId: account.id, value: account.value, balance, deposit,
        ...(operations.get(account.id) ?? { rent: 0, costs: 0 }),
        saleProceeds: account.value - balance - deposit - fees - account.ownedProperty.saleTax - account.ownedProperty.saleCosts }]
    })
    const netWorth = totals.total - closingDebt
    const realNetWorth = netWorth / priceIndex
    if (![totals.total, closingDebt, netWorth, realNetWorth].every(v => Number.isFinite(v) && Math.abs(v) <= 1e15)) {
      result.failure = { month, shortfall: 0, reason: 'limit' }
      break
    }
    const gain = growth.reduce((sum, g) => sum + g.gain, 0) - liquidationFees + trades.gain
    cumulativeGain += gain
    result.rows.push({
      month, age: profile.age === null ? null : profile.age + Math.floor((i + 1) / 12),
      income, expenses, interest, principalPaid, fees: loanFees + liquidationFees + growth.reduce((sum, g) => sum + g.fee, 0),
      contributions, unfundedContributions, investmentGain: gain, cumulativeInvestmentGain: cumulativeGain,
      cashFlow: totals.cash - summarizeAccounts(accounts, month).cash,
      cash: totals.cash, assets: totals.total, financialAssets: totals.financial, propertyAssets: totals.property,
      debt: closingDebt, netWorth,
      realNetWorth,
      realIncome: income / priceIndex,
      liquidAssets: totals.liquid, housingEquity: totals.housingEquity,
      housingCosts: trades.costs,
      depositTransfer: (trades.depositTransfer ?? 0) + depositsReturned,
      loanFees,
      propertyRent, propertyOperatingCosts, tenantDeposits, propertySales: trades.propertySales ?? [], propertyPositions,
    })
    accounts = nextAccounts; states = nextStates; loans = context.loans
    residence = context.residence; propertyLoans = context.propertyLoans; propertyUses = context.propertyUses
  }
  return result
}

export function projectCurrent(user: UserData): ProjectionResult {
  return runProjection(user, currentOverrides(user))
}
export function currentOverrides(user: UserData): ProjectionOverrides {
  const housing = user.simulation?.housing
  const strategy = housing?.strategies?.find(s => s.id === housing.activeStrategyId)
  return {
    liveSources: true,
    events: user.simulation?.applyEvents ? user.simulation.events : [],
    transactions: strategy?.transactions ?? [],
    housingAssumptions: strategy?.assumptions,
  }
}

export function annualProjection(rows: ProjectionRow[]) {
  const groups = new Map<string, ProjectionRow[]>()
  for (const row of rows) {
    const year = row.month.slice(0, 4)
    groups.set(year, [...(groups.get(year) ?? []), row])
  }
  return [...groups].map(([year, months]) => ({
    year, months: months.length, closing: months.at(-1)!,
    income: months.reduce((sum, m) => sum + m.income, 0),
    expenses: months.reduce((sum, m) => sum + m.expenses, 0),
    interest: months.reduce((sum, m) => sum + m.interest, 0),
    principalPaid: months.reduce((sum, m) => sum + m.principalPaid, 0),
  }))
}
