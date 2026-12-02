import type { FinanceData, FlowItem } from '../domain/finance'
import type { Profile } from '../domain/types'
import type { ProjectionSettings } from '../domain/wealth'
import { calculateSalary, monthIndex, sumAmounts } from './salary'
import { growthBetween, ratesForYear } from './economy'

export function flowApplies(item: FlowItem, month: string): boolean {
  if (month < item.startMonth || (item.endMonth !== null && month > item.endMonth)) return false
  if (item.startDate && item.endDate && item.endMonth === month) {
    const [year, number] = month.split('-').map(Number)
    const dueDay = Math.min(Number(item.startDate.slice(8)), new Date(Date.UTC(year, number, 0)).getUTCDate())
    if (dueDay > Number(item.endDate.slice(8))) return false
  }
  return item.frequency === 'monthly' || (item.frequency === 'once'
    ? month === item.startMonth : month.slice(5) === item.startMonth.slice(5))
}

export function calculateFlow(item: FlowItem, month: string, economy?: ProjectionSettings) {
  if (!flowApplies(item, month)) return { cash: 0, expenseSaving: 0, hours: 0 }
  const source = item.growthSource
  const factor = economy && item.kind === 'expense' && (source === 'rent' || source === 'inflation')
    ? growthBetween(item.startMonth, month, year => ratesForYear(economy, year)[source]
      ?? (source === 'inflation' ? economy.inflationPercent : null) ?? item.annualGrowthPercent)
    : (1 + item.annualGrowthPercent / 100) ** ((monthIndex(month) - monthIndex(item.startMonth)) / 12)
  if (item.kind === 'expense') return { cash: -item.amount * factor, expenseSaving: 0, hours: 0 }
  if (item.inKind) return { cash: (-item.costs - item.tax) * factor, expenseSaving: Math.min(item.amount, item.replacementCost), hours: item.hours }
  return { cash: (item.amount - item.costs - item.tax) * factor, expenseSaving: 0, hours: item.hours }
}

export function calculateCashFlow(finance: FinanceData, profile: Profile, month: string, economy?: ProjectionSettings, loanIds?: ReadonlySet<string>, propertyIds?: ReadonlySet<string>) {
  const salary = calculateSalary(finance.salary, profile, month)
  const flows = finance.flows.filter(item => !item.linkedPropertyId || !propertyIds?.has(item.linkedPropertyId))
    .map(item => ({ item, result: calculateFlow(item, month, economy) }))
  const extraIncome = flows.filter(f => f.item.kind === 'income').reduce((sum, f) => sum + f.result.cash, 0)
  const itemExpenses = -flows.filter(f => f.item.kind === 'expense' && !(f.item.linkedLoanId && loanIds?.has(f.item.linkedLoanId)))
    .reduce((sum, f) => sum + f.result.cash, 0)
  const baseExpenses = finance.expenseMode === 'profile' ? profile.monthlyExpenses : itemExpenses
  const potentialReplacement = flows.reduce((sum, f) => sum + f.result.expenseSaving, 0)
  const replacement = baseExpenses === null ? null : Math.min(baseExpenses, potentialReplacement)
  const expenses = baseExpenses === null || replacement === null ? null : baseExpenses - replacement
  const income = salary.net === null ? null : salary.net + extraIncome
  const surplus = income === null || expenses === null ? null : income - expenses
  const actual = finance.cashRecords.filter(record => record.date.slice(0, 7) === month)
  const manualIncome = actual.filter(r => r.kind === 'income' && !r.transfer)
  const payslip = finance.payroll?.find(record => record.period === month && record.kind === 'payslip')
  const bonus = finance.payroll?.find(record => record.period === month && record.kind === 'bonus')
  const payrollTotal = payslip ? payslip.values.net ?? null : bonus?.values.net ?? null
  const payrollOverlaps = payrollTotal !== null && manualIncome.some(item => ['급여', '성과급', '상여금', '월급'].includes(item.category))
  const actualPayroll = payrollOverlaps ? null : payrollTotal
  const actualIncome = manualIncome.reduce((sum, r) => sum + r.amount, actualPayroll ?? 0)
  const actualExpenses = actual.filter(r => r.kind === 'expense' && !r.transfer).reduce((sum, r) => sum + r.amount, 0)
  const actualTransfers = actual.filter(r => r.transfer).reduce((sum, r) => sum + (r.kind === 'expense' ? r.amount : -r.amount), 0)
  return { salary, extraIncome, expenses, income, surplus, replacement, actualIncome, actualExpenses, actualTransfers,
    actualPayroll, payrollOverlaps, actualCount: actual.length + Number(actualPayroll !== null) }
}

export function calculateYear(finance: FinanceData, profile: Profile, year: number, economy?: ProjectionSettings, loanIds?: ReadonlySet<string>, propertyIds?: ReadonlySet<string>) {
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`
    return { month, ...calculateCashFlow(finance, profile, month, economy, loanIds, propertyIds) }
  })
  return {
    months,
    income: sumAmounts(months.map(m => m.income)), expenses: sumAmounts(months.map(m => m.expenses)),
    surplus: sumAmounts(months.map(m => m.surplus)),
    overtimeNet: sumAmounts(months.map(m => m.salary.overtimeNet)),
    salaryGross: sumAmounts(months.map(m => m.salary.gross)),
    salaryNet: sumAmounts(months.map(m => m.salary.net)),
    workHours: months.reduce((sum, m) => sum + m.salary.hoursWorked, 0),
  }
}
