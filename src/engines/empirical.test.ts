import { describe, expect, it } from 'vitest'
import { parseHistory } from '../storage/historyValidation'
import { backtestHistory, sampleBlocks } from './empirical'
import { seededRandom, runMonteCarlo } from './monteCarlo'
import { shiftMonth } from './salary'
import { projectionUser } from '../test/fixtures'
const history = () => parseHistory({ name: '테스트 전용 가상 관측 (공식 자료 아님)', sourceUrl: 'https://ecos.bok.or.kr/', asOf: '2022-01-01', observations: Array.from({ length: 24 }, (_, i) => ({ month: shiftMonth('2020-01', i), investmentPriceReturn: 1, propertyPriceReturn: 0, variableRateDelta: 0 })) })
describe('paired blocks and out-of-sample time split', () => {
  it('preserves sampled month pairs and within-block sequence reproducibly', () => {
    const rows = history().observations
    const a = sampleBlocks(rows, 12, 3, seededRandom(4))
    expect(a).toEqual(sampleBlocks(rows, 12, 3, seededRandom(4)))
    expect(a[1].month).toBe(shiftMonth(a[0].month, 1))
    expect(a).toHaveLength(12)
  })
  it('never trains on holdout observations and identifies a holdout shock outside training range', () => {
    const h = history()
    h.observations.slice(12).forEach(r => { r.investmentPriceReturn = -10 })
    const r = backtestHistory(h, '2020-12', 3, 20, seededRandom(1))
    expect(r.trainMonths).toBe(12); expect(r.holdoutMonths).toBe(12)
    expect(r.median).toBeCloseTo((1.01 ** 12 - 1) * 100)
    expect(r.actualReturn).toBeLessThan(0); expect(r.inside80).toBe(false)
  })
  it('retains user mean return in deterministic empirical shocks and rejects lookahead data', () => {
    const u = projectionUser()
    u.wealth.accounts[0].value = 1000
    u.simulation.analysis.monteCarlo = { ...u.simulation.analysis.monteCarlo, paths: 10, distribution: 'bootstrap', history: history(), bootstrapBlockMonths: 3 }
    const r = runMonteCarlo(u)
    expect(r.errors).toHaveLength(0); expect(r.median).toBe(1000)
    u.wealth.projection.startMonth = '2021-01'
    expect(runMonteCarlo(u).errors.join()).toContain('이전 관측')
  })
  it('rejects gaps, lookalike sources and insufficient training data', () => {
    const h = history(); h.observations[1].month = h.observations[0].month
    expect(() => parseHistory(h)).toThrow()
    expect(() => parseHistory({ ...history(), sourceUrl: 'https://bok.or.kr.evil.test' })).toThrow()
    expect(backtestHistory(history(), '2020-03', 3, 20, seededRandom(1)).errors.length).toBeGreaterThan(0)
  })
})
