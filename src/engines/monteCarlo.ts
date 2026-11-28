import type { UserData } from '../domain/types'
import type { ProjectionOverrides } from './projection'
import { currentOverrides, runProjection } from './projection'
import { shiftMonth } from './salary'
import { historySummary, sampleBlocks } from './empirical'

export interface MonteCarloResult {
  errors: string[]
  requested: number
  completed: number
  cashFailures: number
  modelFailures: number
  targetHits: number | null
  p10: number | null
  median: number | null
  p90: number | null
  seed: number
  terminals: number[]
}
export function seededRandom(seed: number) {
  let value = seed >>> 0
  return () => {
    value = (value + 0x6D2B79F5) >>> 0
    let t = value
    t = Math.imul(t ^ t >>> 15, t | 1)
    t ^= t + Math.imul(t ^ t >>> 7, t | 61)
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const index = (sorted.length - 1) * p
  const low = Math.floor(index); const high = Math.ceil(index)
  return sorted[low] + (sorted[high] - sorted[low]) * (index - low)
}
function gaussian(random: () => number) {
  return Math.sqrt(-2 * Math.log(Math.max(Number.EPSILON, random()))) * Math.cos(2 * Math.PI * random())
}
function triangular(low: number, mode: number, high: number, random: () => number) {
  if (low === high) return low
  const u = random(); const f = (mode - low) / (high - low)
  return u < f ? low + Math.sqrt(u * (high - low) * (mode - low))
    : high - Math.sqrt((1 - u) * (high - low) * (high - mode))
}
export function runMonteCarlo(user: UserData, progress?: (complete: number) => void): MonteCarloResult {
  const m = user.simulation.analysis.monteCarlo
  const result: MonteCarloResult = { errors: [], requested: m.paths, completed: 0, cashFailures: 0, modelFailures: 0, targetHits: user.profile.targetAssets === null ? null : 0, p10: null, median: null, p90: null, seed: m.seed, terminals: [] }
  const empirical = m.distribution === 'bootstrap'
  const regimes = m.regimes ?? []
  if (regimes.length && (regimes.some(r => r.probability === null) || Math.abs(regimes.reduce((sum, r) => sum + (r.probability ?? 0), 0) - 100) > 1e-6)) result.errors.push('정책 가정 시나리오별 확률을 직접 입력하고 합계를 100%로 맞추세요.')
  if (!empirical && [m.investmentVolatility, m.propertyVolatility, m.correlation, m.rateVolatility, m.ratePersistence].some(v => v === null)) result.errors.push('변동성·상관관계·금리 가정이 미입력입니다. 불확실성이 없다는 가정은 0을 입력하세요.')
  if (empirical && (!m.history || (m.bootstrapBlockMonths ?? 12) > m.history.observations.length)) result.errors.push('블록 재표집에는 과거 월별 자료와 표본 이내의 블록 길이가 필요합니다.')
  if (empirical && m.history?.observations.some(r => r.month >= user.wealth.projection.startMonth)) result.errors.push('재표집 학습 자료는 미래 자산 시작 월보다 이전 관측만 사용해야 합니다. 미래 정보 유입을 피하도록 기준 월을 맞추세요.')
  if (user.wealth.projection.months > 600) result.errors.push('확률 모델은 최대 600개월입니다. 결정론 모델은 1,200개월까지 지원합니다.')
  if (m.paths * user.wealth.projection.months * (user.wealth.accounts.length + user.wealth.loans.length + 1) > 20_000_000) result.errors.push('연산 한도를 초과합니다. 경로 수·기간·계정 수를 줄여 주세요.')
  const randomBonuses = user.finance.salary.bonuses.filter(b => !b.confirmed)
  if (m.sampleBonuses && randomBonuses.length && user.finance.salary.mode === 'direct' && user.finance.salary.directIncludesExtras) result.errors.push('직접 급여에 포함된 성과급은 확률적으로 분리할 수 없습니다. 별도 성과급 계산 모드로 설정하세요.')
  if (m.sampleBonuses && randomBonuses.some(b => b.probabilityPercent === null || b.conservative === null || b.neutral === null || b.optimistic === null || !(b.conservative <= b.neutral && b.neutral <= b.optimistic))) result.errors.push('미확정 성과급의 지급 확률과 보수≤중립≤낙관 지급값이 필요합니다.')
  const base = runProjection(user, currentOverrides(user))
  result.errors.push(...base.errors)
  if (result.errors.length) return result
  const random = seededRandom(m.seed)
  const summary = empirical && m.history ? historySummary(m.history.observations) : null
  const sigma = m.investmentVolatility! / 100 / Math.sqrt(12)
  const propertySigma = m.propertyVolatility! / 100 / Math.sqrt(12)
  const rho = m.correlation!
  const persistence = m.ratePersistence!
  for (let path = 0; path < m.paths; path++) {
    let regime = regimes[0]
    if (regimes.length) {
      let draw = random() * 100
      for (const r of regimes) { draw -= r.probability!; regime = r; if (draw < 0) break }
    }
    let rateShock = m.rateVolatility! * gaussian(random)
    const sampled = empirical ? sampleBlocks(m.history!.observations, user.wealth.projection.months, m.bootstrapBlockMonths ?? 12, random) : null
    const paths: NonNullable<ProjectionOverrides['paths']> = Array.from({ length: user.wealth.projection.months }, (_, i) => {
      const z = gaussian(random)
      const propertyZ = rho * z + Math.sqrt(Math.max(0, 1 - rho * rho)) * gaussian(random)
      if (!sampled && i > 0) rateShock = persistence * rateShock + Math.sqrt(1 - persistence ** 2) * m.rateVolatility! * gaussian(random)
      const month = shiftMonth(user.wealth.projection.startMonth, i)
      const bonusValues: Record<string, number> = {}
      if (m.sampleBonuses) for (const b of randomBonuses.filter(b => b.payMonth === month)) {
        bonusValues[b.id] = random() * 100 < b.probabilityPercent! ? triangular(b.conservative!, b.neutral!, b.optimistic!, random) : 0
      }
      const multiplier = (percent: number | null | undefined) => {
        const sigma = (percent ?? 0) / 100
        return sigma > 0 ? Math.exp(-0.5 * sigma ** 2 + sigma * gaussian(random)) : 1
      }
      const extra = {
        distributionMultiplier: multiplier(m.distributionVolatility), expenseMultiplier: multiplier(m.expenseVolatility),
        distributionTax: regime?.distributionTax ?? undefined, annualFee: regime?.annualFee ?? undefined,
        incomeDelta: regime?.monthlyIncomeDelta, expenseDelta: regime?.monthlyExpenseDelta,
      }
      if (sampled) {
        if (i === 0) rateShock = 0
        rateShock = Math.min(100, Math.max(-100, rateShock + sampled[i].variableRateDelta - summary!.rateMean))
        return { ...extra, investmentMultiplier: (1 + sampled[i].investmentPriceReturn / 100) / summary!.investmentGrossMean, propertyMultiplier: (1 + sampled[i].propertyPriceReturn / 100) / summary!.propertyGrossMean, rateDelta: rateShock + (regime?.variableRateDelta ?? 0), bonusValues }
      }
      return {
        ...extra,
        investmentMultiplier: Math.exp(-0.5 * sigma * sigma + sigma * z),
        propertyMultiplier: Math.exp(-0.5 * propertySigma * propertySigma + propertySigma * propertyZ),
        rateDelta: rateShock + (regime?.variableRateDelta ?? 0), bonusValues,
      }
    })
    const projection = runProjection(user, { ...currentOverrides(user), paths })
    if (projection.failure?.reason === 'cash') result.cashFailures++
    else if (projection.errors.length || projection.failure || projection.rows.length !== user.wealth.projection.months) result.modelFailures++
    else {
      const terminal = projection.rows.at(-1)!.netWorth
      result.terminals.push(terminal); result.completed++
      if (result.targetHits !== null && terminal >= user.profile.targetAssets!) result.targetHits++
    }
    if ((path + 1) % 10 === 0 || path + 1 === m.paths) progress?.(path + 1)
  }
  result.p10 = percentile(result.terminals, 0.1)
  result.median = percentile(result.terminals, 0.5)
  result.p90 = percentile(result.terminals, 0.9)
  return result
}
