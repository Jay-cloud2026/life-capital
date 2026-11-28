import type { MarketObservation, MarketHistory } from '../domain/marketHistory'
export function sampleBlocks(rows: MarketObservation[], months: number, block: number, random: () => number) {
  if (!Number.isSafeInteger(months) || months < 1 || months > 1200 || !Number.isSafeInteger(block) || block < 1 || block > rows.length) throw new Error('블록 길이·재표집 기간을 확인하세요.')
  const result: MarketObservation[] = []
  while (result.length < months) {
    const start = Math.floor(random() * (rows.length - block + 1))
    result.push(...rows.slice(start, start + block).slice(0, months - result.length))
  }
  return result
}
export function historySummary(rows: MarketObservation[]) {
  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length
  const investmentGrossMean = mean(rows.map(r => 1 + r.investmentPriceReturn / 100))
  const propertyGrossMean = mean(rows.map(r => 1 + r.propertyPriceReturn / 100))
  const rateMean = mean(rows.map(r => r.variableRateDelta))
  return { investmentGrossMean, propertyGrossMean, rateMean }
}
function quantile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b)
  const n = (sorted.length - 1) * p; const low = Math.floor(n)
  return sorted[low] + (sorted[Math.ceil(n)] - sorted[low]) * (n - low)
}
export interface BacktestResult {
  errors: string[]; trainMonths: number; holdoutMonths: number
  actualReturn: number | null; p10: number | null; median: number | null; p90: number | null; inside80: boolean | null
}
/** Time split, no future/holdout rows are used to fit or resample training paths. */
export function backtestHistory(history: MarketHistory, cutoff: string, block: number, paths: number, random: () => number): BacktestResult {
  const train = history.observations.filter(r => r.month <= cutoff)
  const holdout = history.observations.filter(r => r.month > cutoff)
  const result: BacktestResult = { errors: [], trainMonths: train.length, holdoutMonths: holdout.length, actualReturn: null, p10: null, median: null, p90: null, inside80: null }
  if (!history.observations.some(r => r.month === cutoff) || train.length < 12 || holdout.length < 3 || !Number.isSafeInteger(block) || block < 1 || block > train.length || !Number.isSafeInteger(paths) || paths < 1 || paths > 2000) return { ...result, errors: ['학습12개월 이상·검증3개월 이상, 유효한 분할 월·블록 길이·1~2,000경로가 필요합니다.'] }
  const terminals = Array.from({ length: paths }, () => sampleBlocks(train, holdout.length, block, random).reduce((value, r) => value * (1 + r.investmentPriceReturn / 100), 1) - 1)
  result.actualReturn = (holdout.reduce((value, r) => value * (1 + r.investmentPriceReturn / 100), 1) - 1) * 100
  result.p10 = quantile(terminals, 0.1) * 100; result.median = quantile(terminals, 0.5) * 100; result.p90 = quantile(terminals, 0.9) * 100
  result.inside80 = result.actualReturn >= result.p10 && result.actualReturn <= result.p90
  return result
}
