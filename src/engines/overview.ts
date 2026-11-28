import type { AssetRecord, Profile } from '../domain/types'

export function sumKnown(values: (number | null)[]): number | null {
  return values.every(v => v !== null) ? values.reduce<number>((sum, v) => sum + (v ?? 0), 0) : null
}

/** Phase 1 aggregation only. No implicit tax rates, investment returns or debt amortization. */
export function calculateOverview(p: Profile, records: AssetRecord[]) {
  const totalAssets = sumKnown([p.cash, p.investments, p.pension, p.realEstate])
  const netWorth = totalAssets !== null && p.debt !== null ? totalAssets - p.debt : null
  const surplus = p.monthlyTakeHome !== null && p.monthlyExpenses !== null
    ? p.monthlyTakeHome - p.monthlyExpenses : null
  const sorted = [...records].sort((a, b) => a.month.localeCompare(b.month))
  const last = sorted.at(-1)
  const previous = sorted.at(-2)
  // Only adjacent recorded months can represent a month-on-month change.
  const index = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5))
  const monthChange = last && previous && index(last.month) - index(previous.month) === 1
    ? (last.assets - last.debt) - (previous.assets - previous.debt) : null
  return {
    totalAssets, netWorth, surplus, monthChange,
    annualTakeHome: p.monthlyTakeHome === null ? null : p.monthlyTakeHome * 12,
    annualSurplus: surplus === null ? null : surplus * 12,
    savingRate: surplus !== null && p.monthlyTakeHome !== null && p.monthlyTakeHome > 0
      ? surplus / p.monthlyTakeHome * 100 : null,
    progress: netWorth !== null && p.targetAssets !== null && p.targetAssets > 0
      ? netWorth / p.targetAssets * 100 : null,
    emergencyMonths: p.cash !== null && p.monthlyExpenses !== null && p.monthlyExpenses > 0
      ? p.cash / p.monthlyExpenses : null,
  }
}
