import type { FinanceData, FlowItem } from '../domain/finance'
import type { Profile } from '../domain/types'
import { calculateSalary, monthIndex, sumAmounts } from './salary'

export function flowApplies(item: FlowItem, month: string): boolean {
  if (month < item.startMonth || (item.endMonth !== null && month > item.endMonth)) return false
  return item.frequency === 'monthly' || (item.frequency === 'once'
    ? month === item.startMonth : month.slice(5) === item.startMonth.slice(5))
}

export function calculateFlow(item: FlowItem, month: string) {
  if (!flowApplies(item, month)) return { cash: 0, expenseSaving: 0, hours: 0 }
  const factor = (1 + item.annualGrowthPercent / 100) ** ((monthIndex(month) - monthIndex(item.startMonth)) / 12)
  if (item.kind === 'expense') return { cash: -item.amount * factor, expenseSaving: 0, hours: 0 }
  if (item.inKind) return { cash: (-item.costs - item.tax) * factor, expenseSaving: Math.min(item.amount, item.replacementCost), hours: item.hours }
  return { cash: (item.amount - item.costs - item.tax) * factor, expenseSaving: 0, hours: item.hours }
}

export function calculateCashFlow(finance: FinanceData, profile: Profile, month: string) {
  const salary = calculateSalary(finance.salary, profile, month)
  const flows = finance.flows.map(item => ({ item, result: calculateFlow(item, month) }))
  const extraIncome = flows.filter(f => f.item.kind === 'income').reduce((sum, f) => sum + f.result.cash, 0)
  const itemExpenses = -flows.filter(f => f.item.kind === 'expense').reduce((sum, f) => sum + f.result.cash, 0)
  const baseExpenses = finance.expenseMode === 'profile' ? profile.monthlyExpenses : itemExpenses
  const potentialReplacement = flows.reduce((sum, f) => sum + f.result.expenseSaving, 0)
  const replacement = baseExpenses === null ? null : Math.min(baseExpenses, potentialReplacement)
  const expenses = baseExpenses === null || replacement === null ? null : baseExpenses - replacement
  const income = salary.net === null ? null : salary.net + extraIncome
  const surplus = income === null || expenses === null ? null : income - expenses
  const actual = finance.cashRecords.filter(record => record.date.slice(0, 7) === month)
  const actualIncome = actual.filter(r => r.kind === 'income').reduce((sum, r) => sum + r.amount, 0)
  const actualExpenses = actual.filter(r => r.kind === 'expense').reduce((sum, r) => sum + r.amount, 0)
  return { salary, extraIncome, expenses, income, surplus, replacement, actualIncome, actualExpenses, actualCount: actual.length }
}

export function calculateYear(finance: FinanceData, profile: Profile, year: number) {
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`
    return { month, ...calculateCashFlow(finance, profile, month) }
  })
  return {
    months,
    income: sumAmounts(months.map(m => m.income)), expenses: sumAmounts(months.map(m => m.expenses)),
    surplus: sumAmounts(months.map(m => m.surplus)),
    overtimeNet: sumAmounts(months.map(m => m.salary.overtimeNet)),
    workHours: months.reduce((sum, m) => sum + m.salary.hoursWorked, 0),
  }
}
